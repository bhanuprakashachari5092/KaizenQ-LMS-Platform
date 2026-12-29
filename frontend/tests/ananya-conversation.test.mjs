import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {
  detectConversationIntent, conversationReply, recognitionErrorMessage, appendTranscript,
} = await import('../src/services/ananyaConversation.ts');

const ctx = { question: 'What was your main work there?', explain: 'Tell your daily work.', hint: 'Give one example.' };

test('hello Ananya is conversation, reply returns to question', () => {
  assert.equal(detectConversationIntent('hello Ananya'), 'greeting');
  const r = conversationReply('greeting', ctx);
  assert.ok(r.includes('how are you'));
  assert.ok(r.includes(ctx.question));
});

test('friendly regular conversation intents', () => {
  assert.equal(detectConversationIntent('how are you'), 'how-are-you');
  assert.equal(detectConversationIntent('I am nervous'), 'nervous');
  assert.equal(detectConversationIntent('give me a minute'), 'give-minute');
  assert.equal(detectConversationIntent('can you hear me'), 'can-you-hear');
  assert.equal(detectConversationIntent('your voice is nice'), 'voice-nice');
  assert.equal(detectConversationIntent('where are you from'), 'where-from');
  assert.equal(detectConversationIntent('sorry'), 'sorry');
  assert.equal(detectConversationIntent('okay'), 'okay');
  assert.equal(detectConversationIntent('thank you'), 'thanks');
  assert.equal(detectConversationIntent('bye'), 'bye');
  for (const i of ['nervous', 'give-minute', 'voice-nice', 'where-from', 'sorry']) {
    assert.ok(conversationReply(i, ctx).includes(ctx.question), i);
  }
});

test('repeat explain slower ready dont-understand', () => {
  assert.equal(detectConversationIntent('repeat the question'), 'repeat');
  assert.equal(detectConversationIntent('explain please'), 'explain');
  assert.equal(detectConversationIntent("I don't understand"), 'dont-understand');
  assert.equal(detectConversationIntent('speak slowly'), 'slower');
  assert.equal(detectConversationIntent('I am ready'), 'ready');
  assert.ok(conversationReply('explain', ctx).includes('Tell your daily work'));
  assert.ok(conversationReply('repeat', ctx).includes(ctx.question));
});

test('real answers are not stolen as chat', () => {
  assert.equal(detectConversationIntent(
    'Hello, in my project I built a RAG system using Python and Firebase for students'), null);
  assert.equal(detectConversationIntent(
    'My main work was building KaizenQ LMS with React, Node and AI features for learners'), null);
  assert.equal(detectConversationIntent(''), null);
});

test('recognition errors give exact guidance', () => {
  assert.equal(recognitionErrorMessage('not-allowed').fatal, true);
  assert.ok(recognitionErrorMessage('not-allowed').message.includes('Permissions'));
  assert.equal(recognitionErrorMessage('audio-capture').fatal, true);
  assert.equal(recognitionErrorMessage('no-speech').fatal, false);
  assert.equal(recognitionErrorMessage('network').fatal, false);
});

test('transcript append without duplication', () => {
  assert.equal(appendTranscript('', 'hello world'), 'hello world');
  assert.equal(appendTranscript('I built', 'a RAG app'), 'I built a RAG app');
  assert.equal(appendTranscript('I built a RAG app', 'a RAG app'), 'I built a RAG app');
});

test('page wiring: auto-listen, talk button, mic release, chat not scored', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('Talk to Ananya'));
  assert.ok(s.includes('autoListenRef'));
  assert.ok(s.includes('suspendMicTrack'));
  assert.ok(s.includes('detectConversationIntent(chatText)'));
  assert.ok(s.includes("rec.lang = 'en-IN'"));
  assert.ok(s.includes('rec.interimResults = true'));
  assert.ok(s.includes('Chat is not scored'));
  assert.ok(!s.includes('Answer by Voice'));
});

const { buildAnanyaPrompt, safeAnanyaReply, tryAnanyaLlmReply, isGeneralChat } =
  await import('../src/services/ananyaLlm.ts');

test('LLM prompt guards: no answering, no rubric, return to question', () => {
  const p = buildAnanyaPrompt('I am nervous', ctx.question, [{ role: 'candidate', text: 'hello' }]);
  assert.ok(p.includes('Do NOT answer the interview question'));
  assert.ok(p.includes('Do NOT give hints, key points, scores or rubric'));
  assert.ok(p.includes(ctx.question));
});

test('LLM success reply used and returns to question', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ answer: 'That is okay, take a breath. You are doing fine.' }) });
  const r = await tryAnanyaLlmReply('I am nervous', ctx.question, [], { fetchFn, baseUrl: 'https://x' });
  assert.ok(r.includes('take a breath'));
  assert.ok(r.includes(ctx.question));
});

test('LLM fallback on not-found, unsafe, error and timeout', async () => {
  const notFound = async () => ({ ok: true, json: async () => ({ answer: 'Ee topic mana course data lo clear ga dorakaledu.' }) });
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: notFound, baseUrl: 'https://x' }), null);
  assert.equal(safeAnanyaReply('The correct answer is React and Firebase.', ctx.question), null);
  const boom = async () => { throw new Error('offline'); };
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: boom, baseUrl: 'https://x' }), null);
  const slow = (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: slow, baseUrl: 'https://x', timeoutMs: 20 }), null);
});

test('general chat detection does not steal answers', () => {
  assert.equal(isGeneralChat('what is your name'), true);
  assert.equal(isGeneralChat('tell me about yourself'), true);
  assert.equal(isGeneralChat('My main work was building KaizenQ LMS with React and Firebase'), false);
});

const { dailyChatReply } = await import('../src/services/ananyaConversation.ts');
test('daily conversation answered naturally, returns to question', () => {
  for (const said of ['what is your name','bagunnava','em chestunnav','tinnava','I am tired',
    'tell me a joke','you are sweet','english radu','job vastunda','can we talk','who made you']) {
    const r = dailyChatReply(said, ctx, 1);
    assert.ok(r && r.includes(ctx.question), said);
  }
  assert.ok(dailyChatReply('what is your name', ctx, 0).includes('Ananya'));
  assert.equal(dailyChatReply('My main work was building KaizenQ LMS with React and Firebase for students', ctx, 0), null);
  assert.notEqual(dailyChatReply('bagunnava', ctx, 0), dailyChatReply('bagunnava', ctx, 1));
});
test('page: instant local reply, alternatives, barge-in', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('dailyChatReply(transcript'));
  assert.ok(s.includes('maxAlternatives = 3'));
  assert.ok(s.includes('Barge-in'));
  assert.ok(s.includes('timeoutMs: 3000'));
});
test('greeting uses candidate name like a human', () => {
  const r = conversationReply('greeting', { ...ctx, candidateName: 'Sarabu Manoj Kumar' });
  assert.ok(r.startsWith('Hi Manoj, how are you?'));
});
