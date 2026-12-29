"""Azure TTS proxy tests — mocked Azure, no key, no network."""
import asyncio
import os

import httpx
import pytest

import azure_tts


def test_ssml_indian_female_smooth_and_escaped():
    ssml = azure_tts.build_ssml("Hello <Ananya> & welcome")
    assert 'name="en-IN-NeerjaNeural"' in ssml
    assert 'xml:lang="en-IN"' in ssml
    assert 'rate="-8%"' in ssml and 'pitch="+4%"' in ssml
    assert "&lt;Ananya&gt; &amp; welcome" in ssml


def test_not_configured_503(monkeypatch):
    monkeypatch.delenv("AZURE_SPEECH_KEY", raising=False)
    azure_tts._cache.clear()
    with pytest.raises(azure_tts.AzureTtsError) as e:
        asyncio.run(azure_tts.synthesize("Hello unique unconfigured line"))
    assert e.value.status == 503


def test_synthesize_mock_and_cache(monkeypatch):
    monkeypatch.setenv("AZURE_SPEECH_KEY", "test-key-not-real")
    monkeypatch.setenv("AZURE_SPEECH_REGION", "centralindia")
    azure_tts._cache.clear()
    azure_tts._cache_bytes = 0
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        assert request.headers["Ocp-Apim-Subscription-Key"] == "test-key-not-real"
        assert "centralindia.tts.speech.microsoft.com" in str(request.url)
        assert b"en-IN-NeerjaNeural" in request.content
        return httpx.Response(200, content=b"FAKE-MP3")

    transport = httpx.MockTransport(handler)
    audio = asyncio.run(azure_tts.synthesize("Hello, I am Ananya.", transport=transport))
    assert audio == b"FAKE-MP3"
    # Second call served from cache: Azure hit only once (quota saved).
    audio2 = asyncio.run(azure_tts.synthesize("Hello, I am Ananya.", transport=transport))
    assert audio2 == b"FAKE-MP3"
    assert len(calls) == 1


def test_azure_quota_error_502_no_key_leak(monkeypatch):
    monkeypatch.setenv("AZURE_SPEECH_KEY", "secret-should-not-leak")
    azure_tts._cache.clear()
    transport = httpx.MockTransport(lambda r: httpx.Response(429, content=b"quota"))
    with pytest.raises(azure_tts.AzureTtsError) as e:
        asyncio.run(azure_tts.synthesize("Another unique line here", transport=transport))
    assert e.value.status == 502
    assert "secret" not in e.value.message
