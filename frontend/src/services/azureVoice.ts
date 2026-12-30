import { AI_TUTOR_API_BASE_URL } from '@/config/api';

// Ananya premium voice: Azure Neural TTS (Indian female) via our Render
// backend proxy. The Azure key lives only in Render env — never here.
// If Azure is not configured / quota over / offline, callers fall back
// to the free browser female voice so the interview never breaks.

let azureUnavailable = false; // session flag: stop retrying a 503 backend
let currentAudio: HTMLAudioElement | null = null;
let generation = 0;
const blobCache = new Map<string, string>(); // text -> object URL (greeting/questions repeat)

export function stopAzureSpeak(): void {
  generation += 1;
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.removeAttribute('src');
    currentAudio = null;
  }
}

/**
 * Try to speak with Azure. Resolves true if Azure audio played to the
 * end (or was stopped), false if caller should use browser voice.
 */
export async function tryAzureSpeak(text: string): Promise<boolean> {
  const clean = text.trim();
  if (!clean || azureUnavailable || typeof window === 'undefined') return false;
  const myGeneration = ++generation;
  try {
    let url = blobCache.get(clean);
    if (!url) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 2000); // fast browser-voice fallback, never a long silence; users must not wait/bore
      let res: Response;
      try {
        res = await fetch(`${AI_TUTOR_API_BASE_URL}/ai/tts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean.slice(0, 600) }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timer);
      }
      if (!res.ok) {
        // 503 = key not set on Render yet; 502 = quota/Azure error.
        // Either way: browser voice now, no repeated slow retries.
        azureUnavailable = true;
        return false;
      }
      const blob = await res.blob();
      if (!blob.size) { azureUnavailable = true; return false; }
      url = URL.createObjectURL(blob);
      if (blobCache.size >= 64) {
        const oldest = blobCache.keys().next().value as string;
        URL.revokeObjectURL(blobCache.get(oldest) as string);
        blobCache.delete(oldest);
      }
      blobCache.set(clean, url);
    }
    if (myGeneration !== generation) return true; // replaced/stopped
    await new Promise<void>((resolve) => {
      const audio = new Audio(url);
      currentAudio = audio;
      const done = () => resolve();
      audio.onended = done;
      audio.onerror = done;
      window.setTimeout(done, 30000); // never hang the interview on audio
      audio.play().catch(done);
    });
    return true;
  } catch {
    azureUnavailable = true;
    return false;
  }
}
