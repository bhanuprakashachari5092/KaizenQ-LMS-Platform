import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { parseResumeTextToBuilder, validateResumeFile, importedCounts } =
  await import('../src/services/resumeImport.ts');
const { analyzeResume } = await import('../src/services/resumeAts.ts');
const rb = readFileSync(
  new URL('../src/components/courses/ResumeBuilder.tsx', import.meta.url),
  'utf8',
);

// Real-format resume text (same structure as a student's exported PDF).
const REAL = `SARABU MANOJ KUMAR
AI Engineer | Generative AI, RAG, LLMs
Pulivendula, Andhra Pradesh
+91 70135 50760 sarabumanojkumar@gmail.com linkedin.com/in/sharabu-manoj-kumar
github.com/SHARABUMANOJKUMAR sarabu-manoj-kumar-shaivika.vercel.app

PROFESSIONAL SUMMARY
AI Engineer with 2 years of hands-on experience building and shipping production AI products at Shaivika Groups, leading a 15-member team. Specialised in Generative AI, Retrieval-Augmented Generation (RAG), LLM applications and backend APIs. Mentored 250+ students in Generative AI across bootcamps in three states.

TECHNICAL SKILLS
Python, JavaScript, TypeScript, Java, SQL, React, Node.js, Firebase, Git, Generative AI, LLM, RAG, Prompt Engineering

EXPERIENCE
AI Engineer & Team Lead — Shaivika Groups | 2024 – Present (2 years)
- Lead a 15-member team and ship AI products to production
- Built RAG answering with citations, improved answer quality, trained 250+ students

TOP 3 PROJECTS
KaizenQ LMS — Learning Platform with LLM + RAG AI Tutor
Live: kaizenq.in
- Built own LLM + RAG engine with hybrid search over 4843 chunks
- Tech: Python, React, TypeScript, Firebase, Vercel, Render
CampusRAG Tutor — RAG-Powered AI Tutor SaaS
Live: campusrag-tutor-shaivika.vercel.app
- Students upload college documents and ask questions with source proof
- Tech: React, Firebase, LLM APIs, Vercel

EDUCATION
B.Tech, Computer Science Engineering (AI & Data Science) — Siddharth Institute of Engineering and Technology, Puttur
Expected 2027 GPA 8.1/10
`;

test('upload option is visible in Resume Builder above ATS panel', () => {
  assert.match(rb, /Add Your Resume/);
  assert.match(rb, /Upload Resume \(PDF\)/);
  assert.match(rb, /accept="\.pdf,\.txt,\.md,application\/pdf"/);
  assert.ok(rb.indexOf('Add Your Resume') < rb.indexOf('<ResumeAtsPanel'));
  assert.match(rb, /Steps: 1\) Tap/);
  assert.match(rb, /Nothing is uploaded to a server/);
});

test('real resume text parses into builder fields', () => {
  const r = parseResumeTextToBuilder(REAL);
  assert.equal(r.fullName, 'Sarabu Manoj Kumar');
  assert.equal(r.jobTitle, 'AI Engineer');
  assert.equal(r.email, 'sarabumanojkumar@gmail.com');
  assert.match(r.phone, /70135/);
  assert.equal(r.location, 'Pulivendula, Andhra Pradesh');
  assert.equal(r.github, 'https://github.com/SHARABUMANOJKUMAR');
  assert.match(r.linkedin, /linkedin\.com\/in\/sharabu-manoj-kumar/);
  assert.ok(r.skills.includes('Python') && r.skills.includes('RAG') && r.skills.includes('Generative AI'));
  assert.equal(r.experience[0].company, 'Shaivika Groups');
  assert.match(r.experience[0].desc, /15-member/);
  assert.ok(r.projects.some((p) => p.name === 'KaizenQ LMS'));
  assert.ok(r.projects.some((p) => p.name === 'CampusRAG Tutor'));
  assert.match(r.education[0].degree, /B\.Tech/);
  assert.match(importedCounts(r), /skills/);
});

test('uploaded resume drives ATS score and ML roles (not empty 12)', () => {
  const r = parseResumeTextToBuilder(REAL);
  const report = analyzeResume(r);
  assert.ok(report.score >= 70, `score ${report.score}`);
  assert.ok(report.roles.length >= 1);
  assert.ok(['AI Engineer', 'GenAI Engineer'].includes(report.roles[0].role), report.roles[0].role);
  // deterministic
  assert.deepEqual(analyzeResume(r), report);
});

test('file validation: size, docx guidance, wrong type', () => {
  assert.match(validateResumeFile({ name: 'r.pdf', size: 6 * 1024 * 1024 }), /too large/);
  assert.match(validateResumeFile({ name: 'r.docx', size: 1000 }), /save\/export your resume as PDF/);
  assert.match(validateResumeFile({ name: 'r.png', size: 1000 }), /upload your resume as a PDF/);
  assert.equal(validateResumeFile({ name: 'r.pdf', size: 1000 }), '');
});

test('empty/garbage text invents nothing', () => {
  const r = parseResumeTextToBuilder('hello world');
  assert.equal(r.skills.length, 0);
  assert.equal(r.projects.length, 0);
  assert.equal(r.email, '');
});

const { parseCertificationLine, normalizeCertifications, formatCertification } =
  await import('../src/services/certifications.ts');
const templates = readFileSync(
  new URL('../src/components/courses/resume-templates/ResumeTemplates.tsx', import.meta.url),
  'utf8',
);

test('certifications: user add/edit/remove UI with name issuer date credential id/link', () => {
  assert.match(rb, /Certifications &amp; Accreditation/);
  assert.match(rb, /Add Certification/);
  assert.match(rb, /handleAddCertification/);
  assert.match(rb, /handleUpdateCertification/);
  assert.match(rb, /handleRemoveCertification/);
  assert.match(rb, /Credential ID \(optional\)/);
  assert.match(rb, /Credential link \(optional\)/);
  assert.match(rb, /Issuer \(e\.g\. Coursera \/ Google\)/);
  assert.match(templates, /Certifications & Accreditation/);
  assert.match(templates, /formatCertification\(cert\)/);
});

test('certifications: upload parse structured fields, no invention', () => {
  const text = REAL + `
CERTIFICATIONS & ACCREDITATION
- Google Data Analytics — Coursera (Dec 2026) Credential ID: ABC-123 https://www.credly.com/badges/abc
- Build with Codex Certificate | GeeksforGeeks | 2026
`;
  const r = parseResumeTextToBuilder(text);
  assert.equal(r.certifications.length, 2);
  assert.equal(r.certifications[0].name, 'Google Data Analytics');
  assert.equal(r.certifications[0].issuer, 'Coursera');
  assert.equal(r.certifications[0].date, 'Dec 2026');
  assert.equal(r.certifications[0].credentialId, 'ABC-123');
  assert.match(r.certifications[0].link, /credly/);
  assert.equal(r.certifications[1].issuer, 'GeeksforGeeks');
  assert.match(importedCounts(r), /certification/);
});

test('certifications: legacy strings migrate, ATS evidence within 100', () => {
  const legacy = normalizeCertifications(['KaizenQ LMS: Python Basics (ID: KQ-2026-0003)', 'AWS Cloud Practitioner']);
  assert.equal(legacy[0].issuer, 'KaizenQ LMS');
  assert.equal(legacy[0].credentialId, 'KQ-2026-0003');
  assert.equal(legacy[0].verified, true);
  assert.equal(legacy[1].name, 'AWS Cloud Practitioner');
  assert.match(formatCertification(legacy[0]), /Credential ID: KQ-2026-0003/);

  const r = parseResumeTextToBuilder(REAL);
  const withCert = analyzeResume({ ...r, certifications: legacy });
  const check = withCert.checks.find((c) => c.id === 'certifications');
  assert.equal(check.points, 3);
  assert.match(check.evidence, /Python Basics/);
  assert.ok(withCert.score <= 100);
  assert.equal(withCert.checks.reduce((a, c) => a + c.max, 0), 100);
  const parsed = parseCertificationLine('Only A Name');
  assert.deepEqual(parsed, { name: 'Only A Name' });
});
