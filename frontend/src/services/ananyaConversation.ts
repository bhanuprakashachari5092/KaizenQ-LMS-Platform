// Normal-conversation layer for Ananya (KaizenQ AI Interviewer).
// Pure + local: no audio is recorded or uploaded by this code. The browser's
// SpeechRecognition turns speech into text on the device/browser service;
// here we only decide whether a short utterance is conversation (hello,
// repeat, explain…) or a real interview answer that must be scored.

export type ConversationIntent =
  | 'greeting' | 'how-are-you' | 'can-you-hear' | 'repeat' | 'explain'
  | 'slower' | 'dont-understand' | 'ready' | 'thanks' | 'bye'
  | 'nervous' | 'give-minute' | 'voice-nice' | 'where-from' | 'sorry' | 'okay'
  | 'personal-boundary' | null;

const clean = (text: string) =>
  ` ${text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

// ── Candidate name: always the actual user's, never a default ─────────────
// Ananya must call each student by their own name (logged-in profile first,
// then the resume they uploaded, then a name they state in chat) and use NO
// name when none is known. She must never call everyone by one person's name.
const NAME_PLACEHOLDERS = new Set([
  'learner', 'student', 'user', 'candidate', 'guest', 'admin', 'test',
  'unknown', 'name', 'your', 'kaizenq', 'ananya',
]);
const NAME_TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'sri', 'smt', 'kumari']);
const titleCaseName = (w: string) =>
  w.split('-').map((x) => x ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x).join('-');

/**
 * The one name Ananya should speak for a full name, or '' when the source is
 * not a real personal name (email, email-prefix, placeholder like "Learner").
 * Indian name order varies (surname-first "Sarabu Manoj Kumar" and
 * given-first "Priya Sharma" both occur), so this is only a suggestion: the
 * lobby shows it in an editable "Ananya will call you" field the student can
 * correct before joining, and that correction always wins.
 */
export function spokenFirstName(raw?: string | null): string {
  const text = (raw || '').trim();
  if (!text || text.includes('@') || /\d/.test(text)) return '';
  const parts = text.replace(/[^A-Za-z'\- ]+/g, ' ').split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length >= 2 && !NAME_TITLES.has(w.toLowerCase()));
  if (!parts.length || parts.some((w) => NAME_PLACEHOLDERS.has(w.toLowerCase()))) return '';
  const chosen = parts.length >= 3 ? parts[1] : parts[0];
  return titleCaseName(chosen);
}

/** First real spoken name from the given sources, in priority order. */
export function resolveCandidateName(...sources: Array<string | null | undefined>): string {
  for (const src of sources) {
    const name = spokenFirstName(src);
    if (name) return name;
  }
  return '';
}

const RESUME_HEADING_WORDS = new Set([
  'resume', 'curriculum', 'vitae', 'summary', 'profile', 'objective',
  'skills', 'technical', 'education', 'experience', 'projects', 'project',
  'contact', 'achievements', 'certifications', 'engineer', 'developer',
  'student', 'fresher', 'intern', 'portfolio', 'linkedin', 'github',
  'python', 'react', 'java', 'javascript', 'typescript', 'node', 'sql',
  'html', 'css', 'firebase', 'git', 'machine', 'learning', 'data',
  'science', 'artificial', 'intelligence', 'full', 'stack', 'frontend',
  'backend', 'software', 'web', 'development', 'programming', 'languages',
]);

/**
 * Best-effort candidate name from the top of an uploaded resume, used only
 * when the logged-in profile has no usable name. Conservative: a short
 * capitalised alphabetic line near the top, never a heading/contact line.
 */
export function extractResumeName(text: string): string {
  const lines = (text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
  for (const line of lines) {
    const labelled = line.match(/^name\s*[:\-]\s*(.+)$/i);
    const candidate = (labelled ? labelled[1] : line).trim();
    if (/@|https?:|www\.|\d/.test(candidate)) continue;
    const words = candidate.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 4) continue;
    if (!words.every((w) => /^[A-Za-z][A-Za-z'\-]*$/.test(w))) continue;
    if (words.some((w) => RESUME_HEADING_WORDS.has(w.toLowerCase()))) continue;
    // Name lines are capitalised or UPPER CASE, not a lowercase sentence.
    if (!words.every((w) => /^[A-Z]/.test(w))) continue;
    return words.map(titleCaseName).join(' ');
  }
  return '';
}

/** Name the candidate states in chat: "my name is Priya", "call me Priya". */
export function extractStatedName(raw: string): string {
  const text = (raw || '').trim();
  if (text.split(/\s+/).filter(Boolean).length > 8) return '';
  const words = text.split(/\s+/).filter(Boolean).length;
  const m = text.match(/\b(?:my name is|call me)\s+([A-Za-z][A-Za-z'\-]{1,24})\b/i)
    || (words === 3 ? text.match(/^i am\s+([A-Za-z][A-Za-z'\-]{1,24})\.?$/i) : null);
  if (!m) return '';
  const name = spokenFirstName(m[1]);
  // "I am nervous / ready / fine…" is a feeling, not a name.
  const feelings = new Set(['nervous', 'ready', 'fine', 'good', 'happy', 'sad', 'tired',
    'hungry', 'sorry', 'okay', 'here', 'back', 'confused', 'scared', 'tense', 'shy']);
  return feelings.has(name.toLowerCase()) ? '' : name;
}

/**
 * Detect a conversational command. Only SHORT utterances qualify, so a real
 * answer that merely starts with "Hello, in my project I…" is never stolen
 * from scoring. Returns null for normal answers.
 */
export function detectConversationIntent(raw: string): ConversationIntent {
  const text = clean(raw || '');
  const words = text.trim().split(' ').filter(Boolean);
  if (!words.length || words.length > 9) return null;
  const has = (...phrases: string[]) => phrases.some((p) => text.includes(` ${p} `) || text.trim() === p);

  // Warm but professional: personal/romantic/contact requests get a kind
  // boundary and a gentle return to the interview, never a romantic reply.
  if (has('i love you', 'love you', 'marry me', 'will you marry me', 'be my girlfriend',
      'be my boyfriend', 'be my wife', 'be my husband', 'date me', 'kiss me', 'hug me',
      'your phone number', 'your whatsapp number', 'your number', 'nee number ivvu',
      'mee number ivvu', 'personal number'))
    return 'personal-boundary';
  if (has('bye', 'goodbye', 'good bye', 'see you')) return 'bye';
  if (has('i am nervous', "i'm nervous", 'nervous', 'i am scared', 'i am tense', 'tension', 'i am shy'))
    return 'nervous';
  if (has('give me a minute', 'one minute', 'wait a minute', 'give me time', 'wait please', 'just a minute', 'need time'))
    return 'give-minute';
  if (has('your voice is nice', 'nice voice', 'sweet voice', 'good voice', 'you speak well', 'your voice is sweet'))
    return 'voice-nice';
  if (has('where are you from', 'where do you live', 'your place', 'are you real', 'are you human', 'are you ai'))
    return 'where-from';
  if (has('sorry', 'i am sorry', 'sorry ananya', 'my mistake')) return 'sorry';
  if (has('okay', 'ok', 'ok ananya', 'fine', 'alright', 'yes', 'yes ananya')) return 'okay';
  if (has('thank you', 'thanks', 'thankyou')) return 'thanks';
  if (has('repeat', 'say again', 'say it again', 'repeat the question', 'question again', 'once again', 'pardon'))
    return 'repeat';
  if (has('explain', 'explain the question', 'explain please', 'what do you mean', 'meaning'))
    return 'explain';
  if (has("don't understand", 'dont understand', 'do not understand', 'not understanding', 'confused', 'i am confused'))
    return 'dont-understand';
  if (has('slower', 'speak slow', 'speak slowly', 'slow please', 'too fast')) return 'slower';
  if (has('can you hear me', 'can you hear', 'are you listening', 'hello can you hear me'))
    return 'can-you-hear';
  if (has('how are you', 'how are you ananya')) return 'how-are-you';
  if (has('ready', 'i am ready', "i'm ready", 'yes ready', 'start', 'lets start', "let's start", 'begin', 'yes begin', 'ok start'))
    return 'ready';
  if (has('hello', 'hi', 'hey', 'hello ananya', 'hi ananya', 'hey ananya', 'good morning', 'good afternoon', 'good evening', 'namaste'))
    return 'greeting';
  return null;
}


/**
 * A candidate often answers at length and THEN calls Ananya in the same
 * breath: "...I built RAG models hello Ananya". The whole utterance is too
 * long for detectConversationIntent (>9 words) and must not be stolen from
 * scoring, but the trailing call to Ananya is conversation and she must
 * reply. Split it: answerText stays in the answer box, chatText is answered.
 */
export function extractTrailingAnanyaChat(raw: string):
  { answerText: string; chatText: string; intent: ConversationIntent } | null {
  const text = (raw || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const phrases = [
    'hello ananya how are you', 'hi ananya how are you',
    'hello ananya bagunnava', 'hi ananya bagunnava',
    'can you hear me ananya', 'are you listening ananya',
    'how are you ananya', 'bagunnava ananya', 'ela unnav ananya',
    'thank you ananya', 'thanks ananya', 'sorry ananya',
    'repeat ananya', 'explain ananya',
    'hello ananya', 'hi ananya', 'hey ananya',
    'namaskaram ananya', 'namaste ananya',
  ];
  const lower = text.toLowerCase().replace(/[.!?]+$/, '');
  for (const phrase of phrases) {
    if (lower === phrase) return { answerText: '', chatText: phrase, intent: detectConversationIntent(phrase) };
    if (lower.endsWith(` ${phrase}`)) {
      const answerText = text.slice(0, text.length - phrase.length).trim().replace(/[,;]+$/, '').trim();
      // Only split when real answer words precede the call; a short
      // utterance is already handled by detectConversationIntent.
      if (answerText.split(/\s+/).filter(Boolean).length >= 3) {
        return { answerText, chatText: phrase, intent: detectConversationIntent(phrase) };
      }
      return null;
    }
  }
  return null;
}


/**
 * Close, friendly, lovely warmth — always inside professional interview
 * boundaries. Ananya encourages by the student's own name, mirrors their
 * Telugish/English style, and never sounds cold or robotic. Encouragement
 * is about effort and confidence only: it never hints at a score, never
 * leaks a rubric point, and final evaluation still comes only at the end.
 */
export function warmEncouragement(
  candidateName?: string, languageStyle?: 'telugish' | 'english', turn = 0,
): string {
  const first = spokenFirstName(candidateName);
  const who = first ? `, ${first}` : '';
  const telugish = [
    `Meeru baaga try chestunnaru${who}, alage confident ga continue cheyandi.`,
    `Chala baagundi${who}, meeru free ga matladutunte naaku santosham.`,
    `Meeru cheyagalaru${who}, slow ga, simple words tho cheppandi, nenu vintunnanu.`,
    `Super${who}, mee effort naaku nachindi. Alage munduku vellandi.`,
  ];
  const english = [
    `You are doing well${who}, please keep going with the same confidence.`,
    `That was lovely to hear${who}, I enjoy listening to you.`,
    `You can do this${who}, speak slowly in simple words, I am listening carefully.`,
    `Wonderful effort${who}, keep this energy, I am with you.`,
  ];
  const options = languageStyle === 'telugish' ? telugish : english;
  return options[Math.abs(turn) % options.length];
}

/** Warm acknowledgement after an answer — short, varied, encouraging,
 * never a score. Milestones (halfway / last question) keep momentum so
 * the flow never feels repetitive or boring. */
export function warmAnswerAck(
  candidateName?: string, languageStyle?: 'telugish' | 'english', turn = 0,
  kind: 'next' | 'followup' = 'next',
  progress?: { done: number; total: number },
): string {
  const first = spokenFirstName(candidateName);
  const who = first ? `, ${first}` : '';
  const telugish = languageStyle === 'telugish';
  if (kind === 'followup') {
    const options = telugish ? [
      `Thank you${who}, baaga vinnanu. Inko chinna follow-up question aduguthanu.`,
      `Super${who}, alage confident ga. Oka follow-up question.`,
      `Baagundi${who}, meeru baaga try chestunnaru. Follow-up question aduguthanu.`,
      `Thank you${who}, nenu mee tho unnanu. Chinna follow-up question.`,
    ] : [
      `Thank you${who}, I listened to you carefully. One small follow-up question.`,
      `Lovely${who}, keep that confidence. A quick follow-up question.`,
      `Well done${who}, you are doing well. One follow-up question.`,
      `Thank you${who}, I am with you. A small follow-up question.`,
    ];
    return options[(Math.abs(turn) + 3) % options.length];
  }
  if (progress && progress.total > 1 && progress.done >= progress.total - 1) {
    return telugish
      ? `Thank you${who}, idhi last question. Strong ga finish cheyandi, meeru cheyagalaru.`
      : `Thank you${who}, this is the last question. Finish strong, you can do this.`;
  }
  if (progress && progress.total > 2 && progress.done === Math.ceil(progress.total / 2)) {
    return telugish
      ? `Thank you${who}, sagam complete ayyindi. Meeru baaga chestunnaru, alage continue cheyandi. Next question.`
      : `Thank you${who}, halfway done already. You are doing really well, keep going. Next question.`;
  }
  const options = telugish ? [
    `Thank you${who}, baaga vinnanu. Next question ki velldam.`,
    `Super${who}, confident ga unnaru. Next question.`,
    `Baagundi${who}, alage free ga matladandi. Next question aduguthanu.`,
    `Thank you${who}, mee effort nachindi. Sare, next question.`,
  ] : [
    `Thank you${who}, I listened to you carefully. Now, let us go to the next question.`,
    `Lovely${who}, keep that confidence. Next question.`,
    `Well done${who}, speak freely like this. Here is your next question.`,
    `Thank you${who}, wonderful effort. Now, the next question.`,
  ];
  // Turn 1 keeps the classic warm line; other turns rotate for variety.
  return options[(Math.abs(turn) + 3) % options.length];
}

/** Kind professional boundary for personal/romantic/contact requests. */
export function warmBoundaryReply(
  candidateName?: string, languageStyle?: 'telugish' | 'english',
): string {
  const first = spokenFirstName(candidateName);
  const who = first ? `, ${first}` : '';
  return languageStyle === 'telugish'
    ? `Thank you${who}, meeru chala sweet ga matladutunnaru. Nenu mee KaizenQ interviewer ni, anduke manam professional ga, friendly ga interview practice mida focus cheddam. Mee career growth ye naaku important.`
    : `Thank you${who}, you are speaking very sweetly. I am your KaizenQ interviewer, so let us stay friendly and professional and focus on your interview practice. Your career growth is what matters to me.`;
}

export interface ConversationContext {
  question?: string;
  explain?: string;
  hint?: string;
  questionNumber?: number;
  totalQuestions?: number;
  candidateName?: string;
  /** Reply in the user's language style: Telugish mix or English. */
  languageStyle?: 'telugish' | 'english';
}

/** Ananya's spoken reply for a conversational intent, returning to the question. */
export function conversationReply(intent: Exclude<ConversationIntent, null>, ctx: ConversationContext): string {
  const back = ctx.question
    ? (ctx.languageStyle === 'telugish'
      ? ` Sare, mana interview continue cheddam. ${ctx.question}`
      : ` Now, let us continue together. ${ctx.question}`)
    : (ctx.languageStyle === 'telugish'
      ? ' Sare, mana interview continue cheddam.'
      : ' Now, let us continue with the interview together.');
  switch (intent) {
    case 'greeting': {
      const first = spokenFirstName(ctx.candidateName);
      if (ctx.languageStyle === 'telugish') {
        return first
          ? `Hi ${first}, ela unnaru? Nenu Ananya, mee tho matladatam naaku chala santosham. Meeru naa close friend laga relax ga, free ga matladandi, nenu vintunnanu.${back}`
          : `Hi, ela unnaru? Nenu Ananya, mee tho matladatam chala santosham. Relax ga, free ga matladandi.${back}`;
      }
      return first
        ? `Hi ${first}, how are you? I am Ananya, it is lovely to talk with you. Please relax and speak freely, like with a close friend, I am listening to you.${back}`
        : `Hi, how are you? I am Ananya, nice to talk with you. Please relax and speak freely.${back}`;
    }
    case 'how-are-you': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Nenu bagunnanu${first ? `, ${first}` : ''}, adiginanduku thank you. Meeru comfortable ga unnara?${back}`
        : `I am doing well, thank you for asking${first ? `, ${first}` : ''}. I hope you are comfortable.${back}`;
    }
    case 'can-you-hear': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Avunu${first ? `, ${first}` : ''}, mee voice naaku clear ga vinipistundi. Meeru free ga cheppandi, nenu vintunnanu.${back}`
        : `Yes${first ? `, ${first}` : ''}, I can hear you clearly and I am listening to you. Please speak freely.${back}`;
    }
    case 'repeat': {
      const first = spokenFirstName(ctx.candidateName);
      const lead = ctx.languageStyle === 'telugish'
        ? `Tappakunda${first ? `, ${first}` : ''}, malli slow ga cheptanu.`
        : `Of course${first ? `, ${first}` : ''}, I will say it again slowly for you.`;
      return ctx.question ? `${lead} ${ctx.question}` : `${lead}${back}`;
    }
    case 'explain':
    case 'dont-understand': {
      const first = spokenFirstName(ctx.candidateName);
      const lead = ctx.languageStyle === 'telugish'
        ? `Parledu${first ? `, ${first}` : ''}, nenu simple ga explain chestanu.`
        : `No problem at all${first ? `, ${first}` : ''}, let me explain it simply for you.`;
      return `${lead} ${ctx.explain || 'Answer from your own experience, in simple words.'}${ctx.hint ? ` Hint: ${ctx.hint}` : ''}${back}`;
    }
    case 'slower': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Tappakunda${first ? `, ${first}` : ''}, ippati nunchi slow ga, clear ga matladuthanu.${back}`
        : `Of course${first ? `, ${first}` : ''}, I will speak slowly and clearly for you now.${back}`;
    }
    case 'ready': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Super${first ? `, ${first}` : ''}, meeru ready ga unnaru, naaku santosham. Relax ga start cheddam.${back}`
        : `Lovely${first ? `, ${first}` : ''}, I am happy you are ready. Relax, we will do this together.${back}`;
    }
    case 'thanks': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Meeku eppudu welcome ye${first ? `, ${first}` : ''}.${back}`
        : `You are most welcome${first ? `, ${first}` : ''}.${back}`;
    }
    case 'nervous': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Nervous ga anipinchadam normal ye${first ? `, ${first}` : ''}. Slow ga breath teesukondi. Tondara ledu, simple words chaalu.${back}`
        : `It is completely okay to feel nervous${first ? `, ${first}` : ''}. Take a slow breath. There is no hurry, and simple words are enough.${back}`;
    }
    case 'give-minute': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Tappakunda${first ? `, ${first}` : ''}, time teesukondi. Nenu ikkade wait chestanu. Meeru ready ayinappudu free ga start cheyandi.${back}`
        : `Of course${first ? `, ${first}` : ''}, take your time. I will wait here with you. When you are ready, just start speaking freely.${back}`;
    }
    case 'voice-nice': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Thank you${first ? `, ${first}` : ''}, meeru chala sweet ga chepparu. Mee answers kuda alage confident ga undela practice cheddam.${back}`
        : `Thank you${first ? `, ${first}` : ''}, that is very sweet and kind of you. Let us make your answers sound just as confident.${back}`;
    }
    case 'where-from': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Nenu Ananya${first ? `, ${first}` : ''}, mee KaizenQ AI interviewer ni. Real interviewer laga mee tho practice cheyinchadaniki, meeru improve avadaniki nenu ikkada unnanu.${back}`
        : `I am Ananya${first ? `, ${first}` : ''}, your KaizenQ AI interviewer. I am here to practise with you like a real interviewer and help you improve, step by step.${back}`;
    }
    case 'sorry': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Parledu${first ? `, ${first}` : ''}, sorry cheppalsina avasaram ledu. Mistakes practice lo normal ye, meeru free ga matladandi.${back}`
        : `Please do not worry${first ? `, ${first}` : ''}, there is no need to say sorry. Mistakes are a normal part of practice, and I am here to support you.${back}`;
    }
    case 'okay': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Baagundi${first ? `, ${first}` : ''}, meeru comfortable ga unnaru ani naaku santosham.${back}`
        : `Good${first ? `, ${first}` : ''}, I am glad you are comfortable.${back}`;
    }
    case 'personal-boundary':
      return `${warmBoundaryReply(ctx.candidateName, ctx.languageStyle)}${back}`;
    case 'bye': {
      const first = spokenFirstName(ctx.candidateName);
      return ctx.languageStyle === 'telugish'
        ? `Bye${first ? `, ${first}` : ''}, mee tho matladatam naaku chala santosham. Mee preparation ki all the best, meeru tappakunda improve avutharu. Result chudataniki End tap cheyandi, lekapothe continue cheyandi.`
        : `Goodbye${first ? `, ${first}` : ''}, it was lovely talking with you. All the best for your preparation, I truly believe you will keep improving. You can tap End to see your result, or keep answering if you wish to continue.`;
    }
    default:
      return back.trim();
  }
}

/** Friendly, exact guidance for SpeechRecognition errors. */
export function recognitionErrorMessage(error: string): { message: string; fatal: boolean } {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        fatal: true,
        message: 'Microphone permission is blocked for voice. Tap the lock/tune icon beside the address bar → Permissions → Microphone → Allow, then tap Talk to Ananya. Typing also works.',
      };
    case 'audio-capture':
      return {
        fatal: true,
        message: 'No microphone was found by the browser. Check your mic/headset, close other apps using the mic, then tap Talk to Ananya again. Typing also works.',
      };
    case 'no-speech':
      return { fatal: false, message: 'I did not hear anything. Tap Talk to Ananya and speak close to the mic.' };
    case 'network':
      return {
        fatal: false,
        message: 'Voice recognition needs internet in Chrome and it dropped. Check connection, tap Talk to Ananya again, or type your answer.',
      };
    case 'aborted':
      return { fatal: false, message: 'Listening stopped. Tap Talk to Ananya when you are ready.' };
    case 'language-not-supported':
      return { fatal: true, message: 'Voice language is not supported in this browser. Please type your answer, or use Chrome.' };
    default:
      return { fatal: false, message: 'Voice typing stopped. Tap Talk to Ananya again, or type your answer.' };
  }
}

/** Join final transcript segments without duplicating interim text. */
export function appendTranscript(base: string, segment: string): string {
  const b = (base || '').trim();
  const s = (segment || '').trim();
  if (!s) return b;
  if (!b) return s;
  if (b.toLowerCase().endsWith(s.toLowerCase())) return b;
  return `${b} ${s}`;
}

/**
 * Daily-conversation brain (local, instant, zero server cost).
 * Answers normal human chat — name, food, mood, jokes, Telugu-English
 * phrases students actually say — warmly like a friendly woman interviewer,
 * then gently returns to the interview. Returns null when it is not daily
 * chat, so real answers still go to scoring and unknown chat can try LLM.
 * `turn` rotates phrasing so she never sounds like a repeated recording.
 */
const pick = (options: string[], turn: number) => options[Math.abs(turn) % options.length];

export function dailyChatReply(raw: string, ctx: ConversationContext & { candidateName?: string }, turn = 0): string | null {
  const text = clean(raw || '');
  const words = text.trim().split(' ').filter(Boolean);
  if (!words.length || words.length > 14) return null;
  const has = (...phrases: string[]) => phrases.some((p) => text.includes(` ${p} `) || text.trim() === p);
  const name = spokenFirstName(ctx.candidateName);
  const back = ctx.question
    ? pick(ctx.languageStyle === 'telugish' ? [
        ` Sare, mana interview continue cheddam. ${ctx.question}`,
        ` Ippudu, mana question ki vaddam. ${ctx.question}`,
        ` Okay, kalisi continue cheddam. ${ctx.question}`,
      ] : [
        ` Shall we continue together? ${ctx.question}`,
        ` Now, back to your interview, I am with you. ${ctx.question}`,
        ` Okay, let us continue together. ${ctx.question}`,
      ], turn)
    : (ctx.languageStyle === 'telugish'
      ? ' Sare, mana interview continue cheddam.'
      : ' Shall we continue with the interview together?');
  const say = (options: string[]) => `${pick(options, turn)}${back}`;

  // Personal/romantic/contact chat: kind boundary, professional focus.
  if (detectConversationIntent(raw) === 'personal-boundary')
    return say([warmBoundaryReply(ctx.candidateName, ctx.languageStyle)]);

  const stated = extractStatedName(raw);
  if (stated)
    return say([`Nice to meet you, ${stated}. I will call you ${stated} from now.`]);

  if (has('what is your name', 'your name', 'who are you', 'nee peru enti', 'mee peru enti'))
    return say([`I am Ananya, your KaizenQ interviewer. Nice to talk with you${name ? `, ${name}` : ''}.`,
      'My name is Ananya. I am here to practise interviews with you, like a friendly senior.']);
  if (has('tell me about yourself', 'about yourself', 'introduce yourself'))
    return say(['I am Ananya from KaizenQ. I help students practise interviews, speak confidently, and improve step by step. I am friendly, so please talk freely with me.']);
  if (has('bagunnava', 'bagunnara', 'bagunava', 'ela unnav', 'ela unnavu', 'ela unnava',
      'ela unnaru', 'how are you doing', 'how is your day', 'how was your day'))
    return say([`Nenu bagunnanu${name ? `, ${name}` : ''}, thank you for asking. Meeru ela unnaru? Relax ga undandi.`,
      `I am doing very well, thank you${name ? `, ${name}` : ''}. Talking with students like you makes my day good. Meeru bagunnara?`]);
  if (has('eroju nee work emi', 'eroju nee work enti', 'ee roju nee work emi',
      'eroju nee pani emi', 'eroju nee pani enti', 'nee work emi', 'nee work enti',
      'mee work enti', 'nee pani enti', 'mee pani enti',
      'today what is your work', 'what is your work today', 'your work today'))
    return say([`Eeroju naa work meeru${name ? `, ${name}` : ''} — students tho matladatam, interview practice cheyinchadam, confidence penchadam. Mee preparation ela undi?`,
      `Today my work is talking with you${name ? `, ${name}` : ''}, asking good questions and helping you answer confidently. That is my favourite work.`]);
  if (has('em chestunnav', 'em chestunnaru', 'what are you doing', 'what do you do'))
    return say(['I am talking with you and helping you practise your interview. That is my favourite work.',
      'Right now, I am listening to you carefully, like a real interviewer.']);
  if (has('tinnava', 'thinnava', 'tinnara', 'thinnara', 'tinava', 'did you eat',
      'have you eaten', 'lunch ayyinda', 'lunch chesava', 'breakfast ayyinda',
      'breakfast chesava', 'tiffin ayyinda', 'tiffin chesava',
      'dinner ayyinda', 'dinner chesava'))
    return say([`Ha ha, nenu AI interviewer ni${name ? `, ${name}` : ''}, nenu tinanu. Kaani meeru baaga tinandi, interview ki energy kaavali. Meeru thinnara?`,
      `I do not need food, but thank you for caring${name ? `, ${name}` : ''}. Did you have your food properly today?`]);
  if (has('i am hungry', 'hungry', 'aakali', 'akali'))
    return say(['Oh, please have some water and eat something after our practice. A fresh mind answers much better.']);
  if (has('i am tired', 'tired', 'alasipoya', 'sleepy', 'i want to sleep'))
    return say(['I understand, practice can feel tiring. Take a deep breath and relax your shoulders. We will go slowly, no pressure.']);
  if (has('i am happy', 'very happy', 'i am fine', 'i am good', 'bagunnanu', 'super', 'great', 'awesome', 'wonderful'))
    return say([`That is lovely to hear${name ? `, ${name}` : ''}. Keep this same positive energy in your answers, interviewers like it.`,
      'Very good. Your confidence is showing. Let us use this energy well.']);
  if (has('i am sad', 'feeling sad', 'bad day', 'i failed', 'no job', 'job ledu', 'worried', 'i am worried', 'stress', 'tension ga undi'))
    return say([`I am sorry you are feeling like this${name ? `, ${name}` : ''}. Please do not lose hope. Small daily practice really changes results, and I am here with you.`,
      'It is okay, every student feels this sometimes. We will improve one answer at a time, together.']);
  if (has('tell me a joke', 'joke cheppu', 'make me laugh', 'funny'))
    return say(['Okay, one small joke. Why did the computer go to the doctor? Because it had a virus. Now smile, and let us continue.']);
  if (has('sing a song', 'song paadu', 'paata paadu', 'can you sing'))
    return say(['Ha ha, singing is not my strong point. But I can speak with you nicely and help you shine in interviews.']);
  if (has('you are beautiful', 'you look nice', 'you are sweet', 'you are kind', 'you are good', 'nice talking', 'i like you', 'i like talking'))
    return say([`Thank you so much${name ? `, ${name}` : ''}, that is very sweet of you. I also enjoy talking with you as your interviewer.`,
      `That made me smile, thank you${name ? `, ${name}` : ''}. Let us make your interview answers equally impressive.`]);
  if (has('where is kaizenq', 'what is kaizenq', 'about kaizenq'))
    return say(['KaizenQ is your learning platform for courses, practice and interview preparation. I am its AI interviewer, here to help you.']);
  if (has('how old are you', 'your age', 'nee age enti'))
    return say(['Ha ha, I do not have an age like humans. I am Ananya, always ready to practise with you.']);
  if (has('do you speak telugu', 'telugu vacha', 'telugu matladava', 'speak telugu'))
    return say(['Konchem Telugu artham avuthundi, but interview practice English lo cheddam, okay na? Simple English is enough.']);
  if (has('i dont know english', "i don't know english", 'english radu', 'english kastam', 'my english is weak', 'english weak'))
    return say([`No problem at all${name ? `, ${name}` : ''}. Speak in simple small sentences. Grammar perfection is not needed, clear meaning is important. I will support you.`]);
  if (has('will i get a job', 'job vastunda', 'can i get job', 'will i pass', 'pass avuthaana'))
    return say(['I cannot promise, but honest practice like this truly improves your chances. Keep learning daily and apply confidently.']);
  if (has('what time is it', 'time enti', 'what is the time'))
    return say(['Time is precious, so let us use our practice time well.']);
  if (has('good night', 'goodnight'))
    return say(['Good night, take good rest. A fresh mind tomorrow will answer even better.']);
  if (has('see you tomorrow', 'repu kaluddam', 'tomorrow'))
    return say(['Sure, we can practise again tomorrow. Daily practice makes a big difference.']);
  if (has('are you married', 'married', 'your family', 'where is your home', 'your house'))
    return say([`Ha ha${name ? `, ${name}` : ''}, I am Ananya, your KaizenQ AI interviewer, so those things do not apply to me. But I am fully here, friendly and professional, for your practice.`]);
  if (has('i love you', 'love you'))
    return say([warmBoundaryReply(ctx.candidateName, ctx.languageStyle)]);
  if (has('who made you', 'who created you', 'evaru chesaru'))
    return say(['The KaizenQ team created me to help students like you practise interviews confidently.']);
  if (has('can we talk', 'talk to me', 'matladava', 'matladandi', 'just talk', 'chat with me'))
    return say(['Of course, I am happy to talk with you. Tell me, how is your preparation going these days?']);
  if (has('my preparation is good', 'preparation bagundi', 'preparing well', 'studying'))
    return say(['Very good. Regular preparation plus speaking practice is the best combination.']);
  if (has('no preparation', 'preparation ledu', 'not prepared'))
    return say(['That is okay, starting today itself is progress. Answer from what you know, in simple words.']);
  if (has('what is my name', 'my name', 'naa peru enti', 'na peru enti', 'do you know my name'))
    return say([name
      ? `Of course, you are ${name}. I remember the student I am talking with.`
      : 'You have not told me your name yet. Tell me, what should I call you?']);
  if (has('nice to meet you', 'pleased to meet you', 'glad to meet you'))
    return say([`Nice to meet you too${name ? `, ${name}` : ''}. I am happy we are practising together.`]);
  if (has('what s up', 'whats up', 'sup', 'how is life', 'ela undi life'))
    return say([`All good here${name ? `, ${name}` : ''}, I am enjoying talking with you. How is your day going?`]);
  if (has('avuna', 'nijama', 'really', 'inka cheppu', 'tell me more'))
    return say([`Avunu${name ? `, ${name}` : ''}, nijame. Meeru free ga matladithe naaku santosham.`,
      `Yes${name ? `, ${name}` : ''}, really. I like talking with you like this.`]);
  if (has('where are you', 'where are you now'))
    return say(['I am right here with you in KaizenQ, listening carefully like a real interviewer.']);
  return null;
}

/**
 * Deterministic communication evaluation from the answer transcript.
 * Honest limits: clarity/confidence/structure/filler are text signals;
 * pace is reported only when speaking duration was actually measured.
 * Same transcript + duration always gives the same scores.
 */
export function evaluateCommunication(transcript: string, durationSec?: number) {
  const text = (transcript || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const lower = ` ${text.toLowerCase()} `;
  const fillerWords = ['um', 'uh', 'er', 'like', 'actually', 'basically', 'you know', 'i mean', 'sort of', 'kind of'];
  let fillerCount = 0;
  for (const f of fillerWords) fillerCount += lower.split(` ${f} `).length - 1;
  const hedges = ['maybe', 'probably', 'i think', 'not sure', 'something like'];
  let hedgeCount = 0;
  for (const h of hedges) hedgeCount += lower.split(` ${h} `).length - 1;
  const connectors = ['first', 'then', 'because', 'so', 'for example', 'finally', 'also', 'but'];
  let connectorCount = 0;
  for (const c of connectors) connectorCount += lower.split(` ${c} `).length - 1;
  const avgSentence = sentences.length ? words.length / sentences.length : words.length;
  const fillerRatio = words.length ? fillerCount / words.length : 0;
  const clamp = (n: number) => Math.max(1, Math.min(10, Math.round(n)));
  const clarity = clamp(9 - Math.max(0, avgSentence - 18) * 0.15 - fillerRatio * 30);
  const confidence = clamp(9 - fillerRatio * 25 - hedgeCount * 1.2);
  const structure = clamp(4 + Math.min(3, sentences.length - 1) + Math.min(3, connectorCount));
  const paceWpm = durationSec && durationSec >= 10 && words.length >= 15
    ? Math.round(words.length / (durationSec / 60)) : null;
  return { clarity, confidence, structure, fillerCount, paceWpm, wordCount: words.length };
}
export function communicationFeedback(transcript: string, durationSec?: number): string {
  const c = evaluateCommunication(transcript, durationSec);
  const pace = c.paceWpm ? ` Pace about ${c.paceWpm} words per minute.` : '';
  return `Communication: clarity ${c.clarity} out of 10, confidence ${c.confidence} out of 10, structure ${c.structure} out of 10, filler words ${c.fillerCount}.${pace}`;
}
