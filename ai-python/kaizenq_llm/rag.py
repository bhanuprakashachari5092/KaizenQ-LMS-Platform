"""KaizenQ RAG v4 — hybrid retrieval over own course data.

BM25 (exact terms) + TF-IDF cosine (topic match) + local vector index
(semantic neighbours, see vector_index.py) -> reciprocal-rank fusion
-> MMR diversity -> grounded, cited answer composition. Stdlib only,
no network, no API key, zero cost per question.
"""
from __future__ import annotations
import math, re
from collections import Counter, defaultdict
from typing import Any

STOP = {"what","is","a","an","the","explain","simply","with","example","how","why",
        "when","where","which","give","tell","about","in","of","to","for","and","or",
        "please","me","i","do","does","can","you","kaizenq","course","lesson","topic",
        # Comparison/definition phrasing is not topic content. Keeping these
        # as query terms made the relevance guard reject good chunks for
        # "difference between X and Y" questions (2026-12-28 audit:
        # list vs tuple, ML vs DL both returned no-match).
        "difference","between","vs","versus","compare","comparison","define",
        "practical","real","world","summarize","summary","quiz","interview",
        "definition","meaning","simple","words","example"}
TOKEN = re.compile(r"[a-z0-9][a-z0-9+#.]{1,}")
SYNONYMS = {  # query expansion from KaizenQ teaching vocabulary
    "ml": ["machine", "learning"], "ai": ["artificial", "intelligence"],
    "js": ["javascript"], "db": ["database"], "dsa": ["data", "structures", "algorithms"],
    "oop": ["object", "oriented"], "oops": ["object", "oriented"],
    "rag": ["retrieval", "augmented", "generation"], "gen": ["generative"], "llm": ["large", "language", "model"],
    "k8s": ["kubernetes"], "nlp": ["natural", "language", "processing"],
    "cnn": ["convolutional", "neural", "network"], "rnn": ["recurrent", "neural", "network"],
    "gan": ["generative", "adversarial", "network"], "api": ["application", "programming", "interface"],
    "sql": ["structured", "query", "language"], "html": ["hypertext", "markup"],
    "css": ["cascading", "style", "sheets"], "ui": ["user", "interface"],
    "ux": ["user", "experience"], "aws": ["amazon", "web", "services"],
    "devops": ["development", "operations", "ci", "cd"],
    # Indian-English spellings students actually type. DBMS normalisation
    # lessons are titled by normal form, so expand to those terms too.
    "normalisation": ["normalization", "1nf", "2nf", "3nf", "bcnf"],
    "normalization": ["1nf", "2nf", "3nf", "bcnf"],
    "organisation": ["organization"],
    "behaviour": ["behavior"],
}

# Common student misspellings (2026-12-28: "Genarative AI" typed inside a
# Legal lesson returned no-match). Corrected before search/compose so a
# typo never blocks an answer the course data clearly contains.
TYPOS = {
    "genarative": "generative", "generitive": "generative",
    "genrative": "generative", "artifical": "artificial",
    "artificiall": "artificial", "inteligence": "intelligence",
    "machne": "machine", "mashine": "machine", "lerning": "learning",
    "learnig": "learning", "pyhton": "python", "pythn": "python",
    "javascrpt": "javascript", "javasript": "javascript",
    "databse": "database", "databese": "database",
    "algorthm": "algorithm", "algoritm": "algorithm",
    "strucures": "structures", "stuctures": "structures",
    "netwrok": "network", "netwrk": "network",
    "operatng": "operating", "systm": "system",
    "functoin": "function", "fuction": "function",
    "varible": "variable", "variabel": "variable",
    "progamming": "programming", "programing": "programming",
    "develpment": "development", "devlopment": "development",
    "kuernetes": "kubernetes", "kubernets": "kubernetes",
    "quantam": "quantum", "quntum": "quantum",
    "normalizaton": "normalization", "normalisationn": "normalization",
    "supervized": "supervised", "unsupervized": "unsupervised",
    "recurssion": "recursion", "recurrsion": "recursion",
    "polymorphsim": "polymorphism", "inheritence": "inheritance",
    "encapsulaton": "encapsulation", "abstaction": "abstraction",
    "compilor": "compiler", "interprter": "interpreter",
    "securty": "security", "encrytion": "encryption",
    "authentcation": "authentication", "authorizaton": "authorization",
}

def correct_typos(text: str) -> str:
    return re.sub(r"[a-z]+", lambda m: TYPOS.get(m.group(0), m.group(0)),
                  (text or "").lower())

def _edit_distance(a: str, b: str, cap: int) -> int:
    if abs(len(a) - len(b)) > cap:
        return cap + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1,
                           prev[j - 1] + (ca != cb)))
        if min(cur) > cap:
            return cap + 1
        prev = cur
    return prev[-1]

def _stem(t: str) -> str:
    """Light suffix normalisation so learn/learning/learned and
    model/models meet in the index. Applied to index and query alike;
    short/technical tokens (css, sql, class) are left alone."""
    if len(t) <= 4 or not t.isalpha():
        return t
    if t.endswith("ies") and len(t) > 5:
        return t[:-3] + "y"
    if t.endswith("ing") and len(t) > 6:
        base = t[:-3]
        return base[:-1] if len(base) > 3 and base[-1] == base[-2] else base
    if t.endswith("ed") and len(t) > 5:
        return t[:-2]
    if t.endswith("es") and len(t) > 5 and not t.endswith("ss"):
        return t[:-2]
    if t.endswith("s") and not t.endswith(("ss", "us", "is")):
        return t[:-1]
    return t

def tokens(text: str) -> list[str]:
    out = []
    for t in TOKEN.findall((text or "").lower()):
        # "Explain simply." tokenised as "simply." — not a stopword, so
        # the relevance guard rejected every chunk. Strip sentence dots.
        t = t.strip(".")
        if not t:
            continue
        if t in STOP or (len(t) <= 2 and t not in SYNONYMS):
            continue
        out.append(_stem(t))
        out.extend(SYNONYMS.get(t, []))
    return out

class HybridIndex:
    def __init__(self, chunks: list[dict]):
        self.chunks = chunks
        self.df: Counter = Counter()
        self.postings: dict[str, list[int]] = defaultdict(list)
        for i, c in enumerate(chunks):
            weighted = c["text"] + " " + (c["lessonTitle"] + " ") * 3 + \
                       (c["moduleTitle"] + " ") * 2 + c["courseTitle"]
            tf = Counter(tokens(weighted))
            c["_tf"] = tf; c["_len"] = sum(tf.values()) or 1
            for term in tf:
                self.df[term] += 1
                self.postings[term].append(i)
        self._vocab_by_first: dict[str, list[str]] = defaultdict(list)
        for term in self.df:
            if len(term) >= 4 and term.isalpha():
                self._vocab_by_first[term[0]].append(term)
        n = max(1, len(chunks))
        self.avg_len = sum(c["_len"] for c in chunks) / n
        self.idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in self.df.items()}
        # Precompute everything search used to rebuild per candidate per
        # query (2026-12-29 scale fix): term set for coverage (was
        # set(c["_tf"]) for every scored chunk), title/context term sets
        # for MMR bonuses (was re-tokenising titles every MMR round).
        # Exact same values, computed once at index build.
        self.postings = {t: tuple(ids) for t, ids in self.postings.items()}
        for c in chunks:  # TF-IDF vector norm
            c["_norm"] = math.sqrt(sum(( (1 + math.log(f)) * self.idf.get(t, 0)) ** 2
                                       for t, f in c["_tf"].items())) or 1.0
            c["_tf_set"] = frozenset(c["_tf"])
            c["_title_terms"] = frozenset(
                tokens(c["lessonTitle"] + " " + c["courseTitle"]))
            c["_context_terms"] = frozenset(tokens(
                c["courseTitle"] + " " + c["courseSlug"].replace("-", " ")
                + " " + c["moduleTitle"]))
            c["_lesson_key"] = (c["courseSlug"], c["lessonTitle"])
        # Local vector index (2026-12-28): semantic neighbour expansion
        # so meaning-based questions match lessons that never use the
        # student's exact words. Packed neighbours load when present,
        # otherwise built in-process from the chunks.
        from pathlib import Path as _Path
        from .vector_index import LocalVectorIndex, load_packed_neighbours
        packed = _Path(__file__).resolve().parent.parent / "data" \
            / "vector_index.json.gz"
        self.vector = LocalVectorIndex(
            chunks, self.idf, load_packed_neighbours(packed))

    def vector_stats(self) -> dict:
        return self.vector.stats()

    def _correct_question(self, question: str) -> str:
        """Typo map + small edit-distance match against index vocabulary.

        Only unknown words (not in the index) of length >= 5 are fuzzy
        matched, same first letter, distance <= 1 (<= 2 for long words),
        most frequent vocabulary term wins. Known words never change.
        """
        out = []
        for w in correct_typos(question).split():
            core = w.strip("?.!,")
            if len(core) >= 5 and core.isalpha() and core not in self.df \
                    and core not in STOP and core not in SYNONYMS:
                cap = 2 if len(core) >= 9 else 1
                best, best_df = None, -1
                for cand in self._vocab_by_first.get(core[0], []):
                    if _edit_distance(core, cand, cap) <= cap \
                            and self.df[cand] > best_df:
                        best, best_df = cand, self.df[cand]
                if best:
                    w = w.replace(core, best)
            out.append(w)
        return " ".join(out)

    def search(self, question: str, course_slug: str | None = None,
               top_k: int = 5) -> list[tuple[float, dict]]:
        question = self._correct_question(question)
        hits = self._search_once(question, course_slug, top_k)
        if not hits and course_slug:
            # Cross-course question from a lesson page (2026-12-28:
            # "Explain Gen AI" inside a Cloud lesson returned no-match).
            # The scoped relevance guard can empty the results even when
            # another of the 83 courses answers it — search all courses
            # before giving up.
            return self._search_once(question, None, top_k)
        return hits

    def _search_once(self, question: str, course_slug: str | None = None,
                     top_k: int = 5) -> list[tuple[float, dict]]:
        terms = tokens(question)
        # Semantic concept expansion: "how does a computer learn from
        # examples" is asking about Machine Learning, but lessons say
        # training data / model / patterns, never "computer" or
        # "examples" — without expansion a computer-vision chunk won
        # on the stray word "computer" (live retest 2026-12-28).
        qset = set(terms)
        learn_concept = bool(qset & {"learn", "learns", "learning"}) and \
            bool(qset & {"example", "examples", "data", "experience",
                         "computer"})
        if learn_concept:
            terms += ["machine", "learning", "training", "data",
                      "model", "patterns"]
        # Intent/topic concept expansion: the fix for a problem is rarely
        # in the same sentence as its definition ("how to reduce
        # overfitting" -> regularisation/dropout/cross-validation).
        CONCEPTS = [
            ({"overfit", "overfitting"}, {"reduce", "avoid", "prevent", "fix", "control"},
             ["regularisation", "regularization", "dropout", "cross", "validation", "more", "data"]),
            ({"attention"}, {"transformer", "mechanism", "work", "works"},
             ["query", "key", "value", "token", "weight"]),
            ({"rag"}, {"improve", "better", "quality", "accuracy"},
             ["hybrid", "search", "reranking", "chunking", "evaluation", "retrieval"]),
            ({"interview"}, {"prepare", "preparation", "tips"},
             ["practice", "project", "example", "confidence"]),
        ]
        for topic, intent_words, extra in CONCEPTS:
            if qset & topic and qset & intent_words:
                terms += extra
        if not terms or not self.chunks:
            return []
        cand: set[int] = set()
        for t in set(terms):
            cand.update(self.postings.get(t, ()))
        vec_scores = self.vector.search(terms)
        cand.update(vec_scores)
        qtf = Counter(terms)
        qnorm = math.sqrt(sum(((1 + math.log(f)) * self.idf.get(t, 0)) ** 2
                              for t, f in qtf.items())) or 1.0
        # Distinct terms with their multiplicity: identical scores to the
        # old per-occurrence loop (duplicates from synonym/concept
        # expansion still count), without re-looking-up idf/log per chunk.
        term_data = [(t, count, self.idf.get(t, 0.0),
                      (1 + math.log(count)) * self.idf.get(t, 0.0))
                     for t, count in qtf.items()]
        avg_len = self.avg_len
        scored = []
        for i in sorted(cand):  # sorted: deterministic tie-breaking
            c = self.chunks[i]
            if course_slug and c["courseSlug"] != course_slug:
                continue
            tf = c["_tf"]
            len_factor = 1.2 * (0.25 + 0.75 * c["_len"] / avg_len)
            bm25 = cosine = 0.0
            for t, count, idf, qweight in term_data:
                f = tf.get(t, 0)
                if not f:
                    continue
                bm25 += count * idf * (f * 2.2) / (f + len_factor)
                cosine += count * qweight * ((1 + math.log(f)) * idf)
            cosine /= (qnorm * c["_norm"])
            vec = vec_scores.get(i, 0.0)
            if bm25 > 0 or vec >= 0.15:
                scored.append([bm25, cosine, vec, c, i, 0.0])
        if not scored:
            return []
        # Relevance guard: top chunk must cover most of the student's own
        # words (synonyms count for their word). Prevents a rare stray word
        # ("unknown", "score") answering an unrelated question.
        raw = [t.strip(".") for t in TOKEN.findall(question.lower())
               if t.strip(".") not in STOP and (len(t.strip(".")) > 2 or t.strip(".") in SYNONYMS)]
        if raw:
            groups = [{t, *SYNONYMS.get(t, [])} for t in dict.fromkeys(raw)]
            if learn_concept:
                # The student's words map onto ML vocabulary: a chunk
                # about machine learning / training data covers
                # "computer", "learn" and "examples".
                ml_terms = {"machine", "learning", "training", "data",
                            "model", "patterns"}
                groups = [g | ml_terms if g & {"computer", "learn",
                                                "learns", "example",
                                                "examples"} else g
                          for g in groups]
            # IDF-weighted: a missing rare topic word ("cricket") counts
            # more than a missing common word ("basics").
            weights = [max([self.idf.get(t, math.log(1 + len(self.chunks))) for t in g])
                       for g in groups]
            total_weight = sum(weights)
            # Coverage computed once per chunk against the precomputed
            # term set (was: rebuild set(c["_tf"]) up to 3x per chunk).
            for x in scored:
                ct = x[3]["_tf_set"]
                x[5] = sum(w for w, g in zip(weights, groups)
                           if g & ct) / total_weight
            # Exact coverage as before, OR a strong semantic vector
            # match (meaning-based question, lesson uses other words).
            # Vector-only hits still need real cosine strength so stray
            # off-topic questions (cricket, biryani) stay no-match.
            scored = [x for x in scored if x[5] >= 0.65 or x[2] >= 0.22]
            if not scored:
                return []
            if len(groups) <= 2 and max(x[5] for x in scored) < 1.0 \
                    and max(x[2] for x in scored) < 0.30:
                return []
        # Reciprocal-rank fusion of the three rankings. Chunk index is
        # the tie-breaker so equal scores rank identically every run.
        by_bm = sorted(scored, key=lambda x: (-x[0], x[4]))
        by_cos = sorted(scored, key=lambda x: (-x[1], x[4]))
        by_vec = sorted(scored, key=lambda x: (-x[2], x[4]))
        rank_bm = {x[4]: r for r, x in enumerate(by_bm)}
        rank_cos = {x[4]: r for r, x in enumerate(by_cos)}
        rank_vec = {x[4]: r for r, x in enumerate(by_vec)}
        fused = sorted(scored, key=lambda x: (
            -(1/(60+rank_bm[x[4]]) + 1/(60+rank_cos[x[4]])
              + 1/(60+rank_vec[x[4]])), x[4]))
        best_bm = by_bm[0][0] or 1.0
        fused = [x for x in fused
                 if x[0] >= best_bm * 0.30 or x[2] >= 0.22][:30]
        # MMR: relevance minus overlap with already-picked lessons.
        # Title-match bonus: a lesson *about* the topic beats a lesson that
        # merely mentions the words (audit: "HTML vs CSS" retrieved a JSX
        # notes chunk). Per-lesson cap stops one lesson filling all sources
        # (audit: SQL join cited the same lesson 4 times).
        qterms = set(terms)
        sides = _comparison_sides(question)
        course_question = bool(re.search(
            r"\b(course|learn in|curriculum|syllabus)\b", question.lower()))
        # Per-candidate relevance parts that do not depend on what has
        # been picked: compute once for the <=30 fused candidates, not
        # once per MMR round (was: re-tokenising titles/context and
        # re-scanning chunk text for comparison sides every round).
        # Title bonus: a lesson *about* the topic beats a mention.
        # Context bonus: "normalisation in DBMS" prefers the DBMS course.
        # Overview penalty: course marketing is not a lesson answer.
        # KB penalty: extra knowledge base supplements real lessons.
        prepared = []
        for bm, cos, vec, c, i, _cov in fused:
            rel = bm / best_bm + cos + vec \
                + 0.6 * len(qterms & c["_title_terms"]) / max(1, len(qterms)) \
                + 0.5 * len(qterms & c["_context_terms"]) / max(1, len(qterms)) \
                - (0.6 if c["moduleTitle"] == "Course overview"
                   and not course_question else 0.0) \
                - (0.45 if c["courseSlug"] == "kaizenq-knowledge-base" else 0.0)
            mentions = tuple(_mentions_side(c["text"], side) for side in sides)
            prepared.append([bm, vec, c, rel, mentions])
        picked: list[tuple[float, dict]] = []
        picked_terms: list[frozenset] = []
        picked_sides: set[int] = set()
        lesson_counts: Counter = Counter()
        while prepared and len(picked) < top_k:
            pool = [x for x in prepared
                    if lesson_counts[x[2]["_lesson_key"]] < 2] or prepared
            best, best_score = None, -1e9
            for entry in pool:
                bm, vec, c, rel, mentions = entry
                # Comparison coverage: keep picking until each side has
                # a chunk (ML vs deep learning retrieved only
                # deep-learning chunks, so the ML side was unanswerable).
                side_bonus = 0.8 if any(
                    mentions[s] and s not in picked_sides
                    for s in range(len(sides))) else 0.0
                ct = c["_tf_set"]
                overlap = 0.0
                for pt in picked_terms:
                    overlap = max(overlap, len(ct & pt) / max(1, len(ct | pt)))
                # Vector-only hit gets an effective BM25 floor so
                # local_rag's score gate treats it as a real match.
                score = 0.75 * (rel + side_bonus) - 0.25 * overlap
                if score > best_score:
                    best, best_score = entry, score
            prepared = [x for x in prepared if x is not best]
            bm, vec, c, _rel, mentions = best
            picked.append((max(bm, vec * 6), c))
            picked_terms.append(c["_tf_set"])
            picked_sides.update(s for s in range(len(sides)) if mentions[s])
            lesson_counts[c["_lesson_key"]] += 1
        return picked

# Lesson-template boilerplate. The 2026-12-28 live audit (12 student
# questions) showed retrieval usually found the right lesson, but answer
# composition ranked sentences by keyword hits only, so students got
# "Learning Objectives...", "Concept Flowchart Why This Lesson Matters...",
# module headings and practice tasks, with the actual definition buried at
# point 6 or missing. These markers are template text, never an answer.
_BOILERPLATE = (
    "learning objectives", "concept flowchart", "why this lesson matters",
    "key takeaways", "practice exercise", "your task", "module goal",
    "in this lesson you will", "after completing this", "you will be able to",
    "questions from page", "common mistakes", "re-read the module",
    "list the key terms", "upi payment", "card payment", "check question",
    "next step:", "interview questions", "complete notes",
    # Round 2 (retest after PR #112): exact template sentences that still
    # ranked as answer points. Objectives, course advertising and the
    # "organised digital register" analogy boilerplate are never answers.
    "explain it in your own words", "explain them in your own words",
    "you will build skills", "this professional kaizenq course teaches",
    "step by step in simple language", "tells us how that register is structured",
    "organised digital register", "organized digital register",
    "real-world connection", "real world connection",
    "from fundamentals to advanced concepts including",
    "hands-on practice in every module", "final project and career guidance",
    "fastest way to master", "with at least 5 rows",
)
_BOILERPLATE_RE = (
    # "<Lesson> is a core DBMS concept every developer ... uses daily."
    re.compile(r"\bis a core\b.+\bconcept\b.+\buses daily\b", re.I),
    # Objective imperatives: "Understand X and explain...", "Construct..."
    re.compile(r"^(understand|construct|identify|distinguish|detail|list|"
               r"describe|explain)\b.+\b(and explain|in your own words)\b", re.I),
    re.compile(r"^(construct|identify|distinguish)\b", re.I),
)
_DEF_STRONG = re.compile(r"\bdefinition\s*:", re.I)
_DEF_WEAK = re.compile(
    r"\b(is|are)\s+(a|an|the)\b|\brefers to\b|\bmeans\b|\bstands for\b", re.I)


def _clean_sentence(s: str) -> str | None:
    """Strip template prefixes; return None for pure boilerplate/code."""
    s = s.strip().strip("-• ").strip()
    s = re.sub(r"^(🚀\s*)?(example|answer)\s*:\s*", "", s, flags=re.I)
    # "Real-World Example A support team uses..." — heading glued to the
    # example sentence; keep the sentence only.
    s = re.sub(r"^real[- ]world example\s+", "", s, flags=re.I)
    low = s.lower()
    # "... Concept Flowchart Why This Lesson Matters <real sentence>":
    # keep only the real sentence after the last template marker.
    cut = -1
    for marker in ("why this lesson matters", "concept flowchart"):
        pos = low.rfind(marker)
        if pos > cut:
            cut = pos + len(marker)
    if cut > 0:
        tail = s[cut:].strip(" -:").strip()
        if len(tail) >= 40:
            s, low = tail, tail.lower()
    # Repeated module heading glued to a definition:
    # "Module 4: ... 4.1 Introduction to Pods A Pod is the smallest..."
    if low.startswith(("module ", "unit ", "chapter ")):
        m = re.search(r"([A-Z][A-Za-z0-9]+(?: [A-Za-z0-9]+){0,2}\s+(?:is|are)\s+(?:a|an|the)\s+.+)$", s)
        if m:
            s, low = m.group(1).strip(), m.group(1).lower()
    # Numbered section heading glued to a sentence:
    # "15.1 Iterators and Iterables An iterable is any Python object..."
    m = re.match(r"^\d+\.\d+\s+(?:(?:[A-Z][A-Za-z]+|and|of|to|&) )+(?=(?:[A-Z][a-z]+|An|A|The) (?:[a-z]+ ){0,2}(?:is|are) )", s)
    if m:
        s, low = s[m.end():].strip(), s[m.end():].lower()
    # "Core Concepts <Heading> Definition: <text>" (PR #110 definition
    # lines): keep heading + definition, drop the template label.
    m = re.match(r"(?i)^core concepts\s+(.+?)\s+definition\s*:\s*(.+)$", s)
    if m:
        s = f"{m.group(1).strip()} — Definition: {m.group(2).strip()}"
        low = s.lower()
    if any(b in low for b in _BOILERPLATE):
        return None
    if any(p.search(s) for p in _BOILERPLATE_RE):
        return None
    if "\\" in s:  # escaped code fragments, e.g. "\ remove(val)\ ..."
        return None
    if re.match(r"(?i)^(understand|explain|learn)\b", s) and len(s) < 90 \
            and not _DEF_WEAK.search(s):
        return None  # short objective line, e.g. "Understand React's..."
    if s.endswith("?"):  # a question from the lesson is not an answer
        return None
    if "<" in s and ">" in s:  # JSX/HTML/command placeholders
        return None
    if re.search(r"\b(import|export default|function\s+\w+\s*\()", s):
        return None
    if re.match(r"(?i)(task|step|module|unit|chapter)\s+\d+\b", s):
        return None
    return s


def _raw_terms(question: str) -> set[str]:
    return {t.strip(".") for t in TOKEN.findall(question.lower())
            if t.strip(".") not in STOP
            and (len(t.strip(".")) > 2 or t.strip(".") in SYNONYMS)}


def _defines_topic(s: str, topic_terms: set[str]) -> bool:
    """True if s defines one of topic_terms (not just any term).

    Round 2: "Definition: Retrieval metrics..." outranked the RAG
    definition for "What is RAG?" because every Definition: line got the
    same bonus. The defined term must match what the student asked.
    """
    low = s.lower()
    m = _DEF_STRONG.search(s)
    if m:
        heading = low[:m.start()]
        opening = " ".join(low[m.end():].split()[:8])
        return any(t in heading or t in opening for t in topic_terms)
    m = _DEF_WEAK.search(s)
    if m:
        subject = " ".join(low[:m.start()].split()[-5:])
        return any(t in subject for t in topic_terms)
    return False


def _comparison_sides(question: str) -> list[tuple[str, set[str]]]:
    """(phrase, terms) per side for "difference between X and Y" / "X vs Y".

    Phrase matching matters: for "ML vs deep learning", a sentence
    mentioning only "deep learning" must not satisfy the ML side just
    because synonym expansion put "learning" in both term sets.
    """
    q = question.lower().strip().rstrip("?.")
    m = re.search(r"difference between (.+?) and (.+)$", q) or \
        re.search(r"^(.+?) (?:vs|versus) (.+)$", q)
    if not m:
        return []
    sides = []
    for part in m.groups():
        part = re.sub(r"\s+(difference|in simple words)$", "", part.strip())
        part = re.split(r"\s+in\s+", part)[0]  # "tuple in Python" -> tuple
        part = re.sub(r"^(what is|what are|the)\s+", "", part)
        terms = set(tokens(part))
        if terms:
            sides.append((part, terms))
    return sides if len(sides) == 2 else []


def _mentions_side(s: str, side: tuple[str, set[str]]) -> bool:
    phrase, terms = side
    low = s.lower()
    if re.search(r"\b" + re.escape(phrase) + r"\b", low):
        return True
    # Expanded form of an abbreviation side: "ml" -> "machine learning".
    expanded = [t for t in terms if t != phrase]
    return bool(expanded) and all(t in low for t in expanded)


# Example intent needs an explicit request. The bare word "examples"
# in a how/what question ("how does a computer learn from examples")
# is topic content, not a request for an example — treating it as
# intent led that semantic query to a computer-vision example instead
# of the Machine Learning definition (live retest 2026-12-28).
_EXAMPLE_RE = re.compile(
    r"\b(give|show|tell|provide|share)\b[^?.]{0,40}\bexamples?\b"
    r"|\b(real[- ]world|practical)\s+examples?\b"
    r"|\bexamples?\s+(of|for)\b"
    r"|\bwith\s+(an?\s+)?examples?\b"
    r"|\b(give|show|tell|provide|share)\b[^?.]{0,40}\b(use case|application)\b",
    re.I)
_EXAMPLE_SENTENCE_RE = re.compile(
    r"\b(for example|e\.g\.|such as|imagine|suppose|like writing|like a|like an|"
    r"in real life|real[- ]world|practical)\b", re.I)
_EXAMPLE_HEADING_RE = re.compile(r"^\s*real[- ]world example\b", re.I)
# Opposite concepts taught side by side: an example of the opposite is
# not an example of the asked topic (live 2026-12-28: "example of
# Generative AI" led with the Discriminative AI spam-filter definition
# because it contains "like a").
_OPPOSITES = {"generative": "discriminative", "discriminative": "generative",
              "supervised": "unsupervised", "unsupervised": "supervised"}


def _is_example_sentence(s: str, raw: set[str], heading: bool = False) -> bool:
    """True if s can lead an example-intent answer for topic `raw`.

    Round 2: Definition: lines are never the example, even when they
    contain "like a ..." — the example inside a definition belongs to
    the defined term, which may be the opposite concept. A sentence
    under a "Real-World Example" heading, or one with an example marker
    AND a topic term, qualifies.
    """
    low = s.lower()
    if _DEF_STRONG.search(s):
        return False
    topic = {t for t in raw if len(t) > 2}
    for t in list(topic):
        topic.update(SYNONYMS.get(t, []))
    for t in raw:
        opp = _OPPOSITES.get(t)
        if opp and opp in low and t not in low:
            return False
    if heading:
        return True
    if not _EXAMPLE_SENTENCE_RE.search(s):
        return False
    return not topic or any(t in low for t in topic)


def _intent(question: str, mode: str = "tutor") -> str:
    q = question.lower()
    if mode in ("quiz", "interview"):
        return mode
    if _EXAMPLE_RE.search(q):
        return "example"
    if re.search(r"\b(summarize|summary|key concepts|bullet points)\b", q):
        return "summary"
    if re.search(r"\bquiz me\b", q):
        return "quiz"
    if "interview" in q:
        return "interview"
    return mode


def _best_sentences(question: str, chunks: list[dict], limit: int = 5):
    question = correct_typos(question)
    terms = set(tokens(question))
    raw = _raw_terms(question)
    sides = _comparison_sides(question)
    course_question = bool(re.search(r"\b(course|learn in|curriculum|syllabus)\b",
                                     question.lower()))
    # Question-level flags once, not per sentence (scale fix).
    intent = _intent(question)
    qlow = question.lower()
    want_advantage = bool(re.search(
        r"\b(advantage|benefit|why use|use case|application)s?\b", qlow))
    want_disadvantage = bool(re.search(
        r"\b(disadvantage|limitation|drawback|problem)s?\b", qlow))
    want_howto = bool(re.search(
        r"\b(how to|steps|reduce|avoid|prevent|fix|improve)\b", qlow))
    ranked = []
    for i, chunk in enumerate(chunks, 1):
        for sent in re.split(r"(?<=[.!?])\s+", chunk["text"]):
            heading_example = bool(_EXAMPLE_HEADING_RE.match(sent.strip()))
            s = _clean_sentence(sent)
            if not s or not (40 <= len(s) <= 340):
                continue
            low = s.lower()
            hits = sum(1 for t in terms if t in low)
            if not hits:
                continue
            score = hits * 2.0 + 1.0 / i
            # Definition first: that is what a student asked for — but
            # only when it defines the asked topic (round 2).
            if _DEF_STRONG.search(s):
                score += 6.0 if _defines_topic(s, raw) else 1.0
            elif _DEF_WEAK.search(s):
                score += 3.0 if _defines_topic(s, raw) else 0.5
            # Example intent: a concrete example sentence must lead, not
            # definitions (2026-12-28 screenshot: "real-world example of
            # Generative AI" answered with three definitions; round 2:
            # the Discriminative definition then led because of "like a").
            example_ok = _is_example_sentence(s, raw, heading_example)
            if intent == "example" and example_ok:
                score += 9.0 + (4.0 if heading_example else 0.0)
            # Comparison questions need sentences covering both sides.
            if len(terms) >= 2 and hits >= 2:
                score += 2.0
            # Intent markers: advantages/how-to/steps questions need
            # sentences that actually carry that information.
            if want_advantage and re.search(r"\b(advantage|benefit|helps|useful|used for|allows|improves)\b", low):
                score += 4.0
            if want_disadvantage and re.search(r"\b(limitation|drawback|problem|risk|difficult|however)\b", low):
                score += 4.0
            if want_howto and re.search(r"\b(use|add|apply|reduce|avoid|prevent|regularis|regulariz|dropout|validate|practice|first|then|step)\b", low):
                score += 3.0
            if chunk.get("moduleTitle") == "Course overview" and not course_question:
                score -= 8.0
            ranked.append((score, i, s, example_ok, len(ranked)))
    ranked.sort(key=lambda x: (-x[0], x[4]))  # deterministic ties

    def norm_of(s: str) -> str:
        return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", "", s.lower())).strip()

    out, seen = [], []

    def take(entry) -> bool:
        _, i, s = entry[0], entry[1], entry[2]
        norm = norm_of(s)
        if any(norm[:70] == prev[:70] or norm in prev or prev in norm
               for prev in seen):
            return False
        # Near-duplicate definitions ("Overfitting is when a model
        # memorises..." twice in different words) waste answer slots.
        words = set(norm.split())
        for prev in seen:
            pw = set(prev.split())
            if words and pw and len(words & pw) / len(words | pw) >= 0.72:
                return False
        seen.append(norm); out.append((i, s))
        return True

    # Example intent: reserve slot 1 for the best concrete example.
    if _intent(question) == "example":
        ex = next((e for e in ranked if e[3]), None)
        if ex:
            take(ex)
    # Comparison: reserve the first slots for one definition per side
    # (list mutable AND tuple immutable; HTML AND CSS), in side order.
    # A sentence covering both sides satisfies both.
    if sides:
        covered: set[int] = set()
        for side_idx, side in enumerate(sides):
            if side_idx in covered or len(out) >= limit:
                continue
            candidates = [e for e in ranked if _mentions_side(e[2], side)]
            pick = next((e for e in candidates if _defines_topic(e[2], side[1])),
                        candidates[0] if candidates else None)
            if pick and take(pick):
                for j, other in enumerate(sides):
                    if _mentions_side(pick[2], other):
                        covered.add(j)
    # Multi-part questions ("what is X and how to reduce it") must answer
    # every part: reserve a slot for the best sentence of each part.
    parts = [p for p in re.split(r"\band\b|\?", question.lower()) if len(p.split()) >= 3]
    if len(parts) >= 2 and not sides:
        for part in parts[:3]:
            if len(out) >= limit:
                break
            pterms = set(tokens(part))
            if not pterms:
                continue
            best = next((e for e in ranked
                         if any(t in e[2].lower() for t in pterms)), None)
            if best:
                take(best)
    for entry in ranked:
        if len(out) >= limit:
            break
        take(entry)
    return out

def compose_answer(question: str, hits: list[tuple[float, dict]], mode: str = "tutor",
                   language_style: str = "english", lesson_excerpt: str = "",
                   lesson_title: str = "") -> dict | None:
    question = correct_typos(question)
    chunks = [c for _, c in hits]
    if len(lesson_excerpt) >= 120:
        chunks = [{"text": lesson_excerpt[:1800], "courseSlug": "", "courseTitle": "Current lesson",
                   "moduleTitle": "", "lessonTitle": lesson_title or "Current lesson",
                   "lessonId": ""}] + chunks[:4]
    if not chunks:
        return None
    sources = [{"index": i, "courseSlug": c["courseSlug"], "courseTitle": c["courseTitle"],
                "moduleTitle": c["moduleTitle"], "lessonTitle": c["lessonTitle"],
                "lessonId": c["lessonId"]} for i, c in enumerate(chunks, 1)]
    telugu = language_style in ("simple_telugu_mix", "te")
    sentences = _best_sentences(question, chunks)
    intent = _intent(question, mode)
    if intent == "quiz":
        lines = ["Quiz time — KaizenQ lesson nunchi ne questions:" if telugu
                 else "Quiz time — questions from your KaizenQ lessons:"]
        chosen = sentences[:3]
        for n, (src, s) in enumerate(chosen, 1):
            term = next((t for t in tokens(question) if t in s.lower()), "")
            blanked = re.sub(re.escape(term), "______", s, count=1, flags=re.I) if term else s
            lines.append(f"\n{n}. Fill in the blank [{src}]: {blanked}")
        lines.append("\nAnswers: " + ", ".join(
            f"{n}. {next((t for t in tokens(question) if t in s.lower()), 'see lesson')}"
            for n, (_, s) in enumerate(chosen, 1)))
    elif intent == "interview":
        topic = (re.search(r'"([^"]+)"', question) or [None, lesson_title or "this topic"])[1]
        lines = ["Interview Q&A from KaizenQ lessons:",
                 f"\nQ1: What is {topic}?"]
        lines += [f"A: {s} [{src}]" if n == 0 else f"- {s} [{src}]"
                  for n, (src, s) in enumerate(sentences[:5])]
        lines.append("\nFollow-up to practise: explain this with one real project example.")
    else:
        if intent == "example":
            lines = ["Real-world example from your KaizenQ course material:"]
        elif intent == "summary":
            lines = ["Summary from your KaizenQ course material:"]
        else:
            lines = ["Sare, mana KaizenQ lesson data nunchi simple ga cheptanu:" if telugu
                     else "From your KaizenQ course material:"]
        if sentences:
            for n, (src, s) in enumerate(sentences, 1):
                prefix = "Example: " if intent == "example" and n == 1 \
                    and not _DEF_STRONG.search(s) else ""
                lines.append(f"{n}. {prefix}{s} [{src}]")
        else:
            # No sentence matched the question terms (thin template
            # lessons, e.g. DBMS normalisation). Show cleaned lesson
            # sentences, never raw template text.
            shown = 0
            for i, c in enumerate(chunks, 1):
                for sent in re.split(r"(?<=[.!?])\s+", c["text"]):
                    s = _clean_sentence(sent)
                    if s and 40 <= len(s) <= 340:
                        shown += 1
                        lines.append(f"{shown}. {s} [{i}]")
                        break
                if shown >= 3:
                    break
            if not shown:
                lines.append("Your KaizenQ lessons cover this topic in "
                             f"\"{chunks[0]['lessonTitle']}\" — open that "
                             "lesson and ask me about a specific point.")
        top = chunks[0]
        if top["courseSlug"] == "kaizenq-knowledge-base":
            lines.append(f"\nNext step: revise \"{top['lessonTitle']}\" from the "
                         "KaizenQ Knowledge Base and try one small example yourself.")
        else:
            lines.append(f"\nNext step: open \"{top['lessonTitle']}\" in {top['courseTitle']} "
                         "and try one small example yourself.")
        lines.append("Check question: can you explain the first point in your own words?")
    return {"success": True, "answer": "\n".join(lines), "provider": "kaizenq-llm-rag-v4",
            "mode": mode, "sources": sources,
            "grounded": bool(sentences), "source_count": len(sources)}
