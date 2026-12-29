"""KaizenQ local vector index — free in-process vector search.

Honest naming: this is a *local* vector index, not a hosted vector
database (no Pinecone, no API key, zero cost, Render Free safe).

How it works
------------
1. Every chunk becomes a sparse TF-IDF unit vector (term -> weight).
2. A co-occurrence neighbour map is learned from the chunk corpus:
   terms that repeatedly appear together in lessons (learn ~ training,
   tables ~ rows/columns) become semantic neighbours. This is the
   classic vector-space / distributional-semantics idea behind LSA
   embeddings, kept sparse and pure-stdlib so startup stays fast.
3. A query becomes a vector too: its own terms at full weight plus
   neighbour terms at reduced weight, so "how does a computer learn
   from examples" also searches training/data/model space even when
   the lesson never uses the student's exact words.
4. Cosine similarity between query vector and chunk vectors gives the
   vector ranking, fused with BM25 + TF-IDF in rag.HybridIndex.

The neighbour map can be packed to data/vector_index.json.gz with
build_vector_index.py and is loaded at startup when present;
otherwise it is built in-process from the chunks (about a second
for ~5k chunks) and cached for the life of the process.
"""
from __future__ import annotations
import gzip, heapq, json, math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

NEIGHBOUR_WEIGHT = 0.4     # expansion terms vs the student's own words
TOP_TERMS_PER_CHUNK = 24   # co-occurrence window, keeps build ~1s
MAX_NEIGHBOURS = 8


class LocalVectorIndex:
    """Sparse TF-IDF vectors + co-occurrence semantic neighbours."""

    def __init__(self, chunks: list[dict], idf: dict[str, float],
                 neighbours: dict[str, list[list]] | None = None):
        self.idf = idf
        self.vectors: list[dict[str, float]] = []
        self.postings: dict[str, list[int]] = defaultdict(list)
        for i, c in enumerate(chunks):
            vec = {t: (1 + math.log(f)) * idf.get(t, 0.0)
                   for t, f in c["_tf"].items()}
            norm = math.sqrt(sum(w * w for w in vec.values())) or 1.0
            vec = {t: w / norm for t, w in vec.items() if w > 0}
            self.vectors.append(vec)
            for t in vec:
                self.postings[t].append(i)
        self.postings = {t: tuple(ids) for t, ids in self.postings.items()}
        self.neighbours: dict[str, list[tuple[str, float]]] = (
            {t: [(n, float(s)) for n, s in ns]
             for t, ns in neighbours.items()}
            if neighbours else self._build_neighbours(chunks))

    # -- semantic neighbour learning -----------------------------------
    def _build_neighbours(self, chunks: list[dict]
                          ) -> dict[str, list[tuple[str, float]]]:
        df: Counter = Counter()
        cooc: dict[str, Counter] = defaultdict(Counter)
        for c in chunks:
            top = sorted(c["_tf"].items(),
                         key=lambda kv: (1 + math.log(kv[1]))
                         * self.idf.get(kv[0], 0.0), reverse=True)
            terms = [t for t, _ in top[:TOP_TERMS_PER_CHUNK]
                     if len(t) >= 3]
            for t in terms:
                df[t] += 1
            for a in terms:
                row = cooc[a]
                for b in terms:
                    if b != a:
                        row[b] += 1
        neighbours: dict[str, list[tuple[str, float]]] = {}
        for a, row in cooc.items():
            scored = []
            for b, n in row.items():
                if n < 2 and len(chunks) > 50:
                    continue  # one-off pairing in a big corpus is noise
                # Cosine-style association: shared chunks over the
                # geometric mean of both terms' chunk counts.
                score = n / math.sqrt(max(1, df[a]) * max(1, df[b]))
                if score >= 0.08:
                    scored.append((b, round(score, 4)))
            if scored:
                neighbours[a] = sorted(scored, key=lambda x: -x[1]
                                       )[:MAX_NEIGHBOURS]
        return neighbours

    # -- query side -----------------------------------------------------
    def query_vector(self, terms: list[str]) -> dict[str, float]:
        qtf = Counter(terms)
        vec: dict[str, float] = {}
        for t, f in qtf.items():
            vec[t] = vec.get(t, 0.0) + (1 + math.log(f)) \
                * self.idf.get(t, 0.0)
        for t in qtf:
            for n, score in self.neighbours.get(t, []):
                if n not in qtf:
                    vec[n] = vec.get(n, 0.0) + NEIGHBOUR_WEIGHT * score \
                        * self.idf.get(n, 0.0)
        norm = math.sqrt(sum(w * w for w in vec.values())) or 1.0
        return {t: w / norm for t, w in vec.items() if w > 0}

    def search(self, terms: list[str], top_n: int = 50
               ) -> dict[int, float]:
        """Cosine similarity of the expanded query vector, by chunk id."""
        qv = self.query_vector(terms)
        scores: dict[int, float] = defaultdict(float)
        vectors, postings = self.vectors, self.postings
        for t, qw in qv.items():
            for i in postings.get(t, ()):
                scores[i] += qw * vectors[i].get(t, 0.0)
        if len(scores) > top_n:
            # nlargest instead of a full sort; chunk index breaks ties
            # so results are identical run to run.
            keep = heapq.nlargest(top_n, scores.items(),
                                  key=lambda kv: (kv[1], -kv[0]))
            return dict(keep)
        return dict(scores)

    def stats(self) -> dict[str, Any]:
        return {"type": "local-vector-index",
                "method": "tfidf-cosine+cooccurrence-neighbours",
                "vectors": len(self.vectors),
                "dimensions": len(self.idf),
                "neighbour_terms": len(self.neighbours)}

    # -- packing ---------------------------------------------------------
    def pack(self, path: Path) -> None:
        payload = {"neighbours": {t: [[n, s] for n, s in ns]
                                  for t, ns in self.neighbours.items()}}
        with gzip.open(path, "wt", encoding="utf-8") as fh:
            json.dump(payload, fh)


def load_packed_neighbours(path: Path) -> dict[str, list[list]] | None:
    try:
        if path.is_file():
            with gzip.open(path, "rt", encoding="utf-8") as fh:
                data = json.load(fh)
            neighbours = data.get("neighbours")
            if isinstance(neighbours, dict) and neighbours:
                return neighbours
    except Exception:
        return None
    return None
