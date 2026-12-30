import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { buildInterview, extractResumeProfile, isResumeQuestionsCommand, resumeFollowUp } =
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

test('every question cites a resume item, no generic role filler', () => {
  const profile = extractResumeProfile(resume);
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    const qs = buildInterview('ai-engineer', level, profile);
    assert.equal(qs.length, level === 'beginner' ? 6 : level === 'intermediate' ? 8 : 10);
    for (const item of qs) {
      assert.notEqual(item.source, 'role', item.question);
      assert.ok(item.resumeRef, item.question);
      assert.ok(item.question.includes(item.resumeRef.split(' at ')[0].slice(0, 20))
        || item.question.toLowerCase().includes(item.resumeRef.toLowerCase().slice(0, 20)), item.question);
      assert.doesNotMatch(item.question, /add one more point about this/i);
    }
  }
  const qs = buildInterview('ai-engineer', 'beginner', profile);
  assert.match(qs[0].question, /Shaivika Groups/);
  assert.ok(qs.some((x) => /KaizenQ LMS/.test(x.question)));
  assert.ok(qs.some((x) => /UIDAI/.test(x.question)));
  assert.ok(qs.some((x) => /resume lists RAG/.test(x.question)));
});

test('follow-up is specific to the resume item', () => {
  const profile = extractResumeProfile(resume);
  const qs = buildInterview('ai-engineer', 'beginner', profile);
  const project = qs.find((x) => x.source === 'project');
  const follow = resumeFollowUp(project, ['Your role / result']);
  assert.match(follow.question, /KaizenQ LMS/);
  assert.match(follow.question, /hardest part/);
  assert.doesNotMatch(follow.question, /add one more point/i);
  const exp = qs.find((x) => x.source === 'experience');
  assert.match(resumeFollowUp(exp, []).question, /Shaivika Groups/);
});

test('resume command detected, real answers not stolen', () => {
  assert.equal(isResumeQuestionsCommand('ask questions based on my resume'), true);
  assert.equal(isResumeQuestionsCommand('Ask from my resume'), true);
  assert.equal(isResumeQuestionsCommand('resume based questions please'), true);
  assert.equal(isResumeQuestionsCommand('I built RAG in KaizenQ LMS for students'), false);
  assert.equal(isResumeQuestionsCommand('My resume shows two years at Shaivika Groups'), false);
});

test('page switches on command instead of scoring it', () => {
  assert.match(page, /isResumeQuestionsCommand\(answer\.trim\(\)\)\) \{ switchToResumeQuestion\(\)/);
  assert.match(page, /alternatives\.some\(\(t\) => isResumeQuestionsCommand\(t\)\)/);
  assert.match(page, /resumeFollowUp\(current, result\.missing\)/);
  assert.doesNotMatch(page, /Can you add one more point about this/);
});

test('camera PiP: video-only stream, forced mute, frame check, retry', () => {
  assert.match(page, /new MediaStream\(\[track\]\)/);
  assert.match(page, /video\.muted = true/);
  assert.match(page, /video\.playsInline = true/);
  assert.match(page, /onloadedmetadata = tryPlay/);
  assert.match(page, /ref=\{selfVideoRef\}/);
  assert.match(page, /Retry camera/);
  assert.match(page, /Camera is on but picture is not coming/);
  assert.doesNotMatch(page, /videoRef\.current\.srcObject = streamRef\.current/);
});
