import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { warmAnswerAck } = await import('../src/services/ananyaConversation.ts');
const { buildInterview } = await import('../src/services/aiInterviewer.ts');
const page = readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../src/pages/AiInterviewerLandingPage.tsx', import.meta.url), 'utf8');
const azure = readFileSync(new URL('../src/services/azureVoice.ts', import.meta.url), 'utf8');

test('acks are short, varied, encouraging, never a score', () => {
  const acks = [0, 1, 2, 3].map((t) => warmAnswerAck('Manoj', 'english', t, 'next'));
  assert.equal(new Set(acks).size, 4, 'no repetition across turns');
  for (const a of acks) {
    assert.match(a, /Manoj/);
    assert.doesNotMatch(a, /score|out of 10|percent/i);
    assert.ok(a.split(/\s+/).length <= 16, `short ack: ${a}`);
  }
  assert.match(warmAnswerAck('Priya', 'english', 1, 'next'), /listened to you carefully/);
  assert.match(warmAnswerAck('Manoj', 'telugish', 1, 'followup'), /baaga vinnanu/);
});

test('milestones: halfway and last question keep momentum', () => {
  assert.match(warmAnswerAck('Manoj', 'english', 3, 'next', { done: 4, total: 8 }), /halfway done/i);
  assert.match(warmAnswerAck('Manoj', 'english', 6, 'next', { done: 7, total: 8 }), /last question/i);
  assert.match(warmAnswerAck('Manoj', 'telugish', 6, 'next', { done: 7, total: 8 }), /last question/);
});

test('resume skill theory questions vary their opener, still cite skill', () => {
  const qs = buildInterview('ai-engineer', 'advanced', {
    skills: ['RAG', 'LLM', 'Generative AI', 'Python', 'Machine Learning', 'SQL'],
    projects: ['KaizenQ LMS'],
    experience: [{ role: 'AI Engineer', company: 'Shaivika Groups', years: '2' }],
    education: [{ degree: 'B.Tech', institution: 'Siddharth Institute', year: '2027', expected: true }],
  });
  const skillQs = qs.filter((q) => q.source === 'skill');
  assert.ok(skillQs.length >= 4);
  const openers = skillQs.map((q) => q.question.split('.')[0]);
  assert.ok(new Set(openers).size >= 3, `varied openers: ${openers.join(' | ')}`);
  for (const q of skillQs) assert.match(q.question, new RegExp(q.resumeRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(new Set(qs.map((q) => q.id)).size, qs.length, 'no duplicate questions');
});

test('engaging flow: progress, short waits, lively voice', () => {
  assert.match(page, /done · .* to go/);
  assert.match(page, /Halfway there, keep going/);
  assert.match(page, /Last question — finish strong/);
  assert.match(page, /ANANYA_RATE = 0\.97/);
  assert.match(page, /ANANYA_SENTENCE_PAUSE_MS = 180/);
  assert.match(page, /\}, 350\); \/\/ short thinking pause/);
  assert.doesNotMatch(page, /\}, 900\);/);
  assert.match(azure, /controller\.abort\(\), 2000\)/);
});

test('free first interview attraction, honest, no fake payment', () => {
  for (const src of [page, landing]) {
    assert.match(src, /First interview free/);
    assert.match(src, /no card/i);
    assert.doesNotMatch(src, /₹\s?\d|Rs\.?\s?\d+\s*\/\s*month|pay now|checkout/i);
  }
  assert.match(page, /Start free interview/);
  assert.match(landing, /Start Free Interview/);
  assert.match(landing, /one final evaluation/i);
  assert.doesNotMatch(landing, /score for every answer|scores every answer/);
});
