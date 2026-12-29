"""RAG v4 tests: human small-talk, live-data honesty, follow-up context,
stemming, multi-part answers, near-duplicate removal (2026-12-29)."""
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kaizenq_llm.rag import HybridIndex, compose_answer, tokens  # noqa: E402
from local_rag import _human_reply, _with_history  # noqa: E402


def _chunk(text, lesson="Lesson", course="Course", slug="course"):
    return {"text": text, "courseSlug": slug, "courseTitle": course,
            "moduleTitle": "Module", "lessonTitle": lesson, "lessonId": "l1"}


def test_greeting_is_human_not_react_lesson():
    r = _human_reply("hello how are you", "english")
    assert r and "doing well" in r["answer"] and r["sources"] == []
    r2 = _human_reply("bagunnava", "english")
    assert r2 and "bagunnanu" in r2["answer"]


def test_live_data_honest_refusal():
    r = _human_reply("cricket score today", "english")
    assert r and "do not have live data" in r["answer"]
    assert _human_reply("What is a cricket score in statistics?", "english") is None


def test_followup_inherits_topic():
    req = SimpleNamespace(history=[
        SimpleNamespace(role="user", text="What is overfitting?"),
        SimpleNamespace(role="assistant", text="...")])
    assert _with_history("explain more", req).startswith("What is overfitting?")
    assert _with_history("What is RAG?", req) == "What is RAG?"


def test_stemming_meets_variants():
    assert tokens("learning models") == tokens("learn model")
    assert "css" in tokens("What is CSS?") or "cascading" in tokens("What is CSS?")


def test_multipart_answers_both_parts():
    chunk = _chunk(
        "Overfitting — Definition: Overfitting is when a model memorises "
        "training examples and performs poorly on new unseen data. "
        "Use regularisation and dropout to reduce overfitting in neural "
        "networks during training. Cross validation helps detect "
        "overfitting before deployment to real users in production.")
    idx = HybridIndex([chunk])
    hits = idx.search("What is overfitting and how to reduce it?")
    ans = compose_answer("What is overfitting and how to reduce it?", hits)
    assert "memorises" in ans["answer"]
    assert "regularisation" in ans["answer"].lower()


def test_near_duplicate_definitions_deduped():
    chunk = _chunk(
        "Overfitting is when a model memorises training examples including "
        "noise and performs poorly on new unseen data in real usage. "
        "Overfitting is when a model memorises training examples and noise "
        "and performs poorly on new unseen data in real usage today. "
        "Regularisation keeps models simpler and reduces overfitting "
        "through penalties like Ridge and Lasso in practice.")
    ans = compose_answer("What is overfitting?", [(2.0, chunk)])
    assert ans["answer"].lower().count("memorises training") == 1
