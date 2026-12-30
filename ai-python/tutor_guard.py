"""Phase 6 safety/cost for /ai/tutor: optional Firebase auth, daily quota,
answer cache, usage recording. All fail-soft: Firestore problems never break
the tutor; in-memory fallbacks keep basic protection on a single instance.

2026-12-29 scale fix (live audit: first ML question 10.18s, repeats and
even a greeting timed out at 60s on Render Free):
  * Grounded KaizenQ local answers (kaizenq-llm-rag-v4) are now cached.
    Before, cache_put only accepted provider "gemini-rag", so the provider
    that actually answers almost every question was never cached and every
    repeat paid a synchronous Firestore cache_get plus a full search.
  * cache_key no longer rejects requests merely for carrying history /
    student_context (the real drawer always sends both, so almost nothing
    was cacheable). A grounded local answer does not depend on either --
    except follow-up phrasing ("explain more"), which stays uncacheable.
    lesson_content DOES affect the answer, so its hash is part of the key
    (identical lesson page -> identical content -> hits still happen).
    student_code / study-tool JSON stay uncacheable.
  * Firestore cache reads have a circuit breaker: one slow read (>1.5s)
    or failure disables Firestore cache reads for 5 minutes; the memory
    cache keeps serving. Negative entries stop repeat Firestore reads for
    questions whose result was not cacheable.
  * Background Firestore writes are bounded (2 at a time, drop when busy)
    instead of one unbounded thread per request.
  * Singleflight + a bounded compute gate (see main.py) stop identical
    questions and CPU-heavy searches from collapsing the single instance.

Env:
  TUTOR_REQUIRE_AUTH        "true" to require a valid Firebase ID token.
                            Default false: signed-out students still work
                            (frontend already sends a token when signed in).
  TUTOR_DAILY_LIMIT_USER    per signed-in user/day, default 100
  TUTOR_DAILY_LIMIT_ANON    per IP/day when anonymous, default 20
  TUTOR_CACHE_TTL_DAYS      cached answer lifetime, default 14
  TUTOR_CACHE_FIRESTORE     "false" to use the memory cache only
  TUTOR_MAX_CONCURRENT      heavy tutor computations at once, default 2
  TUTOR_QUEUE_TIMEOUT_S     wait for a compute slot, default 20
Firestore (Admin SDK, bypasses rules): tutorCache/{key}, tutorUsage/{date}_{hash}
Rules: both admin-read only; clients never write.
"""
from __future__ import annotations

import copy
import hashlib
import os
import threading
import re
import time
from collections import OrderedDict
from contextlib import contextmanager
from datetime import timezone, datetime
from typing import Any, Iterator

from rag_tutor import firestore_db

_mem_quota: dict[str, int] = {}
_quota_lock = threading.Lock()
_quota_pruned_for = ""
_mem_cache: "OrderedDict[str, dict[str, Any]]" = OrderedDict()
_mem_negative: "OrderedDict[str, float]" = OrderedDict()  # key -> expiry
_cache_lock = threading.Lock()
_MEM_CACHE_MAX = 2000  # ~2k grounded answers in RAM; repeats for 1000s of students hit memory, not CPU/Firestore
_NEGATIVE_TTL_S = 600.0

# Bounded background writes: usage/cache persistence is best-effort, the
# in-memory state is authoritative on the single Render instance. Dropping
# a persist under load is far better than unbounded threads contending
# for the GIL with student searches (2026-12-29 timeouts).
_bg_slots = threading.BoundedSemaphore(2)

# Firestore cache-read circuit breaker.
_fs_breaker_until = 0.0
_fs_breaker_lock = threading.Lock()
_FS_SLOW_S = 1.5
_FS_BREAKER_S = 300.0


def _bg(fn) -> None:
    """Fire-and-forget Firestore write: never block the student's answer,
    and never spawn unbounded threads."""
    if not _bg_slots.acquire(blocking=False):
        return  # busy: drop this best-effort persist

    def _run() -> None:
        try:
            _safe(fn)
        finally:
            _bg_slots.release()

    threading.Thread(target=_run, daemon=True).start()


def _safe(fn) -> None:
    try:
        fn()
    except Exception:
        pass


CACHE_VERSION = "v3"  # v3: grounded local answers cacheable; key carries lesson hash

# Providers whose grounded, cited answers may be cached. "gemini" (general,
# ungrounded), fallback and small-talk answers are never cached.
_CACHEABLE_PROVIDERS = {"gemini-rag", "kaizenq-llm-rag-v4"}
LOCAL_PROVIDER = "kaizenq-llm-rag-v4"

# Follow-up phrasing inherits its topic from history (local_rag._with_history),
# so its answer is history-dependent and must never be shared via cache.
_FOLLOWUP = re.compile(
    r"^(explain (more|simply|again)|more|why|how|example|give (an )?example|"
    r"in simple words|artham kaledu|cheppu|continue)[\s!?.]*$", re.I)


def require_auth() -> bool:
    return os.getenv("TUTOR_REQUIRE_AUTH", "").strip().lower() in ("1", "true", "yes")


def client_ip(request: Any) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return (fwd.split(",")[0].strip() if fwd else None) or (
        request.client.host if getattr(request, "client", None) else "anonymous"
    )


def verify_token(request: Any) -> dict[str, Any] | None:
    """Return {'uid','email'} for a valid Firebase ID token, else None.

    None covers: no token, token invalid, or Firebase not configured on the
    backend. Caller decides (via TUTOR_REQUIRE_AUTH) whether None is allowed.
    """
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    token = auth[7:].strip()
    if not token or firestore_db() is None:
        return None
    try:
        from firebase_admin import auth as fb_auth

        decoded = fb_auth.verify_id_token(token)
        return {"uid": decoded.get("uid", ""), "email": decoded.get("email", "")}
    except Exception:
        return None


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _usage_id(identity: str) -> str:
    return f"{_today()}_{hashlib.sha256(identity.encode()).hexdigest()[:24]}"


def check_and_count_quota(identity: str, signed_in: bool) -> tuple[bool, int]:
    """Memory-first quota (instant); Firestore persist in background.
    Single-instance Render: memory is authoritative while process lives."""
    global _quota_pruned_for
    limit = int(os.getenv(
        "TUTOR_DAILY_LIMIT_USER" if signed_in else "TUTOR_DAILY_LIMIT_ANON",
        "100" if signed_in else "20",
    ))
    key = _usage_id(identity)
    today = _today()
    with _quota_lock:
        _mem_quota[key] = _mem_quota.get(key, 0) + 1
        count = _mem_quota[key]
        if _quota_pruned_for != today:  # prune once a day, not per request
            _quota_pruned_for = today
            for k in [k for k in _mem_quota if not k.startswith(today)]:
                _mem_quota.pop(k, None)

    def _persist():
        db = firestore_db()
        if db is None:
            return
        from google.cloud.firestore_v1 import Increment

        db.collection("tutorUsage").document(key).set({
            "date": today, "identityHash": key.split("_", 1)[1],
            "signedIn": signed_in, "count": Increment(1),
            "updatedAt": datetime.now(timezone.utc),
        }, merge=True)

    _bg(_persist)
    return count <= limit, max(0, limit - count)


def record_usage(identity: str, *, cached: bool, provider: str) -> None:
    def _write():
        db = firestore_db()
        if db is None:
            return
        from google.cloud.firestore_v1 import Increment

        db.collection("tutorUsage").document(_usage_id(identity)).set({
            "cacheHits": Increment(1 if cached else 0),
            "ragAnswers": Increment(1 if provider in _CACHEABLE_PROVIDERS else 0),
            "lastProvider": provider,
        }, merge=True)

    _bg(_write)


def _has_student_context(req: Any) -> bool:
    ctx = getattr(req, "student_context", None)
    if not ctx:
        return False
    if isinstance(ctx, dict):
        return any(v not in (None, "", [], 0) for v in ctx.values())
    return any(getattr(ctx, f, None) not in (None, "", [], 0)
               for f in ("xp", "level", "streak_days", "weak_topics",
                         "recent_quiz_summary", "current_lesson",
                         "progress_summary"))


def cache_key(req: Any) -> str | None:
    """Shared cache key for a question whose grounded answer is shareable.

    History/student_context do not block the key: a grounded local answer
    ignores both (follow-ups excluded below), and cache_get refuses to
    serve a gemini-rag entry to a personalised request. lesson_content
    does affect composition, so it is hashed into the key.
    """
    question = str(getattr(req, "question", "") or "")
    if (getattr(req, "student_code", "") or "").strip():
        return None
    if "ONLY valid JSON" in question:  # study-tool generation, not tutoring
        return None
    if _FOLLOWUP.match(question.strip()):
        return None
    q = re.sub(r"\s+", " ", question.strip().lower()).strip(" ?!.")
    if len(q) < 8:
        return None
    lesson = (getattr(req, "lesson_content", "") or "").strip()
    lesson_hash = hashlib.sha256(lesson.encode()).hexdigest()[:16] if lesson else ""
    raw = "|".join([CACHE_VERSION, q, str(getattr(req, "course_slug", "") or ""),
                    str(getattr(req, "lesson_title", "") or ""),
                    str(getattr(req, "mode", "tutor")),
                    str(getattr(req, "language_style", "english")),
                    str(bool(getattr(req, "trainer", False))),
                    str(bool(getattr(req, "use_rag", True))), lesson_hash])
    return hashlib.sha256(raw.encode()).hexdigest()[:40]


def _mem_get(key: str) -> dict[str, Any] | None:
    with _cache_lock:
        hit = _mem_cache.get(key)
        if hit:
            _mem_cache.move_to_end(key)
            return copy.deepcopy(hit)
    return None


def _mem_put(key: str, value: dict[str, Any]) -> None:
    with _cache_lock:
        _mem_negative.pop(key, None)
        _mem_cache[key] = copy.deepcopy(value)
        _mem_cache.move_to_end(key)
        while len(_mem_cache) > _MEM_CACHE_MAX:
            _mem_cache.popitem(last=False)


def _negative_get(key: str) -> bool:
    with _cache_lock:
        expiry = _mem_negative.get(key)
        if expiry is None:
            return False
        if expiry <= time.monotonic():
            _mem_negative.pop(key, None)
            return False
        _mem_negative.move_to_end(key)
        return True


def _negative_put(key: str) -> None:
    with _cache_lock:
        if key in _mem_cache:
            return
        _mem_negative[key] = time.monotonic() + _NEGATIVE_TTL_S
        _mem_negative.move_to_end(key)
        while len(_mem_negative) > _MEM_CACHE_MAX:
            _mem_negative.popitem(last=False)


def _firestore_cache_enabled() -> bool:
    if os.getenv("TUTOR_CACHE_FIRESTORE", "").strip().lower() in ("0", "false", "no"):
        return False
    with _fs_breaker_lock:
        return time.monotonic() >= _fs_breaker_until


def _trip_firestore_breaker() -> None:
    global _fs_breaker_until
    with _fs_breaker_lock:
        _fs_breaker_until = time.monotonic() + _FS_BREAKER_S


def cache_get(key: str, req: Any = None, *, firestore: bool = True) -> dict[str, Any] | None:
    hit = _mem_get(key)
    if hit is None and firestore and not _negative_get(key) \
            and _firestore_cache_enabled():
        hit = _firestore_cache_get(key)
        if hit is None:
            _negative_put(key)
    if hit is None:
        return None
    # A gemini-rag entry was generated without personalisation; do not
    # serve it where history/student context would have shaped the answer.
    # Grounded local entries are context-independent by construction.
    if req is not None and hit.get("provider") != LOCAL_PROVIDER and (
            getattr(req, "history", None) or _has_student_context(req)):
        return None
    return hit


def _firestore_cache_get(key: str) -> dict[str, Any] | None:
    db = firestore_db()
    if db is None:
        return None
    started = time.monotonic()
    try:
        snap = db.collection("tutorCache").document(key).get(timeout=2)  # never hang a student on Firestore
        if time.monotonic() - started > _FS_SLOW_S:
            _trip_firestore_breaker()  # slow Firestore must not queue students
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        created = data.get("createdAt")
        ttl = int(os.getenv("TUTOR_CACHE_TTL_DAYS", "14")) * 86400
        ts = created.timestamp() if hasattr(created, "timestamp") else float(created or 0)
        if ts and time.time() - ts > ttl:
            return None
        result = {"answer": data.get("answer", ""), "provider": data.get("provider", "gemini-rag"),
                  "sources": data.get("sources", []), "followups": data.get("followups", [])}
        if result["answer"] and result["provider"] in _CACHEABLE_PROVIDERS \
                and result["sources"]:
            _mem_put(key, result)

            def _hit():
                from google.cloud.firestore_v1 import Increment

                snap.reference.set({"hits": Increment(1)}, merge=True)

            _bg(_hit)
            return copy.deepcopy(result)
    except Exception:
        _trip_firestore_breaker()
    return None


def cache_put(key: str, result: dict[str, Any], req: Any = None) -> bool:
    """Cache a grounded, cited answer. Returns True when stored.

    Local grounded answers are the common case and are shareable across
    students (deterministic, context-independent for cacheable keys).
    Gemini-RAG answers are cached only from context-free requests, as
    before. Ungrounded/fallback/small-talk answers never stick.
    """
    provider = result.get("provider")
    if not result.get("answer") or provider not in _CACHEABLE_PROVIDERS \
            or not result.get("sources"):
        _negative_put(key)
        return False
    if result.get("grounded") is False:
        _negative_put(key)
        return False
    if provider != LOCAL_PROVIDER and req is not None and (
            getattr(req, "history", None) or _has_student_context(req)):
        return False
    value = {"answer": result["answer"], "provider": provider,
             "sources": result.get("sources", []),
             "followups": result.get("followups", [])}
    _mem_put(key, value)

    def _write():
        db = firestore_db()
        if db is not None:
            db.collection("tutorCache").document(key).set({
                **value, "cacheVersion": CACHE_VERSION, "hits": 0,
                "createdAt": datetime.now(timezone.utc),
            }, merge=True)

    _bg(_write)
    return True


# --- Singleflight + bounded compute gate -----------------------------------
# Identical cacheable questions share one computation; followers wait for
# the leader and then read the memory cache. Heavy computations are capped
# (default 2) so CPU-bound searches cannot starve greetings/cache hits on
# the single free instance; excess requests wait bounded time, then 503.

_flights: dict[str, threading.Event] = {}
_flights_lock = threading.Lock()
_compute_gate = threading.BoundedSemaphore(
    max(1, int(os.getenv("TUTOR_MAX_CONCURRENT", "2"))))


def flight_acquire(key: str) -> tuple[bool, threading.Event]:
    """(True, event) for the leader, (False, event) for a follower."""
    with _flights_lock:
        event = _flights.get(key)
        if event is not None:
            return False, event
        event = threading.Event()
        _flights[key] = event
        return True, event


def flight_release(key: str, event: threading.Event) -> None:
    with _flights_lock:
        if _flights.get(key) is event:
            _flights.pop(key, None)
    event.set()


@contextmanager
def compute_slot(timeout_s: float | None = None) -> Iterator[bool]:
    """Yield True with a compute slot held, False if the queue timed out."""
    if timeout_s is None:
        timeout_s = float(os.getenv("TUTOR_QUEUE_TIMEOUT_S", "20"))
    acquired = _compute_gate.acquire(timeout=max(0.0, timeout_s))
    try:
        yield acquired
    finally:
        if acquired:
            _compute_gate.release()


def cache_stats() -> dict[str, Any]:
    with _cache_lock:
        entries, negative = len(_mem_cache), len(_mem_negative)
    with _flights_lock:
        flights = len(_flights)
    return {"memory_entries": entries, "negative_entries": negative,
            "inflight": flights, "firestore_reads_enabled": _firestore_cache_enabled()}


def followups_for(req: Any, sources: list[dict[str, Any]] | None = None) -> list[str]:
    topic = (sources[0].get("lessonTitle") if sources else None) or req.lesson_title or "this topic"
    if req.mode == "quiz":
        return [f"Explain the answers for {topic}", f"Give me 3 harder questions on {topic}"]
    if req.mode == "debug":
        return ["Why did this error happen?", f"Show a practice exercise on {topic}"]
    return [
        f"Give a real-world example of {topic}",
        f"Quiz me on {topic}",
        f"What should I learn next after {topic}?",
    ]
