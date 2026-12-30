import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const { scoreAnswer, extractResumeProfile, buildInterview, AdaptiveEngine } =
  await import('../src/services/aiInterviewer.ts');
const { courseMatchesQuery } = await import('../src/services/courseSearch.ts');

const ragQ = buildInterview('ai-engineer', 'beginner', { skills: [], projects: [] })
  .find((q) => q.topic === 'RAG');

test('scoring: negation does not score the point', () => {
  const s = scoreAnswer(ragQ, 'RAG does not search documents and never uses context. It is not accurate.');
  assert.ok(s.score <= 3, `score ${s.score}`);
});

test('scoring: keyword stuffing is capped, real answer scores high', () => {
  const stuffed = scoreAnswer(ragQ, 'search document context generate answer llm accurate source, search document context generate answer llm accurate source, search document context');
  assert.ok(stuffed.score <= 4, `stuffed ${stuffed.score}`);
  const real = scoreAnswer(ragQ, 'RAG first searches our documents for relevant parts, then the LLM generates an answer using that context, so answers stay accurate with sources.');
  assert.ok(real.score >= 8, `real ${real.score}`);
  assert.equal(scoreAnswer(ragQ, 'RAG searches documents, LLM answers with context, accurate with source.').score,
    scoreAnswer(ragQ, 'RAG searches documents, LLM answers with context, accurate with source.').score);
});

test('hint/explain never leak answer definitions', () => {
  for (const q of buildInterview('ai-engineer', 'advanced', { skills: ['React'], projects: [] })) {
    assert.doesNotMatch(q.explain + q.hint, /search first|next word|turns words into numbers|memorises/i, q.topic);
  }
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.doesNotMatch(page, /explain: `The interviewer wants one more point/);
  assert.doesNotMatch(page, /missingPoint\.toLowerCase\(\)/);
});

test('resume parser: no false skills from ambiguous words or negation', () => {
  const p = extractResumeProfile('I express ideas in spring. We render pages. No experience in Python. Not familiar with Docker. Skills: JavaScript, React, Node.js');
  assert.ok(!p.skills.includes('Express'), p.skills.join(','));
  assert.ok(!p.skills.includes('Spring Boot'));
  assert.ok(!p.skills.includes('Render'));
  assert.ok(!p.skills.includes('Python'));
  assert.ok(!p.skills.includes('Docker'));
  assert.ok(p.skills.includes('JavaScript') && p.skills.includes('React') && p.skills.includes('Node.js'));
  const javaOnly = extractResumeProfile('Skills: Java');
  assert.ok(javaOnly.skills.includes('Java') && !javaOnly.skills.includes('JavaScript'));
});

test('RL deterministic per seed, reward ignores length padding', () => {
  const a = new AdaptiveEngine({ seed: 123 }); const b = new AdaptiveEngine({ seed: 123 });
  const seqA = Array.from({ length: 8 }, () => a.chooseAction('rag|mid'));
  const seqB = Array.from({ length: 8 }, () => b.chooseAction('rag|mid'));
  assert.deepEqual(seqA, seqB);
  assert.equal(a.rewardFor(8, 10), a.rewardFor(8, 5000));
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.match(page, /kaizenq_interviewer_qtable_\$\{memoryUserKey\}/);
  assert.doesNotMatch(page, /seed: Date\.now/);
});

test('course search typo tolerance', () => {
  const course = { title: 'Python through OOPs', skills: ['Python'], tags: [] };
  assert.ok(courseMatchesQuery(course, 'pythn oops'));
  assert.ok(courseMatchesQuery({ title: 'Generative AI', skills: [] }, 'genrative ai'));
  assert.ok(!courseMatchesQuery(course, 'zxqw vbnm'));
});

test('no invented ratings/reviews', () => {
  assert.doesNotMatch(read('../src/services/courseNormalizer.ts'), /rating.*5\.0|ratingCount.*\|\| 10/);
  assert.doesNotMatch(read('../src/contexts/CourseContext.tsx'), /: 5\.0|: 100\)/);
});

test('tutor hello fast path + timeouts', () => {
  const svc = read('../src/services/aiTutorService.ts');
  assert.match(svc, /localGreeting/);
  assert.match(svc, /context-timeout/);
  assert.match(svc, /resolve\(undefined\), 800/);
  const main = read('../../ai-python/main.py');
  assert.ok(main.indexOf('human = human_reply') < main.indexOf('user = verify_token'));
});

test('privacy wording truthful, resume size/DOCX, voice/camera fallback', () => {
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.doesNotMatch(page, /nothing is recorded or uploaded/);
  assert.match(page, /max 5 MB/);
  assert.match(page, /Word files are not supported/);
  assert.match(read('../src/pages/AiInterviewerLandingPage.tsx'), /browser speech service/);
  assert.match(read('../src/services/azureVoice.ts'), /abort\(\), 4000/);
  assert.match(read('../src/services/mediaPermissions.ts'), /device timeout/);
});

test('chat cannot steal a rubric-matching short answer', () => {
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.match(page, /scoreAnswer\(current, typed\)\.matched\.length === 0/);
  assert.doesNotMatch(read('../src/services/ananyaLlm.ts'), /i love\|nice\|good/);
});

test('soft-404 noindex + search URL sync', () => {
  assert.match(read('../src/pages/NotFound.tsx'), /noindex, nofollow/);
  assert.match(read('../src/pages/courses/CourseView.tsx'), /Course Not Found \| KaizenQ/);
  assert.match(read('../src/pages/courses/CoursesList.tsx'), /next\.set\('q', e\.target\.value\)/);
});
