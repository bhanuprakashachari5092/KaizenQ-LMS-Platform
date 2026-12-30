"""KaizenQ LMS - Python AI/ML Microservice (FastAPI).

Provides AI tutoring, personalized course recommendations from JSON course catalogs,
and practice/quiz explanation support.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import json
import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Deque, Dict, Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, Field, field_validator

from azure_tts import AzureTtsError, azure_configured, azure_voice, synthesize as azure_synthesize
from coupons import CouponRateLimiter, validate_coupon
from local_rag import human_reply, local_rag_answer, local_rag_stats
from rag_tutor import firestore_db, generate_with_fallback, gemini_client, prewarm, rag_answer, rag_configured, student_context_text, trainer_system_prompt
from tutor_guard import (cache_get, cache_key, cache_put, cache_stats,
                         check_and_count_quota, client_ip, compute_slot,
                         flight_acquire, flight_release, followups_for,
                         record_usage, require_auth, verify_token)
from course_generator import (
    LessonAction,
    clean_markdown_text,
    daily_course_ai_limiter,
    generateLesson,
    generate_outline,
    validate_course_titles,
    verify_admin_user,
)

load_dotenv()

COURSES_DIR = Path(os.getenv("COURSES_DIR", "../data/courses")).resolve()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "").strip()
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "https://kaizenq.in,https://www.kaizenq.in,https://kaizenq-lms.vercel.app,http://localhost:5173",
    ).split(",")
    if o.strip()
]

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
_log = logging.getLogger("kaizenq.api")

app = FastAPI(title="KaizenQ AI/ML Service", version="1.0.0")
app.add_middleware(GZipMiddleware, minimum_size=512)


@app.middleware("http")
async def timing_middleware(request: Request, call_next):
    start = time.monotonic()
    response = await call_next(request)
    elapsed_ms = (time.monotonic() - start) * 1000
    response.headers["X-Response-Time-Ms"] = f"{elapsed_ms:.0f}"
    if request.url.path != "/health":
        _log.info("%s %s %.0fms", request.method, request.url.path, elapsed_ms)
    return response


@app.on_event("startup")
async def _startup_prewarm() -> None:
    # Sync endpoints run in anyio's threadpool (default 40). Cached/greeting
    # replies are I/O-light, so 100 threads let ~1000 queued connections drain
    # fast; CPU-heavy search stays bounded by the compute gate (default 2).
    try:
        import anyio
        anyio.to_thread.current_default_thread_limiter().total_tokens = 100
    except Exception:
        pass
    prewarm()  # Firestore + Gemini client ready before first student
    # Build the local RAG index in the background too: otherwise the first
    # student question (not /health) pays the full index build.
    import threading

    threading.Thread(target=local_rag_stats, daemon=True,
                     name="rag-index-prewarm").start()

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


class TutorHistoryTurn(BaseModel):
    role: Literal["user", "assistant"] = "user"
    text: str = Field(..., min_length=1, max_length=2000)


class StudentContext(BaseModel):
    streak_days: int | None = None
    weak_topics: list[str] = Field(default_factory=list, max_length=8)
    recent_quiz_summary: str = Field(default="", max_length=500)
    current_lesson: str = Field(default="", max_length=300)
    progress_summary: str = Field(default="", max_length=500)


class TutorRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)
    course_slug: str | None = None
    lesson_title: str | None = None
    lesson_content: str = Field(default="", max_length=8000)
    student_code: str = Field(default="", max_length=6000)
    mode: Literal["tutor", "explain_simple", "debug", "quiz", "interview"] = "tutor"
    language_style: str = "english"

    @field_validator("language_style", mode="before")
    @classmethod
    def _normalize_language(cls, v: object) -> str:
        # Frontend sends 'en'/'te' in places; backend historically required
        # 'english'/'simple_telugu_mix', so those calls 422'd and the
        # assistant looked broken. Accept both spellings.
        return {"en": "english", "te": "simple_telugu_mix"}.get(str(v or "english"), str(v or "english"))
    history: list[TutorHistoryTurn] = Field(default_factory=list)
    use_rag: bool = True
    trainer: bool = False
    student_context: StudentContext | None = None


class RecommendRequest(BaseModel):
    interests: list[str] = Field(default_factory=list)
    level: str = "all_levels"
    limit: int = 4


_course_index_cache: tuple[float, list[dict[str, Any]]] = (0.0, [])


def load_course_index() -> list[dict[str, Any]]:
    global _course_index_cache
    index_path = COURSES_DIR / "index.json"
    try:
        mtime = index_path.stat().st_mtime
    except OSError:
        return []
    if _course_index_cache[0] == mtime:
        return _course_index_cache[1]
    data = json.loads(index_path.read_text(encoding="utf-8"))
    _course_index_cache = (mtime, data)
    return data


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "kaizenq-ai-python",
        "courses_loaded": len(load_course_index()),
        "gemini_configured": bool(GEMINI_API_KEY),
        "rag_configured": rag_configured(),
        "tutor_auth_required": require_auth(),
        "local_rag": local_rag_stats(),
        "tutor_cache": cache_stats(),
        "razorpay_configured": bool(RAZORPAY_KEY_SECRET),
        "azure_tts_configured": azure_configured(),
    }



class TtsRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)


@app.get("/ai/tts/status")
def tts_status() -> dict[str, Any]:
    # No key material here: only whether Ananya premium voice is on.
    return {"configured": azure_configured(), "voice": azure_voice()}


@app.post("/ai/tts")
async def tts(req: TtsRequest) -> Response:
    """Azure Neural TTS proxy (key stays in Render env).

    503 when AZURE_SPEECH_KEY is not set, 502 on Azure quota/errors;
    the frontend falls back to the free browser female voice either way.
    """
    try:
        audio = await azure_synthesize(req.text)
    except AzureTtsError as e:
        raise HTTPException(status_code=e.status, detail=e.message) from None
    return Response(content=audio, media_type="audio/mpeg",
                    headers={"Cache-Control": "private, max-age=86400"})

@app.post("/ai/recommend")
def recommend_courses(req: RecommendRequest) -> dict[str, Any]:
    courses = load_course_index()
    tokens = {t.lower().strip() for t in req.interests if t.strip()}

    def score_course(course: dict[str, Any]) -> tuple[int, float]:
        haystack = " ".join(
            [
                str(course.get("title", "")),
                str(course.get("category", "")),
                " ".join(course.get("skills", []) or []),
                " ".join(course.get("tags", []) or []),
            ]
        ).lower()
        hits = sum(1 for tok in tokens if tok in haystack)
        level_match = 1 if req.level in ("all_levels", course.get("level")) else 0
        return (hits * 3 + level_match, float(course.get("rating", 5.0)))

    ranked = sorted(courses, key=score_course, reverse=True)[: max(1, req.limit)]
    return {"success": True, "recommendations": ranked}


TUTOR_RATE_LIMIT_PER_MIN = int(os.getenv("AI_TUTOR_RATE_LIMIT_PER_MIN", "30"))
_tutor_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def check_tutor_rate_limit(request: Request) -> None:
    forwarded = request.headers.get("x-forwarded-for", "")
    client_ip = (forwarded.split(",")[0].strip() if forwarded else None) or (
        request.client.host if request.client else "anonymous"
    )
    now = time.monotonic()
    if len(_tutor_buckets) > 10000:  # bound memory under many distinct IPs
        for ip in [k for k, b in _tutor_buckets.items()
                   if not b or b[-1] < now - 60.0]:
            _tutor_buckets.pop(ip, None)
    bucket = _tutor_buckets[client_ip]
    cutoff = now - 60.0
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= TUTOR_RATE_LIMIT_PER_MIN:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="AI Tutor rate limit exceeded. Please wait a minute and try again.",
        )
    bucket.append(now)


@app.post("/ai/tutor")
def ai_tutor(req: TutorRequest, request: Request) -> dict[str, Any]:
    check_tutor_rate_limit(request)
    # Phase 6: optional Firebase auth (enforce only if TUTOR_REQUIRE_AUTH=true,
    # so signed-out students keep working until the owner flips it on).
    # Greeting first (unless auth is enforced): verify_token can wait on
    # Firebase cert fetch, and a hello must never hang behind it.
    if not require_auth():
        human = human_reply(req.question, req.language_style)
        if human:
            human["mode"] = req.mode
            human.setdefault("followups", followups_for(req, []))
            human["cached"] = False
            return human
    user = verify_token(request)
    if require_auth() and not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="Please sign in to use the AI Tutor.")
    # Small-talk / live-data honesty fast path: instant, deterministic, no
    # quota, no cache, no compute slot -- a greeting must never queue
    # behind searches (2026-12-29: greeting timed out at 60s).
    human = human_reply(req.question, req.language_style)
    if human:
        human["mode"] = req.mode
        human.setdefault("followups", followups_for(req, []))
        human["cached"] = False
        return human
    identity = f"uid:{user['uid']}" if user and user.get("uid") else f"ip:{client_ip(request)}"
    allowed, quota_remaining = check_and_count_quota(identity, bool(user))
    if not allowed:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="Daily AI Tutor limit reached. Please try again tomorrow.")
    ckey = cache_key(req)
    if ckey:
        hit = cache_get(ckey, req)
        if hit:
            return _cached_response(req, hit, identity, quota_remaining)
        # Singleflight: identical questions share one computation. The
        # leader computes (and populates the memory cache); followers
        # wait, then read memory only -- no Firestore stampede.
        for _attempt in range(2):
            leader, event = flight_acquire(ckey)
            if leader:
                try:
                    # Re-check: another leader may have just finished.
                    hit = cache_get(ckey, req, firestore=False)
                    if hit:
                        return _cached_response(req, hit, identity, quota_remaining)
                    return _compute_and_cache(req, ckey, identity, quota_remaining)
                finally:
                    flight_release(ckey, event)
            event.wait(timeout=float(os.getenv("TUTOR_QUEUE_TIMEOUT_S", "20")) + 25)
            hit = cache_get(ckey, req, firestore=False)
            if hit:
                return _cached_response(req, hit, identity, quota_remaining)
            # Leader produced nothing cacheable (or timed out): loop to
            # try becoming the leader; bounded to 2 attempts.
    return _compute_and_cache(req, ckey, identity, quota_remaining)


def _cached_response(req: TutorRequest, hit: dict[str, Any], identity: str,
                     quota_remaining: int) -> dict[str, Any]:
    record_usage(identity, cached=True, provider=hit.get("provider", ""))
    return {"success": True, "answer": hit["answer"],
            "provider": hit.get("provider", "gemini-rag"),
            "mode": req.mode, "sources": hit.get("sources", []),
            "followups": hit.get("followups") or followups_for(req, hit.get("sources")),
            "cached": True, "quota_remaining": quota_remaining}


def _compute_and_cache(req: TutorRequest, ckey: str | None, identity: str,
                       quota_remaining: int) -> dict[str, Any]:
    # Bounded compute gate: at most TUTOR_MAX_CONCURRENT (default 2)
    # CPU-heavy searches at once on the single free instance; the rest
    # wait a bounded time, then get an honest 503 the frontend retries
    # once, instead of every request timing out together at 60s.
    with compute_slot() as acquired:
        if not acquired:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AI Tutor is busy with many students right now. Please try again in a few seconds.")
        result = _tutor_answer(req)
    result.setdefault("followups", followups_for(req, result.get("sources")))
    result["cached"] = False
    result["quota_remaining"] = quota_remaining
    if ckey:
        cache_put(ckey, result, req)
    record_usage(identity, cached=False, provider=str(result.get("provider", "")))
    return result


def _tutor_answer(req: TutorRequest) -> dict[str, Any]:
    mode_instructions = {
        "tutor": "Give a clear, structured, practical explanation with short code examples when helpful.",
        "explain_simple": "Explain like I'm a beginner using a crystal-clear real-world analogy and simple language.",
        "debug": "Identify the exact root cause of the bug or error, show the corrected code, and explain why it fixes it.",
        "quiz": "Generate 3 short, practical check-your-understanding questions on this topic with concise answers at the bottom.",
        "interview": "Provide 2-3 high-frequency technical interview questions and crisp model answers on this topic.",
    }
    lang_instruction = (
        "Explain in friendly, easy-to-follow English mixed with simple Telugu/Tenglish intuition where helpful."
        if req.language_style == "simple_telugu_mix"
        else "Explain in clear, concise technical English."
    )
    lesson_excerpt = (req.lesson_content or "").strip()[:5000]
    history_lines = "\n".join(
        f"{'Student' if h.role == 'user' else 'Tutor'}: {h.text.strip()}"
        for h in req.history[-8:]
    )

    # With a model key, the model answers first: it can follow the conversation,
    # the student's code and the lesson. If it fails or is overloaded (the
    # 2026-12-28 'busy' bug), the except branch below still answers from our own
    # course data. Without a key, that course data answers directly.
    if req.use_rag and not GEMINI_API_KEY:
        local = local_rag_answer(req)
        if local:
            return local

    rag_no_context = False
    if req.use_rag:
        rag = rag_answer(req, mode_instructions[req.mode], lang_instruction)
        if rag:
            return rag
        rag_no_context = True  # no relevant KaizenQ chunks (index may be partial)

    if GEMINI_API_KEY:
        try:
            client = gemini_client()
            prompt_parts = [
                trainer_system_prompt(req),
                student_context_text(req),
                f"Mode ({req.mode}): {mode_instructions[req.mode]}",
                f"Language style: {lang_instruction}",
                f"Course: {req.course_slug or 'General'} | Lesson: {req.lesson_title or 'General'}",
            ]
            if rag_no_context and not lesson_excerpt:
                prompt_parts.append("No relevant KaizenQ course context was retrieved for this question (the course index may still be uploading). Teach general basics only, clearly labelled as general, do NOT cite sources or invent KaizenQ lesson content, and stay strictly on the student's question topic.")
            if lesson_excerpt:
                prompt_parts.append(f"Lesson Content Reference:\n{lesson_excerpt}")
            if req.student_code.strip():
                prompt_parts.append(f"Student Code / Error:\n```\n{req.student_code.strip()[:4000]}\n```")
            if history_lines:
                prompt_parts.append(f"Recent Conversation:\n{history_lines}")
            prompt_parts.append(f"Current Student Question: {req.question.strip()}")

            from google.genai import types

            response = generate_with_fallback(
                "\n\n".join(prompt_parts),
                config=types.GenerateContentConfig(
                    temperature=0.4,
                    max_output_tokens=int(os.getenv("GEMINI_MAX_OUTPUT_TOKENS", "1200")),
                ),
            )
            return {
                "success": True,
                "answer": (response.text or "").strip(),
                "provider": "gemini",
                "mode": req.mode,
            }
        except Exception as exc:
            _log.warning("ai tutor generation failed: %s", str(exc)[:300])
            local = local_rag_answer(req)
            if local:
                return local
            return {
                "success": True,
                "answer": ("Ee question mana KaizenQ course data lo dorakaledu. "
                           "Lesson name tho malli adugu, leda current lesson open "
                           "chesi adugu — nenu mana material nunchi ne answer istanu."),
                "provider": "kaizenq-rag-local",
                "mode": req.mode,
                "sources": [],
            }

    local = local_rag_answer(req)
    if local:
        return local
    return {
        "success": True,
        "answer": (
            f"Ee topic ({req.lesson_title or req.course_slug or 'this topic'}) mana course data lo "
            "clear ga dorakaledu. Lesson open chesi adugu, leda question lo key words marchi adugu."
        ),
        "provider": "kaizenq-rag-local",
        "mode": req.mode,
        "sources": [],
    }


class CourseOutlineRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=200)
    level: str = Field(default="Beginner", max_length=40)
    language: str = Field(default="Python", max_length=40)
    lesson_count: int = Field(default=5, ge=1, le=20)
    notes: str = Field(default="", max_length=1000)


class CourseLessonRequest(BaseModel):
    topic: str = Field(..., min_length=2, max_length=200)
    level: str = Field(default="Beginner", max_length=40)
    language: str = Field(default="Python", max_length=40)
    module_title: str = Field(..., min_length=1, max_length=200)
    lesson_title: str = Field(..., min_length=1, max_length=200)
    lesson_summary: str = Field(default="", max_length=500)
    notes: str = Field(default="", max_length=1000)
    action: LessonAction = "generate"
    existing_markdown: str = Field(default="", max_length=20000)


class CleanAndValidateRequest(BaseModel):
    raw_text: str = Field(..., max_length=2 * 1024 * 1024)


@app.post("/ai/course-outline")
def ai_course_outline(
    req: CourseOutlineRequest,
    admin_uid: str = Depends(verify_admin_user),
) -> dict[str, Any]:
    remaining = daily_course_ai_limiter.check(admin_uid)
    outline = generate_outline(
        topic=req.topic,
        level=req.level,
        language=req.language,
        lesson_count=req.lesson_count,
        notes=req.notes,
    )
    return {"success": True, "outline": outline, "remainingToday": remaining}


@app.post("/ai/course-lesson")
def ai_course_lesson(
    req: CourseLessonRequest,
    admin_uid: str = Depends(verify_admin_user),
) -> dict[str, Any]:
    remaining = daily_course_ai_limiter.check(admin_uid)
    markdown = generateLesson(
        topic=req.topic,
        level=req.level,
        language=req.language,
        module_title=req.module_title,
        lesson_title=req.lesson_title,
        lesson_summary=req.lesson_summary,
        notes=req.notes,
        action=req.action,
        existing_markdown=req.existing_markdown,
    )
    return {"success": True, "markdown": markdown, "remainingToday": remaining}


@app.post("/ai/course-clean")
def ai_course_clean(
    req: CleanAndValidateRequest,
    _admin_uid: str = Depends(verify_admin_user),
) -> dict[str, Any]:
    cleaned = clean_markdown_text(req.raw_text)
    errors = validate_course_titles(cleaned)
    return {"success": True, "cleanedText": cleaned, "errors": errors}


class RazorpayVerifyRequest(BaseModel):
    razorpay_order_id: str = Field(..., min_length=4)
    razorpay_payment_id: str = Field(..., min_length=4)
    razorpay_signature: str = Field(..., min_length=8)


@app.post("/payments/verify-signature")
def verify_razorpay_signature(req: RazorpayVerifyRequest) -> dict[str, Any]:
    secret = os.getenv("RAZORPAY_KEY_SECRET", RAZORPAY_KEY_SECRET).strip()
    if not secret:
        return {
            "success": False,
            "configured": False,
            "verified": False,
            "error": "RAZORPAY_KEY_SECRET is not configured on server.",
        }

    payload = f"{req.razorpay_order_id.strip()}|{req.razorpay_payment_id.strip()}".encode("utf-8")
    expected_sig = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    is_valid = hmac.compare_digest(expected_sig, req.razorpay_signature.strip())
    return {
        "success": is_valid,
        "configured": True,
        "verified": is_valid,
        "orderId": req.razorpay_order_id,
        "paymentId": req.razorpay_payment_id,
    }


# --- Coupon validation -------------------------------------------------------
# Firestore rules keep `allow list: if isAdmin();` on /coupons, so students
# cannot validate a code from the browser. This endpoint (Admin SDK) is the
# production path checkout calls first; /api/coupons/validate on Vercel and
# the Java backend remain fallbacks in couponService.ts.
_coupon_limiter = CouponRateLimiter(
    int(os.getenv("COUPON_VALIDATE_RATE_LIMIT_PER_MIN", "30"))
)


@app.post("/coupons/validate")
@app.post("/api/v1/coupons/validate")
async def validate_coupon_endpoint(request: Request) -> dict[str, Any]:
    if not _coupon_limiter.allow(client_ip(request)):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many coupon attempts. Please wait a minute and try again.",
        )
    try:
        payload = await request.json()
    except Exception:
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    # No auth required to check a code, but a signed-in token lets us enforce
    # per-user limits. An invalid/expired token is ignored, not an error.
    user = verify_token(request)
    uid = user.get("uid") if user else None
    db = firestore_db()
    if db is None:
        # 503 (not a coupon verdict) so the frontend falls through to its
        # next validator instead of telling the student the code is invalid.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Coupon validation is not configured on this service.",
        )
    try:
        return validate_coupon(db, payload, uid=uid)
    except Exception:
        _log.exception("coupon validation failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Coupon validation is temporarily unavailable.",
        )
