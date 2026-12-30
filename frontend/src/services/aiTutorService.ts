import { AI_TUTOR_API_BASE_URL } from '@/config/api';
import { db, firebaseAuth } from '@/lib/firebase';
import { AchievementService } from '@/services/achievementService';

export interface TutorPayload {
  question: string;
  course_slug?: string;
  lesson_title?: string;
  lesson_content?: string;
  student_code?: string;
  mode?: string;
  language_style?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  use_rag?: boolean;
  trainer?: boolean;
  student_context?: StudentContext;
}

export interface StudentContext {
  streak_days?: number;
  weak_topics?: string[]; recent_quiz_summary?: string;
  current_lesson?: string; progress_summary?: string;
}

/** Phase 4: own-student memory only (local streak + own quiz attempts). */
export async function collectStudentContext(currentLesson?: string): Promise<StudentContext> {
  const uid = firebaseAuth?.currentUser?.uid;
  const ctx: StudentContext = { current_lesson: currentLesson || '' };
  try {
    ctx.streak_days = new AchievementService().getStreaks(uid || 'default_student')?.dailyStreak || 0;
  } catch {}
  try {
    const raw = localStorage.getItem('kaizenq_quiz_attempts');
    const list: any[] = raw ? JSON.parse(raw) : [];
    const mine = list.filter((a) => !uid || a.uid === uid || a.user_id === uid).slice(-20);
    const weak = new Map<string, number>();
    mine.forEach((a) => { if (a.total && a.score / a.total < 0.6) weak.set(a.moduleTitle || a.courseTitle || 'quiz', (weak.get(a.moduleTitle) || 0) + 1); });
    ctx.weak_topics = [...weak.keys()].slice(0, 6);
    if (mine.length) {
      const avg = Math.round(mine.reduce((s, a) => s + (a.total ? a.score / a.total : 0), 0) / mine.length * 100);
      ctx.recent_quiz_summary = `${mine.length} recent quizzes, average ${avg}%`;
    }
  } catch {}
  // Firestore own quizAttempts (best effort; local data above is fallback)
  if (db && uid) {
    try {
      const { collection, query, where, limit, getDocs } = await import('firebase/firestore');
      // Never let Firestore hang the first tutor question (hello waited
      // on this with no timeout): local context is enough after 800ms.
      const snap = await Promise.race([
        getDocs(query(collection(db, 'quizAttempts'), where('user_id', '==', uid), limit(20))),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('context-timeout')), 800)),
      ]);
      const rows = snap.docs.map((d) => d.data() as any);
      if (rows.length && !ctx.weak_topics?.length) {
        ctx.weak_topics = [...new Set(rows.filter((a) => a.total && a.score / a.total < 0.6).map((a) => a.moduleTitle || a.courseTitle).filter(Boolean))].slice(0, 6);
      }
    } catch {}
  }
  return ctx;
}

export interface TutorSessionTurn { role: 'user' | 'assistant'; text: string }

/** Save own tutor session (tutorSessions/{uid}); no-op signed out. */
export async function saveTutorSession(turns: TutorSessionTurn[], lessonTitle?: string): Promise<void> {
  const uid = firebaseAuth?.currentUser?.uid;
  if (!db || !uid || !turns.length) return;
  try {
    const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
    await setDoc(doc(db, 'tutorSessions', uid), {
      user_id: uid, lessonTitle: lessonTitle || '',
      turns: turns.slice(-20).map((t) => ({ role: t.role, text: t.text.slice(0, 1500) })),
      updated_at: serverTimestamp(),
    }, { merge: true });
  } catch {}
}

export async function loadTutorSession(): Promise<TutorSessionTurn[]> {
  const uid = firebaseAuth?.currentUser?.uid;
  if (!db || !uid) return [];
  try {
    const { doc, getDoc } = await import('firebase/firestore');
    const snap = await getDoc(doc(db, 'tutorSessions', uid));
    const turns = snap.exists() ? (snap.data() as any).turns : [];
    return Array.isArray(turns) ? turns.slice(-8) : [];
  } catch { return []; }
}

/** Clear own saved tutor session (Clear Chat); no-op signed out. */
export async function clearTutorSession(): Promise<void> {
  const uid = firebaseAuth?.currentUser?.uid;
  if (!db || !uid) return;
  try {
    const { doc, deleteDoc } = await import('firebase/firestore');
    await deleteDoc(doc(db, 'tutorSessions', uid));
  } catch {}
}

export interface TutorSource {
  index: number;
  courseSlug: string;
  courseTitle: string;
  moduleTitle: string;
  lessonTitle: string;
  lessonId: string;
}

let warmed = false;
/** Wake Render free instance (30-60s cold start) as soon as tutor opens. */
export function warmUpAiTutor(): void {
  if (warmed) return;
  warmed = true;
  fetch(`${AI_TUTOR_API_BASE_URL}/health`, { method: 'GET' }).catch(() => {
    warmed = false;
  });
}

const _inflight = new Map<string, Promise<any>>();

const GREETING_RE = /^((hi|hello|hey|namaste|namaskaram|good (morning|afternoon|evening))[\s,]+)?((ananya|tutor|kaizenq|sir|madam|teacher)[\s,]+)?(hi|hello|hey|namaste|namaskaram|good (morning|afternoon|evening)|bagunnava|bagunnara|ela unnav\w*|how are you|thinnava|tinnava|ananya|tutor|kaizenq)[\s!?.]*$/i;

/** Instant local greeting: hello must answer in <2s even while the free
 *  Render backend is asleep/waking or Firestore/token fetch is slow. */
export function localGreeting(question: string, languageStyle?: string): string | null {
  const q = (question || '').trim();
  if (!GREETING_RE.test(q)) return null;
  const telugu = ['simple_telugu_mix', 'te', 'telugish', 'telugu'].includes(languageStyle || '')
    || /bagun|ela unnav|thinnava|tinnava|namaskaram/i.test(q);
  return telugu
    ? 'Nenu bagunnanu, thank you for asking. Meeru ela unnaru? Eeroju em nerchukundam? Oka topic cheppandi, simple ga explain chestanu.'
    : 'I am doing well, thank you for asking. How are you? What shall we learn today? Tell me a topic and I will explain it simply.';
}

export async function askAiTutor(
  payload: TutorPayload,
  onSlow?: () => void,
  signal?: AbortSignal
): Promise<{ answer: string; provider: string; sources: TutorSource[]; followups: string[]; cached: boolean; quotaRemaining?: number }> {
  const greeting = localGreeting(payload.question, payload.language_style);
  if (greeting) {
    return { answer: greeting, provider: 'kaizenq-llm-rag-v4', sources: [], followups: [], cached: false };
  }
  // Dedupe identical in-flight questions (double taps / re-renders).
  const dedupeKey = JSON.stringify([payload.question, payload.course_slug, payload.lesson_title, payload.mode, payload.language_style]);
  const existing = _inflight.get(dedupeKey);
  if (existing) return existing;
  const promise = _askAiTutorOnce(payload, onSlow, signal).finally(() => _inflight.delete(dedupeKey));
  _inflight.set(dedupeKey, promise);
  return promise;
}

async function _askAiTutorOnce(
  payload: TutorPayload,
  onSlow?: () => void,
  signal?: AbortSignal
): Promise<{ answer: string; provider: string; sources: TutorSource[]; followups: string[]; cached: boolean; quotaRemaining?: number }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await Promise.race([
      firebaseAuth?.currentUser?.getIdToken(),
      new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 800)),
    ]);
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {}
  const slowTimer = onSlow ? window.setTimeout(onSlow, 4000) : undefined;
  // Render Free wake-up: first fetch can fail/time out while the instance
  // sleeps (~1 min). Retry once automatically so the first question after
  // sleep succeeds without the student re-asking. Total wait capped ~90s
  // (45s attempt + 3s pause + 40s retry); onSlow shows waiting text.
  const attempt = async (timeoutMs: number) => {
    if (signal?.aborted) throw new Error('stopped');
    const controller = new AbortController();
    const onStop = () => controller.abort();
    signal?.addEventListener('abort', onStop);
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${AI_TUTOR_API_BASE_URL}/ai/tutor`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) throw new Error(String(data?.detail || '').includes('Daily') ? 'daily-quota' : 'rate-limit');
      if (res.status === 401) throw new Error('sign-in-required');
      if (res.status === 502 || res.status === 503 || res.status === 504) throw new Error('ai-busy');
      if (!res.ok) throw new Error(`http-${res.status}`);
      if (!data?.answer) throw new Error('empty');
      return {
        answer: String(data.answer),
        provider: String(data.provider || 'kaizenq-llm-rag-v1'),
        sources: Array.isArray(data.sources) ? data.sources : [],
        followups: Array.isArray(data.followups) ? data.followups.filter((f: unknown) => typeof f === 'string').slice(0, 3) : [],
        cached: Boolean(data.cached),
        quotaRemaining: typeof data.quota_remaining === 'number' ? data.quota_remaining : undefined,
      };
    } finally {
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', onStop);
    }
  };
  try {
    try {
      return await attempt(45000);
    } catch (err) {
      if (signal?.aborted) throw new Error('stopped');
      const msg = err instanceof Error ? err.message : '';
      const retryable = msg === 'ai-busy' || msg === 'empty' ||
        (err instanceof Error && err.name === 'AbortError') ||
        err instanceof TypeError; // network failure while waking
      if (!retryable) throw err;
      warmUpAiTutor();
      await new Promise((r) => window.setTimeout(r, 3000));
      return await attempt(40000);
    }
  } finally {
    if (slowTimer) window.clearTimeout(slowTimer);
  }
}
