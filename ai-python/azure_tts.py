"""Azure Neural TTS proxy for Ananya (KaizenQ AI Interviewer).

The Azure key lives ONLY in the Render environment
(AZURE_SPEECH_KEY / AZURE_SPEECH_REGION). It is never sent to the
frontend, never committed, and never logged. When the key is absent
or Azure quota/errors hit, the frontend falls back to the free
browser female voice, so the interview never breaks.

Free tier: Azure Speech F0 = 500,000 neural characters/month.
Common lines (greeting, repeat prompts) are cached in memory so
repeated interviews do not burn quota or add server pressure.
"""

from __future__ import annotations

import hashlib
import os
import threading
from collections import OrderedDict
from xml.sax.saxutils import escape

import httpx

DEFAULT_VOICE = "en-IN-NeerjaNeural"  # Indian English female, smooth/professional
DEFAULT_REGION = "centralindia"
OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3"
MAX_TEXT_CHARS = 600
_CACHE_MAX_ENTRIES = 128
_CACHE_MAX_BYTES = 16 * 1024 * 1024  # ~16 MB ceiling on the free instance

_cache: "OrderedDict[str, bytes]" = OrderedDict()
_cache_bytes = 0
_cache_lock = threading.Lock()


def azure_configured() -> bool:
    return bool(os.getenv("AZURE_SPEECH_KEY", "").strip())


def azure_voice() -> str:
    return os.getenv("AZURE_SPEECH_VOICE", "").strip() or DEFAULT_VOICE


def azure_region() -> str:
    return (os.getenv("AZURE_SPEECH_REGION", "").strip() or DEFAULT_REGION).lower()


def build_ssml(text: str, voice: str | None = None) -> str:
    """Smooth, sweet, professional delivery: slightly slow, gentle pitch."""
    v = voice or azure_voice()
    lang = "-".join(v.split("-")[:2]) if "-" in v else "en-IN"
    return (
        f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" '
        f'xml:lang="{lang}">'
        f'<voice name="{escape(v)}">'
        f'<prosody rate="-8%" pitch="+4%">{escape(text.strip())}</prosody>'
        f"</voice></speak>"
    )


def _cache_key(text: str, voice: str) -> str:
    return hashlib.sha256(f"{voice}\n{text.strip()}".encode("utf-8")).hexdigest()


def cache_get(text: str, voice: str) -> bytes | None:
    with _cache_lock:
        audio = _cache.get(_cache_key(text, voice))
        if audio is not None:
            _cache.move_to_end(_cache_key(text, voice))
        return audio


def cache_put(text: str, voice: str, audio: bytes) -> None:
    global _cache_bytes
    if not audio or len(audio) > _CACHE_MAX_BYTES:
        return
    with _cache_lock:
        key = _cache_key(text, voice)
        old = _cache.pop(key, None)
        if old:
            _cache_bytes -= len(old)
        _cache[key] = audio
        _cache_bytes += len(audio)
        while len(_cache) > _CACHE_MAX_ENTRIES or _cache_bytes > _CACHE_MAX_BYTES:
            _, evicted = _cache.popitem(last=False)
            _cache_bytes -= len(evicted)


class AzureTtsError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


async def synthesize(text: str, transport: httpx.AsyncBaseTransport | None = None) -> bytes:
    """Return MP3 bytes. Raises AzureTtsError(503) when not configured,
    AzureTtsError(502) on Azure quota/network errors (frontend falls back)."""
    clean = " ".join((text or "").split())[:MAX_TEXT_CHARS]
    if not clean:
        raise AzureTtsError(422, "text is required")
    voice = azure_voice()
    cached = cache_get(clean, voice)
    if cached is not None:
        return cached
    key = os.getenv("AZURE_SPEECH_KEY", "").strip()
    if not key:
        raise AzureTtsError(503, "azure_not_configured")
    url = f"https://{azure_region()}.tts.speech.microsoft.com/cognitiveservices/v1"
    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
        "User-Agent": "KaizenQ-AI-Interviewer",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0, transport=transport) as client:
            resp = await client.post(url, content=build_ssml(clean, voice).encode("utf-8"), headers=headers)
    except httpx.HTTPError:
        raise AzureTtsError(502, "azure_unreachable") from None
    if resp.status_code != 200 or not resp.content:
        # 401/403 = bad key/region, 429 = quota/rate. Never echo Azure body
        # or the key back to the client.
        raise AzureTtsError(502, f"azure_error_{resp.status_code}")
    cache_put(clean, voice, resp.content)
    return resp.content
