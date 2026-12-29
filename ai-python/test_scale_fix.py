"""Scale fix tests (2026-12-29 live audit: first ML question 10.18s,
repeats + greeting timed out at 60s on Render Free).

Covers: grounded local answers cacheable, ungrounded never cached,
cache key safety (history/context vs lesson content vs follow-ups),
singleflight, bounded compute gate, Firestore breaker/negative cache,
search determinism + quality, and a common-term perf guard.
"""
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tutor_guard as tg  # noqa: E402
from kaizenq_llm.rag import HybridIndex, compose_answer  # noqa: E402
from local_rag import human_reply  # noqa: E402


def _req(**kw):
    base = dict(question="What is machine learning?", course_slug="ml",
                lesson_title="Intro", lesson_content="", student_code="",
                mode="tutor", language_style="english", trainer=False,
                use_rag=True, history=[], student_context=None)
    base.update(kw)
    return SimpleNamespace(**base)


def _grounded(provider="kaizenq-llm-rag-v4"):
    return {"success": True, "answer": "Machine learning is ... [1]",
            "provider": provider, "mode": "tutor", "grounded": True,
            "sources": [{"index": 1, "courseSlug": "ml", "courseTitle": "ML",
                         "moduleTitle": "M", "lessonTitle": "Intro",
                         "lessonId": "l1"}],
            "followups": ["Quiz me"]}


def setup_function():
    with tg._cache_lock:
        tg._mem_cache.clear()
        tg._mem_negative.clear()
    with tg._fs_breaker_lock:
        tg._fs_breaker_until = 0.0


# --- cache_put: the root-cause fix ----------------------------------------

def test_grounded_local_answer_is_cached_and_served():
    req = _req(history=[SimpleNamespace(role="user", text="hi")],
               student_context=SimpleNamespace(
                   xp=10, level=2, streak_days=3, weak_topics=["loops"],
                   recent_quiz_summary="", current_lesson="Intro",
                   progress_summary=""))
    key = tg.cache_key(req)
    assert key  # history/context must not block a shareable local answer
    assert tg.cache_put(key, _grounded(), req) is True
    hit = tg.cache_get(key, req, firestore=False)
    assert hit and hit["provider"] == "kaizenq-llm-rag-v4"
    assert hit["sources"][0]["lessonTitle"] == "Intro"
    # Returned copy: mutating it must not poison the cache.
    hit["answer"] = "poisoned"
    assert tg.cache_get(key, req, firestore=False)["answer"] != "poisoned"


def test_ungrounded_and_fallback_answers_never_cached():
    key = tg.cache_key(_req())
    for bad in (_grounded() | {"grounded": False},
                _grounded() | {"sources": []},
                _grounded(provider="gemini"),
                _grounded(provider="kaizenq-rag-local"),
                _grounded() | {"answer": ""}):
        assert tg.cache_put(key, bad, _req()) is False
        assert tg.cache_get(key, _req(), firestore=False) is None


def test_gemini_rag_cached_only_from_context_free_request():
    plain = _req()
    key = tg.cache_key(plain)
    assert tg.cache_put(key, _grounded(provider="gemini-rag"), plain) is True
    # ...but never served to a personalised request.
    personal = _req(history=[SimpleNamespace(role="user", text="earlier")])
    assert tg.cache_get(key, personal, firestore=False) is None
    assert tg.cache_get(key, plain, firestore=False) is not None
    # And a personalised gemini-rag result is not stored at all.
    setup_function()
    assert tg.cache_put(key, _grounded(provider="gemini-rag"), personal) is False


# --- cache_key safety -------------------------------------------------------

def test_cache_key_normalisation_and_sensitivity():
    a = tg.cache_key(_req(question="What is machine learning?"))
    b = tg.cache_key(_req(question="  what   is machine learning "))
    assert a == b  # repeats with different casing/spacing hit
    # Lesson content affects composition -> different key.
    c = tg.cache_key(_req(lesson_content="x" * 500))
    d = tg.cache_key(_req(lesson_content="y" * 500))
    assert c != a and c != d
    assert tg.cache_key(_req(lesson_content="x" * 500)) == c
    # Mode/language/course stay part of the key.
    assert tg.cache_key(_req(mode="quiz")) != a
    assert tg.cache_key(_req(language_style="simple_telugu_mix")) != a
    assert tg.cache_key(_req(course_slug="other")) != a


def test_cache_key_excludes_dependent_requests():
    assert tg.cache_key(_req(question="explain more")) is None
    assert tg.cache_key(_req(question="give an example")) is None
    assert tg.cache_key(_req(student_code="print(1)")) is None
    assert tg.cache_key(_req(question="Return ONLY valid JSON please")) is None
    assert tg.cache_key(_req(question="hi")) is None


# --- singleflight + bounded compute ----------------------------------------

def test_singleflight_one_leader_many_followers():
    leader, event = tg.flight_acquire("k1")
    assert leader
    followers = [tg.flight_acquire("k1") for _ in range(5)]
    assert all(not is_leader and ev is event for is_leader, ev in followers)
    tg.flight_release("k1", event)
    assert event.is_set()
    leader2, event2 = tg.flight_acquire("k1")
    assert leader2
    tg.flight_release("k1", event2)


def test_compute_gate_bounds_concurrency_and_times_out():
    # Default gate is 2; hold both slots, third must time out fast.
    with tg.compute_slot(timeout_s=1) as first:
        with tg.compute_slot(timeout_s=1) as second:
            assert first and second
            started = time.monotonic()
            with tg.compute_slot(timeout_s=0.2) as third:
                assert third is False
            assert time.monotonic() - started < 2
    with tg.compute_slot(timeout_s=1) as again:
        assert again  # slots are released


def test_concurrent_identical_questions_compute_once():
    key = tg.cache_key(_req())
    computes = []
    results = []

    def worker():
        hit = tg.cache_get(key, _req(), firestore=False)
        if hit:
            results.append(hit["answer"])
            return
        leader, event = tg.flight_acquire(key)
        if leader:
            try:
                computes.append(1)
                time.sleep(0.05)
                tg.cache_put(key, _grounded(), _req())
                results.append(_grounded()["answer"])
            finally:
                tg.flight_release(key, event)
        else:
            event.wait(timeout=5)
            hit = tg.cache_get(key, _req(), firestore=False)
            results.append(hit["answer"] if hit else None)

    threads = [threading.Thread(target=worker) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    assert len(computes) == 1
    assert len(results) == 20 and all(r for r in results)


# --- Firestore breaker / negative cache -------------------------------------

class _FakeSnap:
    exists = False


class _FakeDoc:
    def get(self):
        time.sleep(0.01)
        return _FakeSnap()


class _FakeCollection:
    def document(self, _key):
        return _FakeDoc()


class _FakeDb:
    def collection(self, _name):
        return _FakeCollection()


def test_negative_cache_stops_repeat_firestore_reads(monkeypatch):
    calls = []
    monkeypatch.setattr(tg, "firestore_db", lambda: _FakeDb())
    real_get = tg._firestore_cache_get

    def counting(key):
        calls.append(key)
        return real_get(key)

    monkeypatch.setattr(tg, "_firestore_cache_get", counting)
    key = tg.cache_key(_req())
    assert tg.cache_get(key, _req()) is None
    assert tg.cache_get(key, _req()) is None
    assert len(calls) == 1  # second read served by negative cache


def test_slow_firestore_trips_breaker(monkeypatch):
    monkeypatch.setattr(tg, "_FS_SLOW_S", 0.001)
    monkeypatch.setattr(tg, "firestore_db", lambda: _FakeDb())
    key = tg.cache_key(_req())
    assert tg.cache_get(key, _req()) is None
    assert tg._firestore_cache_enabled() is False


# --- greeting fast path ------------------------------------------------------

def test_greeting_fast_path():
    r = human_reply("hello how are you", "english")
    assert r and r["sources"] == [] and r["grounded"] is False
    assert human_reply("What is machine learning?", "english") is None


# --- search determinism, quality, perf ---------------------------------------

def _chunk(text, lesson="Lesson", course="Course", slug="course"):
    return {"text": text, "courseSlug": slug, "courseTitle": course,
            "moduleTitle": "Module", "lessonTitle": lesson, "lessonId": "l1"}


def _corpus(n=1500):
    chunks = []
    for i in range(n):
        chunks.append(_chunk(
            f"Data learning model training example number {i}. "
            "Students learn data concepts with examples and practice. "
            f"Topic {i % 50} explains data learning in simple words.",
            lesson=f"Data Lesson {i % 50}", slug=f"course-{i % 20}"))
    chunks.append(_chunk(
        "Machine learning is a method where computers learn patterns "
        "from training data and improve predictions with experience. "
        "Machine learning models use data examples to learn.",
        lesson="Introduction to Machine Learning",
        course="Machine Learning", slug="machine-learning"))
    return chunks


def test_search_deterministic_and_quality_kept():
    idx = HybridIndex([dict(c) for c in _corpus(300)])
    first = [(round(s, 9), c["lessonTitle"], c["courseSlug"])
             for s, c in idx.search("what is machine learning")]
    for _ in range(5):
        again = [(round(s, 9), c["lessonTitle"], c["courseSlug"])
                 for s, c in idx.search("what is machine learning")]
        assert again == first
    assert first and first[0][1] == "Introduction to Machine Learning"
    ans = compose_answer("what is machine learning",
                         idx.search("what is machine learning"))
    assert ans and ans["grounded"] and ans["sources"]
    assert "Machine learning is" in ans["answer"]
    # Off-topic stays no-match (relevance guard unchanged).
    assert idx.search("who won the cricket match yesterday") == []


def test_search_common_terms_perf_guard():
    # Common terms ("data", "learning") match most of the corpus: the
    # old coverage/MMR rebuilds made this the expensive path. Generous
    # bound for shared CI; locally this is milliseconds.
    idx = HybridIndex([dict(c) for c in _corpus(1500)])
    started = time.monotonic()
    for _ in range(10):
        hits = idx.search("what is machine learning")
        assert hits
    elapsed = time.monotonic() - started
    assert elapsed < 5.0, f"10 common-term searches took {elapsed:.2f}s"
