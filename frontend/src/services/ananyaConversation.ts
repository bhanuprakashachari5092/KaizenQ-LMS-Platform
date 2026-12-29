// Normal-conversation layer for Ananya (KaizenQ AI Interviewer).
// Pure + local: no audio is recorded or uploaded by this code. The browser's
// SpeechRecognition turns speech into text on the device/browser service;
// here we only decide whether a short utterance is conversation (hello,
// repeat, explain…) or a real interview answer that must be scored.

export type ConversationIntent =
  | 'greeting' | 'how-are-you' | 'can-you-hear' | 'repeat' | 'explain'
  | 'slower' | 'dont-understand' | 'ready' | 'thanks' | 'bye'
  | 'nervous' | 'give-minute' | 'voice-nice' | 'where-from' | 'sorry' | 'okay' | null;

const clean = (text: string) =>
  ` ${text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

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

export interface ConversationContext {
  question?: string;
  explain?: string;
  hint?: string;
  questionNumber?: number;
  totalQuestions?: number;
  candidateName?: string;
}

/** Ananya's spoken reply for a conversational intent, returning to the question. */
export function conversationReply(intent: Exclude<ConversationIntent, null>, ctx: ConversationContext): string {
  const back = ctx.question
    ? ` Let us continue. ${ctx.question}`
    : ' Let us continue with the interview.';
  switch (intent) {
    case 'greeting': {
      const parts = (ctx.candidateName || '').trim().split(/\s+/).filter(Boolean);
      const first = parts.length >= 3 ? parts[1] : parts[0];
      return first
        ? `Hi ${first}, how are you? I am Ananya, nice to talk with you. Please relax and speak freely.${back}`
        : `Hi, how are you? I am Ananya, nice to talk with you. Please relax and speak freely.${back}`;
    }
    case 'how-are-you':
      return `I am doing well, thank you for asking. I hope you are comfortable.${back}`;
    case 'can-you-hear':
      return `Yes, I can hear you clearly. Please go ahead with your answer.${back}`;
    case 'repeat':
      return ctx.question ? `Of course. ${ctx.question}` : 'Of course. Let us continue.';
    case 'explain':
    case 'dont-understand':
      return `No problem, let me explain simply. ${ctx.explain || 'Answer from your own experience, in simple words.'}${ctx.hint ? ` Hint: ${ctx.hint}` : ''}${back}`;
    case 'slower':
      return `Of course, I will speak slowly now.${back}`;
    case 'ready':
      return `Great, let us begin.${back}`;
    case 'thanks':
      return `You are most welcome.${back}`;
    case 'nervous':
      return `It is completely okay to feel nervous. Take a slow breath. There is no hurry, and simple words are enough.${back}`;
    case 'give-minute':
      return `Of course, take your time. I will wait here. When you are ready, just start speaking.${back}`;
    case 'voice-nice':
      return `Thank you, that is very kind of you. Let us make your answers sound just as confident.${back}`;
    case 'where-from':
      return `I am Ananya, your KaizenQ AI interviewer. I am here to practise with you like a real interviewer, and to help you improve.${back}`;
    case 'sorry':
      return `Please do not worry, no need to say sorry. Mistakes are part of practice.${back}`;
    case 'okay':
      return `Good.${back}`;
    case 'bye':
      return 'Goodbye, and all the best for your preparation. You can tap End to see your result, or keep answering if you wish to continue.';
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
  const _parts = (ctx.candidateName || '').trim().split(/\s+/).filter(Boolean); const name = _parts.length >= 3 ? _parts[1] : _parts[0];
  const back = ctx.question
    ? pick([
        ` Shall we continue? ${ctx.question}`,
        ` Now, back to your interview. ${ctx.question}`,
        ` Okay, let us continue together. ${ctx.question}`,
      ], turn)
    : ' Shall we continue with the interview?';
  const say = (options: string[]) => `${pick(options, turn)}${back}`;

  if (has('what is your name', 'your name', 'who are you', 'nee peru enti', 'mee peru enti'))
    return say([`I am Ananya, your KaizenQ interviewer. Nice to talk with you${name ? `, ${name}` : ''}.`,
      'My name is Ananya. I am here to practise interviews with you, like a friendly senior.']);
  if (has('tell me about yourself', 'about yourself', 'introduce yourself'))
    return say(['I am Ananya from KaizenQ. I help students practise interviews, speak confidently, and improve step by step. I am friendly, so please talk freely with me.']);
  if (has('bagunnava', 'bagunnara', 'ela unnav', 'ela unnaru', 'how are you doing', 'how is your day', 'how was your day'))
    return say(['Nenu bagunnanu, thank you for asking. Meeru ela unnaru? Relax ga undandi.',
      'I am doing very well, thank you. Talking with students like you makes my day good.']);
  if (has('em chestunnav', 'em chestunnaru', 'what are you doing', 'what do you do'))
    return say(['I am talking with you and helping you practise your interview. That is my favourite work.',
      'Right now, I am listening to you carefully, like a real interviewer.']);
  if (has('tinnava', 'tinnara', 'did you eat', 'have you eaten', 'lunch ayyinda', 'breakfast ayyinda'))
    return say(['Ha ha, I am an AI interviewer, so I do not eat. But you please eat well before interviews, energy is important. Meeru tinnara?',
      'I do not need food, but thank you for caring. Did you have your food properly today?']);
  if (has('i am hungry', 'hungry', 'aakali', 'akali'))
    return say(['Oh, please have some water and eat something after our practice. A fresh mind answers much better.']);
  if (has('i am tired', 'tired', 'alasipoya', 'sleepy', 'i want to sleep'))
    return say(['I understand, practice can feel tiring. Take a deep breath and relax your shoulders. We will go slowly, no pressure.']);
  if (has('i am happy', 'very happy', 'i am fine', 'i am good', 'bagunnanu', 'super', 'great', 'awesome', 'wonderful'))
    return say(['That is lovely to hear. Keep this same positive energy in your answers, interviewers like it.',
      'Very good. Your confidence is showing. Let us use this energy well.']);
  if (has('i am sad', 'feeling sad', 'bad day', 'i failed', 'no job', 'job ledu', 'worried', 'i am worried', 'stress', 'tension ga undi'))
    return say(['I am sorry you are feeling like this. Please do not lose hope. Small daily practice really changes results, and I am here with you.',
      'It is okay, every student feels this sometimes. We will improve one answer at a time, together.']);
  if (has('tell me a joke', 'joke cheppu', 'make me laugh', 'funny'))
    return say(['Okay, one small joke. Why did the computer go to the doctor? Because it had a virus. Now smile, and let us continue.']);
  if (has('sing a song', 'song paadu', 'paata paadu', 'can you sing'))
    return say(['Ha ha, singing is not my strong point. But I can speak with you nicely and help you shine in interviews.']);
  if (has('you are beautiful', 'you look nice', 'you are sweet', 'you are kind', 'you are good', 'nice talking', 'i like you', 'i like talking'))
    return say(['Thank you so much, that is very sweet of you. I also enjoy talking with you.',
      'That made me smile, thank you. Let us make your interview answers equally impressive.']);
  if (has('where is kaizenq', 'what is kaizenq', 'about kaizenq'))
    return say(['KaizenQ is your learning platform for courses, practice and interview preparation. I am its AI interviewer, here to help you.']);
  if (has('how old are you', 'your age', 'nee age enti'))
    return say(['Ha ha, I do not have an age like humans. I am Ananya, always ready to practise with you.']);
  if (has('do you speak telugu', 'telugu vacha', 'telugu matladava', 'speak telugu'))
    return say(['Konchem Telugu artham avuthundi, but interview practice English lo cheddam, okay na? Simple English is enough.']);
  if (has('i dont know english', "i don't know english", 'english radu', 'english kastam', 'my english is weak', 'english weak'))
    return say(['No problem at all. Speak in simple small sentences. Grammar perfection is not needed, clear meaning is important. I will support you.']);
  if (has('will i get a job', 'job vastunda', 'can i get job', 'will i pass', 'pass avuthaana'))
    return say(['I cannot promise, but honest practice like this truly improves your chances. Keep learning daily and apply confidently.']);
  if (has('what time is it', 'time enti', 'what is the time'))
    return say(['Time is precious, so let us use our practice time well.']);
  if (has('good night', 'goodnight'))
    return say(['Good night, take good rest. A fresh mind tomorrow will answer even better.']);
  if (has('see you tomorrow', 'repu kaluddam', 'tomorrow'))
    return say(['Sure, we can practise again tomorrow. Daily practice makes a big difference.']);
  if (has('are you married', 'married', 'your family', 'where is your home', 'your house'))
    return say(['Ha ha, I am an AI interviewer from KaizenQ, so those things do not apply to me. But I am fully here for your practice.']);
  if (has('i love you', 'love you'))
    return say(['That is sweet, thank you. Let us keep our focus on your bright career and this interview.']);
  if (has('who made you', 'who created you', 'evaru chesaru'))
    return say(['The KaizenQ team created me to help students like you practise interviews confidently.']);
  if (has('can we talk', 'talk to me', 'matladava', 'matladandi', 'just talk', 'chat with me'))
    return say(['Of course, I am happy to talk with you. Tell me, how is your preparation going these days?']);
  if (has('my preparation is good', 'preparation bagundi', 'preparing well', 'studying'))
    return say(['Very good. Regular preparation plus speaking practice is the best combination.']);
  if (has('no preparation', 'preparation ledu', 'not prepared'))
    return say(['That is okay, starting today itself is progress. Answer from what you know, in simple words.']);
  return null;
}
