"""KaizenQ own LLM+RAG engine v2 (no external LLM required).

2026-12-28: AI Assistant/Tutor depended entirely on Gemini; when Gemini
was overloaded students only saw "Sorry, the AI Tutor is busy".
v1 added BM25 retrieval over KaizenQ course data.
v2 (KaizenQ LLM v1) upgrades to hybrid BM25 + TF-IDF retrieval with
reciprocal-rank fusion, MMR diversity and query expansion, and ships a
prebuilt chunk index (data/kaizenq_chunks.json) inside ai-python so the
Render service works even though frontend/ is not deployed there.
Own BPE tokenizer + own neural LM live in kaizenq_llm/ (train with
train_kaizenq_llm.py). Gemini remains only for uncovered questions.
No secrets, no network calls in this module.
"""
from __future__ import annotations
import json, logging, os, re, threading
from pathlib import Path
from typing import Any

_log = logging.getLogger("kaizenq.local_rag")
_index = None
_lock = threading.Lock()
_stats = {"chunks": 0, "courses": 0, "kb_entries": 0, "engine": "kaizenq-llm-rag-v4", "vector": {}}

def _load_chunks() -> list[dict]:
    here = Path(__file__).resolve().parent
    packed = here / "data" / "kaizenq_chunks.json"
    if packed.is_file():
        try:
            chunks = json.loads(packed.read_text(encoding="utf-8"))
            if isinstance(chunks, list) and chunks:
                return chunks
        except Exception:
            _log.exception("packed chunk index unreadable, falling back to course JSON")
    from kaizenq_llm.corpus import build_chunks
    for cand in [os.getenv("COURSES_DIR", ""),
                 str(here / ".." / "frontend" / "public" / "courses-json"),
                 str(here / ".." / "data" / "courses"),
                 "frontend/public/courses-json", "data/courses"]:
        if cand and Path(cand).is_dir():
            chunks, _ = build_chunks(cand)
            if chunks:
                return chunks
    return []

def _with_extra_kb(chunks: list[dict]) -> list[dict]:
    """Append extra knowledge base chunks unless already packed in.

    The packed course index (4705 chunks) predates the KB, and
    regenerating it needs frontend course JSON that Render does not
    deploy; appending at load keeps KB searchable immediately and is
    a no-op once build_chunk_index.py packs KB into the index.
    """
    if any(c.get("courseSlug") == "kaizenq-knowledge-base" for c in chunks):
        return chunks
    try:
        from kaizenq_llm.corpus import kb_chunks
        kb = kb_chunks(Path(__file__).resolve().parent / "data" / "extra_knowledge_base.json")
    except Exception:
        _log.exception("extra knowledge base unreadable, course index only")
        return chunks
    return chunks + kb

def get_index():
    global _index
    if _index is None:
        with _lock:
            if _index is None:
                from kaizenq_llm.rag import HybridIndex
                chunks = _with_extra_kb(_load_chunks())
                _index = HybridIndex([dict(c) for c in chunks])
                _stats.update({
                    "chunks": len(chunks),
                    "courses": len({c.get("courseSlug") for c in chunks}
                                   - {"kaizenq-knowledge-base"}),
                    "kb_entries": sum(1 for c in chunks
                                      if c.get("courseSlug") == "kaizenq-knowledge-base"),
                    "vector": _index.vector_stats()})
                _log.info("KaizenQ LLM+RAG index: %s", _stats)
    return _index

def local_rag_stats() -> dict[str, Any]:
    try:
        get_index()
    except Exception:
        _log.exception("index build failed")
    return dict(_stats)

# Optional tutor name: "hello Ananya", "hello Ananya, ela unnav?" and
# "Ananya hello" are greetings, not lesson searches (2026-12-30 audit:
# that exact Telugish greeting retrieved a C string lesson).
_GREETING = re.compile(r"^((hi|hello|hey|namaste|namaskaram|good (morning|afternoon|evening))[\s,]+)?((ananya|tutor|kaizenq|sir|madam|teacher)[\s,]+)?(hi|hello|hey|namaste|namaskaram|good (morning|afternoon|evening)|bagunnava|bagunnara|ela unnav\w*|how are you|thinnava|tinnava|ananya|tutor|kaizenq)[\s!?.]*$", re.I)
_LIVE_DATA = re.compile(r"\b(today|live|latest|current)\b.*\b(score|news|weather|price|match|stock)\b|\b(score|news|weather|price)\b.*\b(today|live|now)\b", re.I)
_FOLLOWUP = re.compile(r"^(explain (more|simply|again)|more|why|how|example|give (an )?example|in simple words|artham kaledu|cheppu|continue)[\s!?.]*$", re.I)

def _human_reply(question: str, language_style: str) -> dict | None:
    """Human small-talk + honest live-data refusal. Without this, "hello
    how are you" retrieved a React 'Hello' lesson and "cricket score
    today" retrieved a statistics lesson (live audit 2026-12-29)."""
    q = question.strip()
    if _GREETING.match(q):
        telugu = language_style in ("simple_telugu_mix", "te", "telugish", "telugu") or re.search(r"bagun|ela unnav|thinnava|tinnava|namaskaram", q, re.I)
        ans = ("Nenu bagunnanu, thank you for asking. Meeru ela unnaru? "
               "Eeroju em nerchukundam? Oka topic cheppandi, simple ga explain chestanu."
               if telugu else
               "I am doing well, thank you for asking. How are you? "
               "What shall we learn today? Tell me a topic and I will explain it simply.")
        return {"success": True, "answer": ans, "provider": "kaizenq-llm-rag-v4",
                "mode": "tutor", "sources": [], "grounded": False, "source_count": 0}
    if _LIVE_DATA.search(q):
        return {"success": True,
                "answer": ("I do not have live data like today's score, news or weather, "
                           "so I will not guess. I can teach you any KaizenQ course topic "
                           "with sources — ask me about a lesson or concept."),
                "provider": "kaizenq-llm-rag-v4", "mode": "tutor", "sources": [],
                "grounded": False, "source_count": 0}
    return None

def human_reply(question: str, language_style: str = "english") -> dict | None:
    """Public fast path for small-talk / live-data honesty.

    main.py calls this before quota, cache and the compute gate so a
    greeting never queues behind CPU-heavy searches (2026-12-29 audit:
    a greeting timed out at 60s behind repeated ML questions)."""
    return _human_reply(question, language_style)


def _with_history(question: str, req: Any) -> str:
    """Follow-ups ("explain more", "example?") inherit the last student
    topic, so multi-turn conversation works like a human tutor."""
    if not _FOLLOWUP.match(question.strip()):
        return question
    for h in reversed(getattr(req, "history", []) or []):
        role = h.get("role") if isinstance(h, dict) else getattr(h, "role", "")
        text = h.get("text") if isinstance(h, dict) else getattr(h, "text", "")
        if role == "user" and text and not _FOLLOWUP.match(str(text).strip()):
            return f"{text} — {question}"
    return question

def local_rag_answer(req: Any) -> dict[str, Any] | None:
    """Grounded cited answer from KaizenQ data, or None on no match.
    Study-tool JSON requests return None for the LLM/frontend fallback."""
    question = str(getattr(req, "question", "") or "").strip()
    if not question or "ONLY valid JSON" in question:
        return None
    human = _human_reply(question, str(getattr(req, "language_style", "english") or "english"))
    if human:
        return human
    question = _with_history(question, req)
    from kaizenq_llm.corpus import clean
    from kaizenq_llm.rag import compose_answer
    idx = get_index()
    hits = idx.search(question, getattr(req, "course_slug", None))
    excerpt = clean(str(getattr(req, "lesson_content", "") or ""))
    if not hits and len(excerpt) < 120:
        return None
    if hits and hits[0][0] < 1.2 and len(excerpt) < 120:
        return None
    return compose_answer(
        question, hits,
        mode=str(getattr(req, "mode", "tutor") or "tutor"),
        language_style=str(getattr(req, "language_style", "english") or "english"),
        lesson_excerpt=excerpt,
        lesson_title=str(getattr(req, "lesson_title", "") or ""))
