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
}

/** Ananya's spoken reply for a conversational intent, returning to the question. */
export function conversationReply(intent: Exclude<ConversationIntent, null>, ctx: ConversationContext): string {
  const back = ctx.question
    ? ` Let us continue. ${ctx.question}`
    : ' Let us continue with the interview.';
  switch (intent) {
    case 'greeting':
      return `Hello! I am Ananya. I can hear you clearly. Please relax, and answer in your own simple words.${back}`;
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
