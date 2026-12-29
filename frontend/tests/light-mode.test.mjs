import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');

test('AI Interviewer lobby is light in light mode, dark only via dark: variants', () => {
  assert.doesNotMatch(page, /overflow-hidden rounded-3xl bg-white[^\"]*shadow-xl/); // no outer container, content on page bg
  assert.match(page, /<div className="text-slate-900 dark:text-zinc-100">/);
  assert.match(page, /from-indigo-100 via-sky-50 to-slate-200/);
  assert.match(page, /border-amber-300 bg-amber-50[^"]*text-amber-900/);
  assert.doesNotMatch(page, /rounded-3xl bg-zinc-950/);
});

test('professional light palette present, dark untouched marker', () => {
  assert.match(css, /Professional Light Mode/);
  assert.match(css, /html:not\(\.dark\) body/);
  assert.match(css, /--color-text-main: #0F172A/);
});

test('interviewer flow: resume -> questions -> score -> RL -> result links', async () => {
  const svc = await import('../src/services/aiInterviewer.ts');
  const profile = svc.extractResumeProfile('Python React RAG LLM project CampusRAG Tutor built with Python and React');
  assert.ok(profile.skills.includes('Python'));
  const qs = svc.buildInterview('ai-engineer', 'beginner', profile);
  assert.ok(qs.length >= 6);
  const strong = svc.scoreAnswer(qs[0], qs[0].keyPoints.flatMap(k => k.keywords).join(' ') + ' example practice project data model');
  assert.ok(strong.score >= 6, `strong score ${strong.score}`);
  assert.equal(svc.scoreAnswer(qs[0], 'cricket biryani movie').score, 0);
  const engine = new svc.AdaptiveEngine({ seed: 42, qTable: {} });
  const state = engine.stateFor(qs[0].topic, 9);
  const action = engine.chooseAction(state);
  engine.update(state, action, engine.rewardFor(9, 120));
  assert.ok(engine.orderRemaining(qs.slice(1), 1, action).length === qs.length - 1);
  const summary = svc.summarise(qs, qs.map(() => strong));
  assert.ok(summary.percent > 50);
  assert.ok(svc.courseForTopic(summary.weakTopics[0] || qs[0].topic).slug);
  assert.match(svc.extractPdfTextFromRaw('(Hello Python) Tj'), /Hello Python/);
});

test('camera and mic requested separately (mic-only laptops work)', () => {
  assert.match(page, /requestOne\('video'\)/);
  assert.match(page, /requestOne\('audio'\)/);
  assert.doesNotMatch(page, /video: wantVideo \?/);
});

test('Ananya voice: async voices, Indian female scoring, picker + test', () => {
  assert.match(page, /voiceschanged/);
  assert.match(page, /loadVoices/);
  assert.match(page, /pickAnanyaVoice/);
  assert.match(page, /heera\|veena\|priya/i);
  assert.match(page, /utter\.pitch = isFemale \? 1\.05 : 1\.25/);
  assert.match(page, /Test voice/);
  assert.match(page, /Choose Ananya voice/);
  assert.match(page, /kaizenq-ananya-voice/);
  // /male/ must not match "female"
  assert.doesNotMatch(page, /maleName = \/male\|/);
});
