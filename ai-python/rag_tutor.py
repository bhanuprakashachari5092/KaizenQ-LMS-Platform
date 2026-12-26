"""KaizenQ RAG tutor (Phase 2): Firestore vector search + Gemini trainer.

Flow: embed question (Gemini) -> Firestore `ragChunks` findNearest (cosine)
-> top chunks as grounded context -> Gemini answer with [1][2] citations.

Everything is optional/fail-soft: if GEMINI_API_KEY or Firebase credentials
are missing, or the vector index is not ready, `rag_answer()` returns None
and main.py falls back to the existing non-RAG tutor. No secrets in code.

Env:
  GEMINI_API_KEY                  required for embeddings + answer
  GEMINI_MODEL                    default gemini-3.8-flash (as main.py)
  EMBEDDING_MODEL                 default gemini-embedding-001
  EMBEDDING_DIM                   default 768 (must match index + upload)
  FIREBASE_SERVICE_ACCOUNT_PATH   service-account JSON path (Render secret file)
  FIREBASE_SERVICE_ACCOUNT_JSON   alternative: raw JSON in env var
  RAG_TOP_K                       default 5
  RAG_MAX_DISTANCE                cosine distance cutoff, default 0.45 (strict)
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Any

_db = None
_db_tried = False
_log = logging.getLogger("kaizenq.rag")
_client = None
_client_lock = threading.Lock()
_embed_cache: "OrderedDict[str, list[float]]" = OrderedDict()
_retrieval_cache: "OrderedDict[str, tuple[float, list[dict[str, Any]]]]" = OrderedDict()
_cache_lock = threading.Lock()
_EMBED_CACHE_MAX = 512
_RETRIEVAL_CACHE_MAX = 256
_RETRIEVAL_TTL = float(os.getenv("RAG_RETRIEVAL_CACHE_TTL_SEC", "600"))


def gemini_client():
    """One shared Gemini client (connection reuse) with a hard timeout so a
    slow provider can never hang a request for minutes."""
    global _client
    if _client is not None:
        return _client
    with _client_lock:
        if _client is None:
            from google import genai
            from google.genai import types

            timeout_ms = int(os.getenv("GEMINI_TIMEOUT_MS", "45000"))
            _client = genai.Client(
                api_key=os.getenv("GEMINI_API_KEY", "").strip(),
                http_options=types.HttpOptions(timeout=timeout_ms),
            )
    return _client


def generate_with_fallback(contents: str, config: Any = None):
    """Generate with the configured model, falling back to lighter models
    when the primary is overloaded (503/429) or times out (504).

    2026-12-26: gemini-3.8-flash returned 503 'high demand' on every tutor
    call, so students only saw the raw fallback error. A single-model call
    has no recovery; this chain keeps the tutor answering."""
    primary = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()
    fallbacks = [m.strip() for m in os.getenv(
        "GEMINI_FALLBACK_MODELS", "gemini-2.5-flash,gemini-2.5-flash-lite"
    ).split(",") if m.strip()]
    models = list(dict.fromkeys([primary] + fallbacks))
    last_exc: Exception | None = None
    for model in models:
        try:
            return gemini_client().models.generate_content(
                model=model, contents=contents, config=config)
        except Exception as exc:  # noqa: BLE001 - classify by message
            msg = str(exc)
            retryable = any(s in msg for s in (
                "503", "429", "504", "UNAVAILABLE", "DEADLINE",
                "RESOURCE_EXHAUSTED", "high demand"))
            _log.warning("gemini model %s failed retryable=%s: %s",
                         model, retryable, msg[:200])
            last_exc = exc
            if not retryable:
                raise
    assert last_exc is not None
    raise last_exc


def prewarm() -> None:
    """Warm Firestore + Gemini client in background at startup."""
    def _run():
        try:
            _firestore()
            if os.getenv("GEMINI_API_KEY", "").strip():
                gemini_client()
        except Exception:
            pass
    threading.Thread(target=_run, daemon=True, name="rag-prewarm").start()


def _firestore():
    global _db, _db_tried
    if _db_tried:
        return _db
    _db_tried = True
    try:
        import firebase_admin
        from firebase_admin import credentials, firestore

        if not firebase_admin._apps:
            raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
            path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH", "").strip()
            if raw:
                cred = credentials.Certificate(json.loads(raw))
            elif path and os.path.exists(path):
                cred = credentials.Certificate(path)
            else:
                return None
            firebase_admin.initialize_app(cred)
        _db = firestore.client()
    except Exception:
        _db = None
    return _db


def firestore_db():
    """Shared Firestore client (or None) for tutor_guard cache/quota."""
    return _firestore()


def rag_configured() -> bool:
    return bool(os.getenv("GEMINI_API_KEY", "").strip()) and _firestore() is not None


def _embed_query(client: Any, question: str) -> list[float]:
    key = hashlib.sha256(question.strip().lower().encode()).hexdigest()
    with _cache_lock:
        hit = _embed_cache.get(key)
        if hit is not None:
            _embed_cache.move_to_end(key)
            return hit
    from google.genai import types

    resp = client.models.embed_content(
        model=os.getenv("EMBEDDING_MODEL", "gemini-embedding-001"),
        contents=question,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_QUERY",
            output_dimensionality=int(os.getenv("EMBEDDING_DIM", "768")),
        ),
    )
    vector = list(resp.embeddings[0].values)
    with _cache_lock:
        _embed_cache[key] = vector
        while len(_embed_cache) > _EMBED_CACHE_MAX:
            _embed_cache.popitem(last=False)
    return vector



_STOP={"what","is","a","an","the","explain","simply","with","example","how","why","when","where","which","give","tell","about","in","of","to","for","and","or","please","me","i","do","does","can","you"}
def _terms(q):
    return {w for w in re.findall(r"[a-z0-9+#.]{3,}",q.lower()) if w not in _STOP}
def _relevant(question,data):
    """Guard against loose vector hits (e.g. React question -> AWS chunk when
    React chunks are not uploaded yet). Very strong vector hits pass alone;
    otherwise a question keyword must appear in chunk title/text."""
    dist=float(data.get("distance",1.0))
    if dist<=0.30:
        return True
    terms=_terms(question)
    if not terms:
        return True
    hay=" ".join(str(data.get(k,"")) for k in ("courseSlug","courseTitle","moduleTitle","lessonTitle","text")).lower()
    return any(term in hay for term in terms)

def retrieve(question: str, course_slug: str | None = None) -> list[dict[str, Any]]:
    """Top-k course chunks for the question; [] if RAG unavailable."""
    db = _firestore()
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if db is None or not api_key:
        return []
    cache_key = hashlib.sha256(
        f"{question.strip().lower()}|{course_slug or ''}".encode()).hexdigest()
    with _cache_lock:
        cached = _retrieval_cache.get(cache_key)
        if cached and time.time() - cached[0] < _RETRIEVAL_TTL:
            _retrieval_cache.move_to_end(cache_key)
            return cached[1]
    try:
        from google.cloud.firestore_v1.base_vector_query import DistanceMeasure
        from google.cloud.firestore_v1.vector import Vector

        t0 = time.monotonic()
        vector = _embed_query(gemini_client(), question)
        query = db.collection("ragChunks")
        max_dist = float(os.getenv("RAG_MAX_DISTANCE", "0.45"))
        top_k = int(os.getenv("RAG_TOP_K", "5"))

        def _search(scoped):
            q = query.where("courseSlug", "==", scoped) if scoped else query
            docs = q.find_nearest(
                vector_field="embedding",
                query_vector=Vector(vector),
                distance_measure=DistanceMeasure.COSINE,
                limit=top_k,
                distance_result_field="distance",
            ).get()
            hits = []
            for d in docs:
                data = d.to_dict() or {}
                if float(data.get("distance", 1.0)) <= max_dist and _relevant(question, data):
                    data.pop("embedding", None)  # never ship vectors around
                    hits.append(data)
            if not hits:
                return []
            best = min(float(h.get("distance", 1.0)) for h in hits)
            return [h for h in hits if float(h.get("distance", 1.0)) <= best + 0.15]

        # Scoped + global in parallel: no second round-trip when scoped misses.
        scopes = ([course_slug] if course_slug else []) + [None]
        if len(scopes) == 2:
            with ThreadPoolExecutor(max_workers=2) as pool:
                scoped_hits, global_hits = list(pool.map(_search, scopes))
            hits = scoped_hits or global_hits
        else:
            hits = _search(None)
        _log.info("rag retrieve %.0fms hits=%d", (time.monotonic() - t0) * 1000, len(hits))
        with _cache_lock:
            _retrieval_cache[cache_key] = (time.time(), hits)
            while len(_retrieval_cache) > _RETRIEVAL_CACHE_MAX:
                _retrieval_cache.popitem(last=False)
        return hits
    except Exception:
        return []  # index not ready / quota / etc. -> caller falls back


def student_context_text(req: Any) -> str:
    """Personalization block from frontend-supplied own-student context (Phase 4)."""
    ctx = getattr(req, "student_context", None)
    if not ctx:
        return ""
    def g(k):
        return ctx.get(k) if isinstance(ctx, dict) else getattr(ctx, k, None)
    parts=[]
    if g("xp") is not None: parts.append(f"XP earned: {g('xp')}")
    if g("level") is not None: parts.append(f"Level: {g('level')}")
    if g("streak_days"): parts.append(f"Day streak: {g('streak_days')}")
    if g("weak_topics"): parts.append("Weak topics (recent quiz scores low): " + ", ".join(map(str, g("weak_topics")[:6])))
    if g("recent_quiz_summary"): parts.append(f"Recent quizzes: {g('recent_quiz_summary')}")
    if g("current_lesson"): parts.append(f"Currently studying: {g('current_lesson')}")
    if g("progress_summary"): parts.append(f"Progress: {g('progress_summary')}")
    if not parts: return ""
    return ("Student memory (use to personalize pace/examples; encourage, never shame; "
            "if a weak topic is relevant, gently revisit its basics first): " + "; ".join(parts))

def trainer_system_prompt(req: Any) -> str:
    """Phase 3 trainer brain."""
    base = (
        "You are KaizenQ's personal trainer-teacher (LLM tutor). Rules:\n"
        "1. Teach step by step in small numbered steps; one concept at a time; use a tiny example.\n"
        "2. End with exactly ONE short check question (except debug mode: end with a verify step).\n"
        "3. If the student answered wrong or is confused, correct gently: praise effort, show the exact mistake, give the right way, ask them to retry.\n"
        "4. Voice-friendly: short sentences, no huge tables; code only when needed and keep it short.\n"
        "5. Ground answers in provided course context and cite [1], [2]. If context is missing/partial "
        "(course index may still be uploading), say honestly what is not covered, teach only general basics "
        "clearly labelled as general, and suggest the closest KaizenQ lesson. Never invent KaizenQ content, "
        "prices, certificates, or student records.\n"
        "6. Quiz mode: ask questions one set at a time, wait-style answers at bottom; interview mode: crisp model answers + one follow-up.\n"
        "7. Telugu-mix when requested: simple English + easy Telugu words, technical terms in English."
    )
    if getattr(req, "trainer", False):
        return base
    return base + "\nTrainer mode is OFF: be concise, check question optional."

def rag_answer(req: Any, mode_instruction: str, lang_instruction: str) -> dict[str, Any] | None:
    """Grounded trainer answer with citations, or None to fall back."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    chunks = retrieve(req.question, getattr(req, "course_slug", None))
    if not chunks:
        return None
    try:
        sources = []
        context_parts = []
        for i, c in enumerate(chunks, 1):
            sources.append({
                "index": i,
                "courseSlug": c.get("courseSlug", ""),
                "courseTitle": c.get("courseTitle", ""),
                "moduleTitle": c.get("moduleTitle", ""),
                "lessonTitle": c.get("lessonTitle", ""),
                "lessonId": c.get("lessonId", ""),
            })
            context_parts.append(
                f"[{i}] {c.get('courseTitle','')} > {c.get('moduleTitle','')} > {c.get('lessonTitle','')}\n{str(c.get('text',''))[:1400]}"
            )
        trainer = trainer_system_prompt(req)
        history = "\n".join(
            f"{'Student' if h.role == 'user' else 'Tutor'}: {h.text.strip()}" for h in req.history[-8:]
        )
        prompt = "\n\n".join(filter(None, [
            trainer,
            f"Mode ({req.mode}): {mode_instruction}",
            f"Language style: {lang_instruction}",
            student_context_text(req),
            "Answer ONLY from the course context below. Cite sources inline like [1], [2]. "
            "If the context does not cover the question, say so honestly and suggest the closest lesson. "
            "Never invent KaizenQ course content.",
            "Course context:\n" + "\n\n".join(context_parts),
            f"Student code/error:\n```\n{req.student_code.strip()[:3000]}\n```" if req.student_code.strip() else "",
            f"Recent conversation:\n{history}" if history else "",
            f"Student question: {req.question.strip()}",
        ]))
        from google.genai import types

        t0 = time.monotonic()
        response = generate_with_fallback(
            prompt,
            config=types.GenerateContentConfig(
                temperature=0.4,
                max_output_tokens=int(os.getenv("GEMINI_MAX_OUTPUT_TOKENS", "1200")),
            ),
        )
        _log.info("rag generate %.0fms", (time.monotonic() - t0) * 1000)
        answer = (response.text or "").strip()
        if not answer:
            return None
        return {"success": True, "answer": answer, "provider": "gemini-rag",
                "mode": req.mode, "sources": sources}
    except Exception:
        return None
