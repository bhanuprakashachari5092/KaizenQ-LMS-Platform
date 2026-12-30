import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const {
  conversationReply, dailyChatReply, detectConversationIntent,
  warmAnswerAck, warmBoundaryReply, warmEncouragement,
} = await import('../src/services/ananyaConversation.ts');
const { generalChatReply, emptyMemory } =
  await import('../src/services/ananyaGeneral.ts');
const page = readFileSync(
  new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');

test('close friendly lovely greeting uses own name, Telugish mirrors', () => {
  const en = conversationReply('greeting', {
    candidateName: 'Priya', languageStyle: 'english', question: 'What is RAG?',
  });
  assert.match(en, /Hi Priya/);
  assert.match(en, /lovely to talk with you/);
  assert.match(en, /close friend/);
  assert.match(en, /What is RAG\?/);
  const te = conversationReply('greeting', {
    candidateName: 'Manoj', languageStyle: 'telugish', question: 'What is RAG?',
  });
  assert.match(te, /Hi Manoj/);
  assert.match(te, /chala santosham/);
  assert.match(te, /close friend laga/);
  assert.match(te, /mana interview continue cheddam/);
  // No name known -> no invented/default name.
  const anon = conversationReply('greeting', { languageStyle: 'english' });
  assert.doesNotMatch(anon, /Manoj|Priya/);
});

test('encouragement by name, deterministic, never a score or hint', () => {
  for (const style of ['english', 'telugish']) {
    for (let turn = 0; turn < 4; turn++) {
      const a = warmEncouragement('Manoj', style, turn);
      assert.equal(a, warmEncouragement('Manoj', style, turn));
      assert.match(a, /Manoj/);
      assert.doesNotMatch(a, /score|out of 10|percent|hint|missing/i);
    }
  }
  assert.match(warmEncouragement('Manoj', 'telugish', 0), /baaga try/);
  assert.match(warmEncouragement('Priya', 'english', 0), /doing well, Priya/);
});

test('answer ack is warm, named, Telugish-mirrored, no per-question evaluation', () => {
  const en = warmAnswerAck('Priya', 'english', 1, 'next');
  assert.match(en, /Thank you, Priya/);
  assert.match(en, /listened to you carefully/);
  assert.match(en, /next question/);
  assert.doesNotMatch(en, /score|out of 10/);
  const te = warmAnswerAck('Manoj', 'telugish', 1, 'followup');
  assert.match(te, /Thank you, Manoj/);
  assert.match(te, /baaga vinnanu/);
  assert.match(te, /follow-up question/);
  assert.doesNotMatch(te, /score|out of 10/);
});

test('professional boundary: romantic/contact requests redirected kindly', () => {
  for (const phrase of ['i love you', 'marry me', 'be my girlfriend',
    'your phone number', 'nee number ivvu']) {
    assert.equal(detectConversationIntent(phrase), 'personal-boundary', phrase);
  }
  const en = conversationReply('personal-boundary', {
    candidateName: 'Manoj', languageStyle: 'english', question: 'What is RAG?',
  });
  assert.match(en, /Thank you, Manoj/);
  assert.match(en, /sweetly/);
  assert.match(en, /friendly and professional/);
  assert.match(en, /career growth/);
  assert.match(en, /What is RAG\?/);
  assert.doesNotMatch(en, /I love you too|my number is/);
  const te = warmBoundaryReply('Manoj', 'telugish');
  assert.match(te, /professional ga, friendly ga/);
  assert.match(te, /career growth/);
  const daily = dailyChatReply('i love you', {
    candidateName: 'Manoj', languageStyle: 'english', question: 'What is RAG?',
  }, 0);
  assert.match(daily, /friendly and professional/);
  const general = generalChatReply('i love you ananya', {
    candidateName: 'Manoj', memory: emptyMemory(), question: 'What is RAG?', turn: 0,
  });
  assert.equal(general.category, 'personal-boundary');
  assert.match(general.reply, /friendly and professional/);
});

test('nervous/sorry/ready replies warm and named in both styles', () => {
  assert.match(conversationReply('nervous', {
    candidateName: 'Manoj', languageStyle: 'telugish',
  }), /normal ye, Manoj/);
  assert.match(conversationReply('sorry', {
    candidateName: 'Priya', languageStyle: 'english',
  }), /do not worry, Priya/);
  assert.match(conversationReply('ready', {
    candidateName: 'Manoj', languageStyle: 'telugish',
  }), /Super, Manoj/);
  assert.match(conversationReply('bye', {
    candidateName: 'Priya', languageStyle: 'english',
  }), /lovely talking with you/);
});

test('page wires warmth into greeting, ack, follow-up and final only', () => {
  assert.match(page, /warmAnswerAck\(candidateName, memoryRef\.current\.languageStyle, index, 'next', \{ done: index \+ 1, total: questions\.length \}\)/);
  assert.match(page, /warmAnswerAck\(candidateName, memoryRef\.current\.languageStyle, index, 'followup'\)/);
  assert.match(page, /it is lovely to talk with you/);
  assert.match(page, /mee tho matladatam naaku chala santosham/);
  assert.match(page, /final evaluation from all your answers/);
  assert.doesNotMatch(page, /Your score for this answer/);
  assert.match(page, /languageStyle: style/);
});
