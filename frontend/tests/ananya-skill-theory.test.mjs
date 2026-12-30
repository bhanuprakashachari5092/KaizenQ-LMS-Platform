import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { buildInterview, extractResumeProfile, isResumeQuestionsCommand, resumeFollowUp, scoreAnswer } =
  await import('../src/services/aiInterviewer.ts');
const page = readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');

const resume = `SARABU MANOJ KUMAR
AI Engineer with 2 years of experience at Shaivika Groups, leading a 15-member team. Mentored 250+ students.
TECHNICAL SKILLS
Python, Java, JavaScript, TypeScript, React, Node.js, SQL, Firebase, Git, Generative AI, LLM, RAG, Data Structures, OOP, Agentic AI, Prompt Engineering, Next.js, Vercel, Supabase, Tailwind CSS, Vite, Postman
EXPERIENCE
Founder & AI Engineer — Shaivika Groups | 2024 – Present (2 years)
- Built production AI products
TOP 3 PROJECTS
KaizenQ LMS — Learning Platform with In-House LLM + RAG AI Tutor
CampusRAG Tutor — RAG-Powered AI Tutor SaaS
Kaizen Q Events — Event Platform
EDUCATION
B.Tech, Computer Science Engineering (AI & Data Science) — Siddharth Institute of Engineering and Technology, Puttur
Expected 2027
KEY ACHIEVEMENTS
- Finalist — UIDAI Data Science Hackathon, Nationwide (Government of India).`;

test('skill questions are technical theory from resume skills', () => {
  const profile = extractResumeProfile(resume);
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    const qs = buildInterview('ai-engineer', level, profile);
    const skillQs = qs.filter((x) => x.source === 'skill');
    assert.ok(skillQs.length >= Math.ceil(qs.length / 2), `${level}: ${skillQs.length}/${qs.length} skill theory`);
    for (const item of skillQs) {
      assert.match(item.question, new RegExp(`Your resume lists ${item.resumeRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
      assert.match(item.question, /what is|how|why|difference|explain/i, item.question);
      assert.doesNotMatch(item.question, /where exactly did you use/i);
      assert.match(item.explain, /definition|theory/i);
      assert.ok(item.keyPoints.length >= 3, item.question);
    }
  }
  const qs = buildInterview('ai-engineer', 'advanced', profile);
  const rag = qs.find((x) => x.resumeRef === 'RAG');
  assert.match(rag.question, /What is RAG\? How does it work step by step, and why/);
});

test('every extracted skill has a theory question, not generic filler', () => {
  const skills = ['JavaScript', 'Deep Learning', 'NumPy', 'Spring Boot', 'AWS', 'OOP', 'Excel',
    'Power BI', 'TensorFlow', 'PyTorch', 'scikit-learn', 'Express', 'Angular', 'Vue', 'Flutter',
    'Django', 'Flask', 'FastAPI', 'Agentic AI', 'Prompt Engineering', 'Hybrid Search', 'Next.js',
    'Vercel', 'Render', 'Supabase', 'Tailwind CSS', 'Vite', 'Postman'];
  for (const skill of skills) {
    const qs = buildInterview('ai-engineer', 'beginner', { skills: [skill], projects: [] });
    const item = qs.find((x) => x.resumeRef === skill);
    assert.ok(item, skill);
    assert.match(item.question, /what is|how|why|difference|explain/i, `${skill}: ${item.question}`);
    assert.ok(item.keyPoints.length >= 3, skill);
    assert.doesNotMatch(item.keyPoints[0].label, /^Definition$/, `${skill} should have its own rubric`);
  }
});

test('skill follow-up stays theoretical, deterministic scoring', () => {
  const profile = extractResumeProfile(resume);
  const qs = buildInterview('ai-engineer', 'advanced', profile);
  const rag = qs.find((x) => x.resumeRef === 'RAG');
  const follow = resumeFollowUp(rag, ['Why: reduces wrong answers / hallucination']);
  assert.match(follow.question, /RAG theory/);
  assert.match(follow.question, /how RAG works step by step, why we use it/);
  const strong = 'RAG means retrieval augmented generation. First documents are split into chunks and indexed with embeddings. For a question we search and retrieve the relevant documents, then the LLM generates the answer using that context. We use it because answers come from our own documents, so hallucination and wrong answers reduce and we can show the source.';
  const weak = 'RAG is a good technology for projects.';
  assert.equal(scoreAnswer(rag, strong).score, scoreAnswer(rag, strong).score);
  assert.ok(scoreAnswer(rag, strong).score > scoreAnswer(rag, weak).score);
  assert.ok(scoreAnswer(rag, strong).score >= 7);
});

test('technical skill question command detected, answers not stolen', () => {
  assert.equal(isResumeQuestionsCommand('ask technical questions based on my resume skills'), true);
  assert.equal(isResumeQuestionsCommand('ask theoretical questions on my skills'), true);
  assert.equal(isResumeQuestionsCommand('RAG is a technical skill I used in KaizenQ'), false);
});

test('no evaluation after every question, final evaluation only', () => {
  assert.doesNotMatch(page, /Your score for this answer/);
  assert.doesNotMatch(page, /Last answer:/);
  assert.doesNotMatch(page, /commText/);
  assert.match(page, /Final evaluation will come at the end, from all your answers together/);
  assert.match(page, /Here is your final evaluation from all your answers/);
  assert.match(page, /Your total score is \$\{finalSummary\.total\} out of \$\{finalSummary\.max\}/);
  assert.match(page, /Final communication evaluation \(all answers\)/);
  assert.match(page, /allAnswersRef\.current\.map/);
  assert.match(page, /One follow-up question/);
  assert.match(page, /Next question\./);
});
