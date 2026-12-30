// Robust camera/mic acquisition for AI Interviewer.
// Permissions-Policy must allow self (see vercel.json); a policy of
// camera=() makes getUserMedia fail NotAllowedError on every device
// even when the user taps Allow in Chrome.
export type MediaKind = 'video' | 'audio';
export type MediaErrorKind = 'denied' | 'no-device' | 'busy' | 'overconstrained' | 'insecure' | 'unsupported' | 'unknown';
export interface MediaFailure { kind: MediaErrorKind; name: string; message: string }
export type GetUserMedia = (c: MediaStreamConstraints) => Promise<MediaStream>;

export function constraintAttempts(kind: MediaKind): MediaStreamConstraints[] {
  if (kind === 'video') return [
    { video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: { facingMode: { ideal: 'user' } }, audio: false },
    { video: true, audio: false },
  ];
  return [
    { video: false, audio: { echoCancellation: { ideal: true }, noiseSuppression: { ideal: true }, autoGainControl: { ideal: true } } },
    { video: false, audio: true },
  ];
}
export function classifyMediaError(err: unknown, secureContext = true): MediaFailure {
  const name = (err as { name?: string })?.name || '';
  if (!secureContext) return { kind: 'insecure', name, message: 'Camera/mic need HTTPS. Open https://www.kaizenq.in' };
  switch (name) {
    case 'NotAllowedError': case 'PermissionDeniedError': case 'SecurityError':
      return { kind: 'denied', name, message: 'Browser blocked permission for this site.' };
    case 'NotFoundError': case 'DevicesNotFoundError':
      return { kind: 'no-device', name, message: 'No camera/microphone found on this device.' };
    case 'NotReadableError': case 'TrackStartError': case 'AbortError':
      return { kind: 'busy', name, message: 'Device is busy in another app/tab. Close it and retry.' };
    case 'OverconstrainedError': case 'ConstraintNotSatisfiedError':
      return { kind: 'overconstrained', name, message: 'Device does not support requested settings.' };
    case 'TypeError':
      return { kind: 'unsupported', name, message: 'Browser does not support camera/mic here.' };
    default:
      return { kind: 'unknown', name, message: 'Could not start device. Retry.' };
  }
}
export async function requestMediaWithFallback(
  kind: MediaKind,
  gum: GetUserMedia,
  secureContext = true,
): Promise<{ stream?: MediaStream; failure?: MediaFailure }> {
  if (!secureContext) return { failure: classifyMediaError(null, false) };
  let last: unknown = null;
  for (const constraints of constraintAttempts(kind)) {
    try {
      const pending = gum(constraints);
      const stream = await Promise.race([
        pending,
        new Promise<never>((_, reject) => setTimeout(() => {
          // If the device arrives after the timeout, stop it immediately.
          pending.then((late) => late.getTracks().forEach((t) => t.stop())).catch(() => undefined);
          reject(Object.assign(new Error('device timeout'), { name: 'AbortError' }));
        }, 10000)),
      ]);
      const tracks = kind === 'video' ? stream.getVideoTracks() : stream.getAudioTracks();
      if (tracks.length) return { stream };
      stream.getTracks().forEach((t) => t.stop());
      last = { name: 'NotFoundError' };
    } catch (err) {
      last = err;
      const f = classifyMediaError(err, secureContext);
      // Only constraint/device-shape errors benefit from looser retry.
      // Denied/busy must not loop prompts.
      if (f.kind !== 'overconstrained' && f.kind !== 'no-device') return { failure: f };
    }
  }
  return { failure: classifyMediaError(last, secureContext) };
}
