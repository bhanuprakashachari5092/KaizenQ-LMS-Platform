// General conversation + safe local learning for Ananya (KaizenQ AI Interviewer).
//
// Manoj's direction: Ananya should talk like a human about common daily
// things WITHOUT someone manually training every phrase, learn the user's
// language style (Telugish / English) while talking, and remember the user
// between sessions.
//
// How this works, honestly:
// - General chat is understood by meaning, not exact phrases: topic,
//   sentiment and question-type are detected from the words used, then a
//   natural reply is composed in the user's language style, using their
//   name, and gently returns to the interview question. Chat is never scored
//   and never gives interview answers/hints.
// - "Learning" is lightweight and local: per-user memory in this browser's
//   localStorage only (name to use, language preference, likes/from-place the
//   user states, topics discussed, and which phrasing styles got a good
//   response). Nothing is uploaded. This is preference/memory learning, NOT
//   neural-network model training, and it never changes scoring.
// - When the free backend LLM (Gemini) is configured, unknown chat can use
//   it (see ananyaLlm.ts); otherwise this local brain replies instantly.

export type LanguageStyle = 'telugish' | 'english';

export interface AnanyaMemory {
  callName?: string;
  languageStyle?: LanguageStyle;
  /** 0..1 share of recent chat that was Telugish; drives the preference. */
  telugishShare?: number;
  likes: string[];
  dislikes: string[];
  fromPlace?: string;
  favourite?: Record<string, string>;
  topics: Record<string, number>;
  /** Phrasing learning: category -> variant index -> {good,bad} counts. */
  variantStats: Record<string, Record<string, { good: number; bad: number }>>;
  chatCount: number;
  lastChatAt?: string;
}

export const emptyMemory = (): AnanyaMemory => ({
  likes: [], dislikes: [], favourite: {}, topics: {}, variantStats: {}, chatCount: 0,
});

const memoryKey = (userKey: string) =>
  `kaizenq-ananya-memory-v1:${(userKey || 'guest').slice(0, 80)}`;

export function loadAnanyaMemory(userKey: string): AnanyaMemory {
  try {
    const raw = localStorage.getItem(memoryKey(userKey));
    if (!raw) return emptyMemory();
    const parsed = JSON.parse(raw);
    return { ...emptyMemory(), ...parsed,
      likes: Array.isArray(parsed.likes) ? parsed.likes.slice(0, 12) : [],
      dislikes: Array.isArray(parsed.dislikes) ? parsed.dislikes.slice(0, 12) : [],
      favourite: parsed.favourite || {}, topics: parsed.topics || {},
      variantStats: parsed.variantStats || {} };
  } catch { return emptyMemory(); }
}

export function saveAnanyaMemory(userKey: string, memory: AnanyaMemory): void {
  try {
    localStorage.setItem(memoryKey(userKey), JSON.stringify({
      ...memory, likes: memory.likes.slice(0, 12), dislikes: memory.dislikes.slice(0, 12),
    }));
  } catch { /* storage full/blocked: conversation continues without memory */ }
}

export function clearAnanyaMemory(userKey: string): void {
  try { localStorage.removeItem(memoryKey(userKey)); } catch { /* noop */ }
}

// ── Language style detection (Telugish vs English) ─────────────────────────
const TELUGISH_WORDS = new Set([
  'bagunnava', 'bagunnara', 'thinnava', 'tinnava', 'thinnara', 'emi', 'enti',
  'naaku', 'naku', 'meeru', 'nenu', 'kada', 'ledu', 'undi', 'cheppu',
  'cheppandi', 'matladu', 'matladandi', 'istam', 'avunu', 'sare', 'ayyo',
  'ela', 'unnav', 'unnaru', 'unnava', 'chestunnav', 'chestunnaru', 'eroju',
  'repu', 'ninna', 'ippudu', 'konchem', 'baaga', 'baga', 'chaala', 'chala',
  'kastam', 'artham', 'telusu', 'teliyadu', 'vastunda', 'avuthundi',
  'cheyi', 'cheyandi', 'vundi', 'vunnava', 'ra', 'andi', 'garu', 'anna',
  'akka', 'tammudu', 'chelli', 'intlo', 'ooru', 'pani', 'tinna', 'thinna',
  'ayyinda', 'chesava', 'chesara', 'em', 'ekkada', 'enduku', 'evaru',
]);

export function detectLanguageStyle(raw: string): LanguageStyle | null {
  const words = (raw || '').toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const hits = words.filter((w) => TELUGISH_WORDS.has(w)).length;
  if (hits >= 1 && hits / words.length >= 0.15) return 'telugish';
  if (hits >= 2) return 'telugish';
  return words.length >= 2 ? 'english' : null;
}

/** Explicit language request in chat, if any. */
export function explicitLanguageRequest(raw: string): LanguageStyle | null {
  const t = ` ${(raw || '').toLowerCase()} `;
  if (/telugu( lo| lo ne)? (matladu|matladandi|cheppu|matladava)/.test(t)
    || t.includes('speak in telugu') || t.includes('telugish')) return 'telugish';
  if (/english( lo)? (matladu|cheppu)/.test(t) || t.includes('speak in english')
    || t.includes('english only')) return 'english';
  return null;
}

/** Update remembered language preference from one chat turn (EMA). */
export function learnLanguageStyle(memory: AnanyaMemory, raw: string): AnanyaMemory {
  const explicit = explicitLanguageRequest(raw);
  if (explicit) return { ...memory, languageStyle: explicit,
    telugishShare: explicit === 'telugish' ? 1 : 0 };
  const detected = detectLanguageStyle(raw);
  if (!detected) return memory;
  const prev = memory.telugishShare ?? (memory.languageStyle === 'telugish' ? 1 : 0);
  const share = prev * 0.65 + (detected === 'telugish' ? 1 : 0) * 0.35;
  return { ...memory, telugishShare: share,
    languageStyle: share >= 0.4 ? 'telugish' : 'english' };
}

/** Style for this reply: mirror the user's current words, else preference. */
export function replyLanguageStyle(raw: string, memory?: AnanyaMemory): LanguageStyle {
  return explicitLanguageRequest(raw) || detectLanguageStyle(raw)
    || memory?.languageStyle || 'english';
}

// ── Preference extraction (only what the user states in chat) ──────────────
const cleanFact = (s: string) => s.trim().replace(/[.!?]+$/, '').slice(0, 40);

export function learnFromChat(memory: AnanyaMemory, raw: string): AnanyaMemory {
  const text = (raw || '').trim();
  const next: AnanyaMemory = { ...learnLanguageStyle(memory, text),
    likes: [...memory.likes], dislikes: [...memory.dislikes],
    favourite: { ...(memory.favourite || {}) }, topics: { ...memory.topics },
    chatCount: memory.chatCount + 1, lastChatAt: new Date().toISOString() };
  const like = text.match(/\bi (?:really )?(?:like|love|enjoy)\s+([a-z][a-z ]{1,30})/i);
  if (like) { const v = cleanFact(like[1]); if (v && !next.likes.includes(v)) next.likes.push(v); }
  const dislike = text.match(/\bi (?:don'?t|do not) like\s+([a-z][a-z ]{1,30})/i);
  if (dislike) { const v = cleanFact(dislike[1]); if (v && !next.dislikes.includes(v)) next.dislikes.push(v); }
  const fav = text.match(/my favou?rite\s+(\w+)\s+is\s+([a-z][a-z ]{1,30})/i);
  if (fav) next.favourite![fav[1].toLowerCase()] = cleanFact(fav[2]);
  const from = text.match(/\b[Ii] (?:am|come) from\s+([A-Z][A-Za-z ]{1,30})/);
  if (from) next.fromPlace = cleanFact(from[1]);
  if (/^(avuna|nijama|really|oh|wow)[\s!?.]*$/i.test(text)) {
    const variants = style === 'telugish'
      ? [`Avunu${hi}, nijame. Meeru free ga matladithe naaku chala santosham.`,
         `Nijame${hi}. Ilage matladukundam, interview kuda easy ga anipistundi.`]
      : [`Yes${hi}, really. I enjoy talking freely with you like this.`,
         `Truly${hi}. Talking like this makes the interview feel easy.`];
    const variant = pickVariant(ctx.memory, 'followup', variants.length, turn);
    return { reply: `${variants[variant]}${back}`, category: 'followup', variant, topic: null, style };
  }
  if (/^(inka cheppu|tell me more|and then|tarvata)[\s!?.]*$/i.test(text)) {
    const body = style === 'telugish'
      ? `Sare${hi}, inka cheptanu. Meeru roju konchem practice chesthe, confidence automatic ga perugutundi. Adi nenu chala mandi students lo chusanu.`
      : `Sure${hi}. If you practise a little every day, confidence grows automatically. I have seen this with many students.`;
    return { reply: `${body}${back}`, category: 'tell-more', variant: 0, topic: null, style };
  }
  if (/\b(what do you think|do you think|your opinion|should i|advice|suggestion)\b/i.test(text)) {
    const variants = style === 'telugish'
      ? [`Naa opinion${hi}, meeru simple ga, nijayithi ga matladandi. Interviewer ki ade nachutundi. Tondara padakandi.`,
         `Nenu cheppedi okkate${hi}: roju practice, simple words, confidence. Ade mee success ki dari.`]
      : [`My honest opinion${hi}: speak simply and honestly. Interviewers like that most. Do not rush.`,
         `One advice from me${hi}: daily practice, simple words, confidence. That is the path to success.`];
    const variant = pickVariant(ctx.memory, 'advice', variants.length, turn);
    return { reply: `${variants[variant]}${back}`, category: 'advice', variant, topic: null, style };
  }
  const topic = detectTopic(text);
  if (topic) next.topics[topic] = (next.topics[topic] || 0) + 1;
  return next;
}

/** Reward/penalise the phrasing variant Ananya last used, from the user's
 *  next reaction. This is the phrasing-selection learning signal. */
export function learnFromReaction(
  memory: AnanyaMemory, category: string, variant: number, userSaid: string,
): AnanyaMemory {
  const t = ` ${(userSaid || '').toLowerCase()} `;
  const good = /thank|thanks|super|great|nice|bagundi|baagundi|avunu|yes|ha ha|haha|love|good/.test(t);
  const bad = /repeat|artham kaledu|don't understand|dont understand|confused|sorry|wrong|tappu/.test(t);
  if (!good && !bad) return memory;
  const stats = { ...memory.variantStats };
  const cat = { ...(stats[category] || {}) };
  const cur = { ...(cat[String(variant)] || { good: 0, bad: 0 }) };
  if (good) cur.good += 1; else cur.bad += 1;
  cat[String(variant)] = cur; stats[category] = cat;
  return { ...memory, variantStats: stats };
}

/** Pick a phrasing variant: mostly the best-received one, sometimes explore
 *  another so Ananya keeps learning instead of freezing on one line. */
export function pickVariant(
  memory: AnanyaMemory | undefined, category: string, count: number, turn = 0,
): number {
  if (count <= 1) return 0;
  const stats = memory?.variantStats?.[category] || {};
  const scored = Array.from({ length: count }, (_, i) => {
    const s = stats[String(i)] || { good: 0, bad: 0 };
    return { i, score: (s.good + 1) / (s.good + s.bad + 2), tried: s.good + s.bad };
  });
  // Explore an untried variant every few turns; otherwise exploit the best.
  const untried = scored.find((s) => s.tried === 0);
  if (untried && turn % 3 === 2) return untried.i;
  return scored.sort((a, b) => b.score - a.score || a.i - b.i)[0].i;
}

// ── General daily conversation by meaning ──────────────────────────────────
export type ChatTopic =
  | 'weather' | 'home' | 'family' | 'food' | 'travel' | 'movies-music'
  | 'sports' | 'college-study' | 'friends' | 'festival' | 'nature'
  | 'health-sleep' | 'work-money' | 'hobbies' | 'childhood' | 'routine' | null;

const TOPIC_WORDS: Array<[Exclude<ChatTopic, null>, string[]]> = [
  ['weather', ['rain', 'rainy', 'weather', 'sunny', 'hot', 'cold', 'winter', 'summer', 'monsoon', 'varsham', 'endalu']],
  ['family', ['mother', 'father', 'amma', 'nanna', 'parents', 'brother', 'sister', 'anna', 'akka', 'family', 'grandmother', 'grandfather', 'wife', 'husband']],
  ['home', ['village', 'ooru', 'hometown', 'my home', 'intlo', 'house', 'town', 'city', 'native']],
  ['food', ['food', 'biryani', 'mango', 'eat', 'ate', 'tiffin', 'lunch', 'dinner', 'breakfast', 'coffee', 'tea', 'chai', 'sweet', 'spicy', 'hotel food', 'amma chethi']],
  ['travel', ['travel', 'trip', 'journey', 'train', 'bus', 'hyderabad', 'bangalore', 'bengaluru', 'chennai', 'goa', 'tour', 'went to', 'visited']],
  ['movies-music', ['movie', 'cinema', 'song', 'music', 'singer', 'actor', 'hero', 'heroine', 'film', 'paata', 'serial']],
  ['sports', ['cricket', 'football', 'match', 'ipl', 'kabaddi', 'sports', 'game', 'player', 'won the match']],
  ['college-study', ['college', 'study', 'studying', 'exam', 'class', 'teacher', 'subject', 'semester', 'hostel', 'chaduvu', 'books']],
  ['friends', ['friend', 'friends', 'snehitudu', 'bestie', 'classmate', 'roommate']],
  ['festival', ['festival', 'sankranti', 'ugadi', 'diwali', 'dussehra', 'ramadan', 'christmas', 'birthday', 'pandaga']],
  ['nature', ['tree', 'river', 'mountain', 'sea', 'beach', 'garden', 'dog', 'cat', 'bird', 'flower', 'nature', 'farm', 'fields']],
  ['health-sleep', ['sleep', 'slept', 'headache', 'fever', 'health', 'gym', 'exercise', 'walking', 'nidra', 'tired body']],
  ['work-money', ['salary', 'money', 'job search', 'interview call', 'company', 'office', 'work pressure', 'dabbulu']],
  ['hobbies', ['hobby', 'drawing', 'dancing', 'singing', 'reading', 'photography', 'cooking', 'gardening', 'chess']],
  ['childhood', ['childhood', 'when i was small', 'chinna vayasu', 'school days', 'old days']],
  ['routine', ['morning', 'woke up', 'daily routine', 'evening walk', 'today i', 'yesterday i', 'ninna', 'eroju nenu']],
];

export function detectTopic(raw: string): ChatTopic {
  const t = ` ${(raw || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ')} `;
  for (const [topic, words] of TOPIC_WORDS) {
    if (words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}`))) return topic;
  }
  return null;
}

const ANSWER_MARKERS = /\b(project|built|developed|implemented|using|react|python|java|javascript|database|api|firebase|backend|frontend|experience|skills|company|team lead|deployed|github|algorithm|function|code|software|application i|my role|responsibilities)\b/i;

/** Is this normal conversation (not a scored interview answer)? Broad by
 *  meaning: questions to Ananya, daily-life topics, feelings, preferences.
 *  Technical/project answer language is never stolen from scoring. */
export function looksLikeChat(raw: string): boolean {
  const text = (raw || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 18) return false;
  if (/\bananya\b/i.test(text)) return true;
  if (ANSWER_MARKERS.test(text)) return false;
  if (/\b(you|your)\b/i.test(text)
    && (words.length <= 9 || /\b(do|can|are|will|what|how|why|did|have)\b/i.test(text))) return true;
  if (detectTopic(text)) return true;
  if (/\b(i like|i love|i hate|my favourite|my favorite|i am from|i feel|i went|yesterday|today i|naaku|nenu|meeru)\b/i.test(text)) return true;
  if (/^(avuna|nijama|really|oh|wow|inka cheppu|tell me more|and then|tarvata|enti|emiti|enduku|why|how come)[\s!?.]*$/i.test(text)) return true;
  if (/\b(do you think|what do you think|your opinion|your favourite|your favorite|advice|suggestion|should i|can i ask)\b/i.test(text)) return true;
  return false;
}

interface TopicReply { en: string[]; te: string[] }
const TOPIC_REPLIES: Record<Exclude<ChatTopic, null>, TopicReply> = {
  weather: {
    en: ['Weather changes our whole mood, right? A pleasant day makes practice feel easy.',
      'I like hearing about your place and its weather. It tells me where you come from.'],
    te: ['Varsham / weather mana mood ne marchestundi kada? Manchi roju unte practice kuda easy ga anipistundi.',
      'Mee oori weather gurinchi vinte bagundi. Mee place gurinchi telustundi.'],
  },
  home: {
    en: ['Home place is always special. People who remember their roots speak with real confidence.',
      'That sounds like a place close to your heart. Interviewers also like hearing such honest roots.'],
    te: ['Mana ooru eppudu special ye. Roots gurthupettukune vallu confidence tho matladataru.',
      'Adi mee manasuki daggara place la undi. Interview lo kuda ilanti nijayithi baguntundi.'],
  },
  family: {
    en: ['Family support is a big strength. Their belief in you will show in your answers.',
      'That is sweet. Behind every confident student, there is usually a family quietly supporting.'],
    te: ['Family support chala pedda strength. Valla nammakam mee answers lo kanipistundi.',
      'Chala sweet. Confidence unna prathi student venaka family support untundi.'],
  },
  food: {
    en: ['Ha ha, food talk always makes me smile. Good food, good energy, good interview.',
      'Now I understand your taste a little better. Eating well before an interview is my honest advice.'],
    te: ['Ha ha, food gurinchi matladithe navvu vastundi. Manchi food, manchi energy, manchi interview.',
      'Mee taste konchem artham ayindi. Interview mundu baaga tinandi, adi naa honest advice.'],
  },
  travel: {
    en: ['Travel teaches us a lot about people and places. Such experiences make answers interesting.',
      'Nice, journeys give us stories. A small real story in an interview is always memorable.'],
    te: ['Travel valla manushulu, places gurinchi chala telustundi. Ilanti experiences answers ni interesting chestayi.',
      'Bagundi, prayanalu manaki kathalu istayi. Interview lo chinna nijamaina katha eppudu gurthuntundi.'],
  },
  'movies-music': {
    en: ['Movies and music relax the mind so well. A relaxed mind answers much better.',
      'I enjoy hearing what students watch and listen to. It shows your personality.'],
    te: ['Cinema, paatalu mind ni baaga relax chestayi. Relax aina mind answers baaga istundi.',
      'Students em chustaro, em vintaro telusukovadam naaku istam. Mee personality telustundi.'],
  },
  sports: {
    en: ['Sports teach teamwork and patience, both very useful in interviews and jobs.',
      'Match excitement is different only. That same energy, keep it in your answers.'],
    te: ['Sports teamwork, patience nerputayi. Rendu interview ki, job ki chala use avuthayi.',
      'Match excitement vere level. Ade energy mee answers lo kuda pettandi.'],
  },
  'college-study': {
    en: ['College days are where real learning and real friendships both happen. Use this time well.',
      'Study pressure is normal. Small daily revision beats last-day tension, always.'],
    te: ['College rojullo nijamaina learning, nijamaina friendships rendu jarugutayi. Ee time baaga use chesukondi.',
      'Chaduvu pressure normal ye. Roju konchem revision, last day tension kante eppudu better.'],
  },
  friends: {
    en: ['Good friends make this preparation journey lighter. Practise speaking with them also.',
      'Friends who support our goals are precious. Keep such people close.'],
    te: ['Manchi friends unte preparation journey light ga untundi. Valla tho kuda matladi practice cheyandi.',
      'Mana goals ni support chese friends chala precious. Alanti vallani daggara pettukondi.'],
  },
  festival: {
    en: ['Festivals bring family, food and happiness together. Those memories give us strength.',
      'Celebration days recharge us fully. After that, preparation feels fresh again.'],
    te: ['Pandagalu family ni, food ni, happiness ni kaluputayi. Aa memories manaki strength istayi.',
      'Pandaga rojulu manalni full recharge chestayi. Tarvata preparation fresh ga anipistundi.'],
  },
  nature: {
    en: ['Nature calms the mind like nothing else. A few quiet minutes help before any interview.',
      'That sounds peaceful. Peaceful mind, clear answers — that is the connection.'],
    te: ['Nature mind ni chala calm chestundi. Interview mundu konchem prashanthatha chala help chestundi.',
      'Chala prashantham ga undi. Prashanthamaina mind, clear answers — ade connection.'],
  },
  'health-sleep': {
    en: ['Health first, always. Good sleep itself improves memory and confidence.',
      'Take care of your body also, not only books. A fresh body supports a fresh mind.'],
    te: ['Health first, eppudu. Manchi nidra memory ni, confidence ni penchutundi.',
      'Books matrame kadu, body ni kuda chusukondi. Fresh body, fresh mind ni support chestundi.'],
  },
  'work-money': {
    en: ['I understand this pressure. Step by step preparation is how students come out of it.',
      'Money and job worries are real for many students. You are not alone in this, and practice helps.'],
    te: ['Ee pressure naaku artham avuthundi. Step by step preparation tho ne students bayataki vastaru.',
      'Dabbulu, job tension chala mandi students ki untundi. Meeru okkare kadu, practice help chestundi.'],
  },
  hobbies: {
    en: ['Hobbies show your real personality. Interviewers remember such honest interests.',
      'That is a lovely interest. It keeps your mind fresh between study hours.'],
    te: ['Hobbies mee nijamaina personality chupistayi. Interviewers ilanti honest interests gurthupettukuntaru.',
      'Chala manchi interest. Chaduvu madhyalo mind ni fresh ga unchutundi.'],
  },
  childhood: {
    en: ['Childhood memories are precious. They remind us how far we have already come.',
      'Those small days shaped who you are today. That journey itself is your strength.'],
    te: ['Chinna vayasu memories chala precious. Manam entha dooram vachamo gurthu chestayi.',
      'Aa chinna rojule meeku ee roju roopam ichayi. Aa journey ye mee strength.'],
  },
  routine: {
    en: ['Daily routine sounds simple, but it quietly builds discipline. That discipline wins interviews.',
      'I like hearing your day. Small daily habits decide big results.'],
    te: ['Daily routine simple ga anipistundi, kaani discipline ni silent ga build chestundi. Ade discipline interview gelipistundi.',
      'Mee roju gurinchi vinte bagundi. Chinna daily habits pedda results decide chestayi.'],
  },
};

export interface GeneralChatContext {
  question?: string;
  candidateName?: string;
  memory?: AnanyaMemory;
  turn?: number;
}

export interface GeneralChatResult {
  reply: string;
  category: string;
  variant: number;
  topic: ChatTopic;
  style: LanguageStyle;
}

/** Compose a natural reply to any common daily conversation, in the user's
 *  language style, with their name and remembered preferences. Returns null
 *  only when it looks like a scored interview answer. */
export function generalChatReply(raw: string, ctx: GeneralChatContext): GeneralChatResult | null {
  const text = (raw || '').trim();
  if (!text || !looksLikeChat(text)) return null;
  // candidateName/callName arrive already resolved to the spoken name.
  const rawName = (ctx.candidateName || ctx.memory?.callName || '').trim();
  const name = rawName && !rawName.includes('@') && !/\d/.test(rawName)
    && !/^(learner|student|user|candidate|guest)$/i.test(rawName)
    ? rawName.split(/\s+/)[0] : '';
  const style = replyLanguageStyle(text, ctx.memory);
  const turn = ctx.turn || 0;
  const back = ctx.question
    ? (style === 'telugish'
      ? ` Sare, mana interview ki vaddam. ${ctx.question}`
      : ` Now, back to your interview. ${ctx.question}`)
    : (style === 'telugish' ? ' Sare, mana interview continue cheddam.' : ' Shall we continue with the interview?');
  const hi = name ? `, ${name}` : '';

  // Remembered-preference recall.
  if (/what do you remember|remember about me|naa gurinchi|na gurinchi|em telusu naa/i.test(text)) {
    const facts: string[] = [];
    if (name) facts.push(style === 'telugish' ? `mee peru ${name}` : `your name is ${name}`);
    if (ctx.memory?.fromPlace) facts.push(style === 'telugish'
      ? `meeru ${ctx.memory.fromPlace} nunchi` : `you are from ${ctx.memory.fromPlace}`);
    if (ctx.memory?.likes?.length) facts.push(style === 'telugish'
      ? `meeku ${ctx.memory.likes[0]} istam` : `you like ${ctx.memory.likes[0]}`);
    const fav = Object.entries(ctx.memory?.favourite || {})[0];
    if (fav) facts.push(style === 'telugish'
      ? `mee favourite ${fav[0]} ${fav[1]}` : `your favourite ${fav[0]} is ${fav[1]}`);
    const body = facts.length
      ? (style === 'telugish'
        ? `Gurthundi${hi}. ${facts.join(', ')}. Inka matladukundam, inka telusukuntanu.`
        : `I remember${hi}. ${facts.join(', ')}. Keep talking with me, I will remember more.`)
      : (style === 'telugish'
        ? `Inka konchem matladandi${hi}, mee gurinchi telusukuni gurthupettukuntanu.`
        : `Talk with me a little more${hi}, I will learn and remember about you.`);
    return { reply: `${body}${back}`, category: 'recall', variant: 0, topic: null, style };
  }

  // "Do you like X?" — answer warmly about X itself.
  const likeQ = text.match(/do you like\s+([a-z][a-z ]{1,25})/i);
  if (likeQ) {
    const x = cleanFact(likeQ[1]);
    const variants = style === 'telugish'
      ? [`Avunu${hi}, ${x} ante naaku kuda istam. Meeru cheppina vidhanam vinte inka baganipinchindi.`,
         `${x} gurinchi meeru matladithe naaku kuda interest vastundi${hi}. Bagundi kada?`]
      : [`Yes${hi}, I like ${x} too. The way you speak about it makes it sound even nicer.`,
         `Talking about ${x} with you is interesting${hi}. It clearly matters to you.`];
    const variant = pickVariant(ctx.memory, 'do-you-like', variants.length, turn);
    return { reply: `${variants[variant]}${back}`, category: 'do-you-like',
      variant, topic: detectTopic(text), style };
  }

  if (/^(avuna|nijama|really|oh|wow)[\s!?.]*$/i.test(text)) {
    const variants = style === 'telugish'
      ? [`Avunu${hi}, nijame. Meeru free ga matladithe naaku chala santosham.`,
         `Nijame${hi}. Ilage matladukundam, interview kuda easy ga anipistundi.`]
      : [`Yes${hi}, really. I enjoy talking freely with you like this.`,
         `Truly${hi}. Talking like this makes the interview feel easy.`];
    const variant = pickVariant(ctx.memory, 'followup', variants.length, turn);
    return { reply: `${variants[variant]}${back}`, category: 'followup', variant, topic: null, style };
  }
  if (/^(inka cheppu|tell me more|and then|tarvata)[\s!?.]*$/i.test(text)) {
    const body = style === 'telugish'
      ? `Sare${hi}, inka cheptanu. Meeru roju konchem practice chesthe, confidence automatic ga perugutundi. Adi nenu chala mandi students lo chusanu.`
      : `Sure${hi}. If you practise a little every day, confidence grows automatically. I have seen this with many students.`;
    return { reply: `${body}${back}`, category: 'tell-more', variant: 0, topic: null, style };
  }
  if (/\b(what do you think|do you think|your opinion|should i|advice|suggestion)\b/i.test(text)) {
    const variants = style === 'telugish'
      ? [`Naa opinion${hi}, meeru simple ga, nijayithi ga matladandi. Interviewer ki ade nachutundi. Tondara padakandi.`,
         `Nenu cheppedi okkate${hi}: roju practice, simple words, confidence. Ade mee success ki dari.`]
      : [`My honest opinion${hi}: speak simply and honestly. Interviewers like that most. Do not rush.`,
         `One advice from me${hi}: daily practice, simple words, confidence. That is the path to success.`];
    const variant = pickVariant(ctx.memory, 'advice', variants.length, turn);
    return { reply: `${variants[variant]}${back}`, category: 'advice', variant, topic: null, style };
  }
  const topic = detectTopic(text);
  if (topic) {
    const variants = TOPIC_REPLIES[topic][style === 'telugish' ? 'te' : 'en'];
    const variant = pickVariant(ctx.memory, topic, variants.length, turn);
    const opener = name && turn % 2 === 0
      ? (style === 'telugish' ? `${name}, ` : `${name}, `) : '';
    const body = opener
      ? opener + variants[variant].charAt(0).toLowerCase() + variants[variant].slice(1)
      : variants[variant];
    return { reply: `${body}${back}`, category: topic, variant, topic, style };
  }

  // General reflective fallback: acknowledge their words, never generic silence.
  const variants = style === 'telugish'
    ? [`Artham ayindi${hi}, meeru cheppedi vintunte bagundi. Ilage free ga matladandi, nenu vintanu.`,
       `Avunu${hi}, ilanti vishayalu matladukunte manasuki daggara ga anipistundi. Cheppandi, inka emiti?`]
    : [`I understand${hi}, and I like hearing this from you. Speak freely like this, I am listening.`,
       `That is nice to hear${hi}. Talking openly like this makes our practice feel real.`];
  const variant = pickVariant(ctx.memory, 'general', variants.length, turn);
  return { reply: `${variants[variant]}${back}`, category: 'general', variant, topic: null, style };
}
