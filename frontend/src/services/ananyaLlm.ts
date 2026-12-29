// LLM conversation path for Ananya, reusing the existing free KaizenQ
// backend (/ai/tutor, mode=interview). No API key in the frontend, no paid
// service. If the backend LLM is not configured, slow, or returns an unsafe
// / not-found reply, callers fall back to local conversational replies so
// the interview never breaks or goes silent.
// Same production default as config/api AI_TUTOR_API_BASE_URL.
const DEFAULT_BASE = 'https://kaizenq-ai-tutor.onrender.com';

export interface ChatTurn { role: 'candidate' | 'ananya'; text: string }

export function buildAnanyaPrompt(candidateSaid: string, currentQuestion: string, history: ChatTurn[] = [], candidateName = '', languageStyle: 'telugish' | 'english' = 'english'): string {
  const recent = history.slice(-6)
    .map((t) => `${t.role === 'candidate' ? 'Candidate' : 'Ananya'}: ${t.text.slice(0, 200)}`)
    .join('\n');
  return [
    'You are Ananya, a friendly, professional female AI interviewer at KaizenQ.',
    languageStyle === 'telugish'
      ? 'The candidate is chatting normally during a mock interview and speaks Telugish (Telugu-English mix in Roman letters). Reply naturally and warmly in the same Telugish mix, maximum 45 words, 1-3 short sentences.'
      : 'The candidate is chatting normally during a mock interview. Reply naturally and warmly in simple Indian English, maximum 45 words, 1-3 short sentences.',
    'Rules: Do NOT answer the interview question for the candidate. Do NOT give hints, key points, scores or rubric. Do NOT ask a new interview question. Gently return to the current question at the end.',
    candidateName
      ? `The candidate's name is ${candidateName}. Address them by this name naturally sometimes, like a friendly human. Never call them by any other name.`
      : 'You do not know the candidate\'s name. Do not invent or guess a name for them; speak warmly without a name.',
    `Current interview question (return to this, do not answer it): ${currentQuestion}`,
    recent ? `Recent chat:\n${recent}` : '',
    `Candidate said: ${candidateSaid.slice(0, 300)}`,
    'Ananya reply:',
  ].filter(Boolean).join('\n');
}

const REJECT = /mana course data|not (found|mentioned) in|lesson open|key points|rubric|score\s*\d|correct answer is|you should say/i;

/** Validate an LLM reply before Ananya speaks it. */
export function safeAnanyaReply(raw: string, currentQuestion: string, candidateName = ''): string | null {
  const text = (raw || '').replace(/\s+/g, ' ').trim();
  if (text.length < 8 || text.length > 520) return null;
  if (REJECT.test(text)) return null;
  // Never speak a wrong/invented candidate name: a greeting name must be the
  // actual candidate's name (or Ananya herself), else reject -> local reply.
  const greet = text.match(/\b(?:[Hh]i|[Hh]ello|[Hh]ey|[Dd]ear)\s+([A-Z][a-z]{1,24})\b/);
  if (greet) {
    const spoken = greet[1].toLowerCase();
    const allowed = new Set(['ananya', 'there', 'everyone', candidateName.trim().toLowerCase()]);
    if (!allowed.has(spoken)) return null;
  }
  // Must return to the interview; append the question if the LLM forgot.
  if (currentQuestion && !text.toLowerCase().includes(currentQuestion.toLowerCase().slice(0, 40))) {
    return `${text} Let us continue. ${currentQuestion}`;
  }
  return text;
}

type FetchFn = (url: string, init: any) => Promise<any>;

/**
 * Ask the backend LLM for a conversational reply.
 * Returns null on timeout / error / unsafe reply → local fallback.
 */
export async function tryAnanyaLlmReply(
  candidateSaid: string,
  currentQuestion: string,
  history: ChatTurn[] = [],
  opts: { timeoutMs?: number; fetchFn?: FetchFn; baseUrl?: string; candidateName?: string; languageStyle?: 'telugish' | 'english' } = {},
): Promise<string | null> {
  const fetchFn = opts.fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) return null;
  const base = opts.baseUrl || DEFAULT_BASE;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), opts.timeoutMs ?? 6000) : null;
  try {
    const res = await fetchFn(`${base}/ai/tutor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: buildAnanyaPrompt(candidateSaid, currentQuestion, history, opts.candidateName || '', opts.languageStyle || 'english'),
        mode: 'interview',
        use_rag: false,
        language_style: 'english',
      }),
      signal: controller?.signal,
    });
    if (!res?.ok) return null;
    const data = await res.json();
    return safeAnanyaReply(data?.answer || '', currentQuestion, opts.candidateName || '');
  } catch {
    return null; // timeout / offline / backend sleeping → local reply
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Short general chat/questions that should go to conversation, not scoring. */
export function isGeneralChat(raw: string): boolean {
  const text = ` ${(raw || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const words = text.trim().split(' ').filter(Boolean);
  if (!words.length || words.length > 12) return false;
  return / (what is your name|who are you|tell me about yourself|do you|can we|are you|i like|i love|nice|good|great|wow|hmm|really|is it|will you|please wait|one second|just a second) /.test(text);
}

let llmConfiguredCache: boolean | null = null;
/** Is a real LLM (Gemini) configured on the free backend? Cached per session
 *  so unknown chat never waits seconds on a backend that can only return a
 *  course not-found reply; the local general brain answers instantly then. */
export async function checkAnanyaLlmConfigured(
  opts: { fetchFn?: FetchFn; baseUrl?: string; timeoutMs?: number } = {},
): Promise<boolean> {
  if (llmConfiguredCache !== null && !opts.fetchFn) return llmConfiguredCache;
  const fetchFn = opts.fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) return false;
  const base = opts.baseUrl || DEFAULT_BASE;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), opts.timeoutMs ?? 5000) : null;
  try {
    const res = await fetchFn(`${base}/health`, { method: 'GET', signal: controller?.signal });
    if (!res?.ok) { llmConfiguredCache = false; return false; }
    const data = await res.json();
    llmConfiguredCache = data?.gemini_configured === true;
    return llmConfiguredCache;
  } catch {
    llmConfiguredCache = false;
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
