import test from 'node:test';
import assert from 'node:assert/strict';
const { analyzeResume, detectSkills } = await import('../src/services/resumeAts.ts');

const strong = {
  fullName: 'Priya Sharma', email: 'priya@example.com', phone: '9876543210', location: 'Bengaluru',
  jobTitle: 'AI Engineer',
  summary: 'AI engineer building generative AI and RAG products with Python and React. Built an LMS used by 250+ students, led a small team, and shipped production features with measurable results and clean documentation for real users every week.',
  skills: ['Python', 'Generative AI', 'LLM', 'RAG', 'React', 'TypeScript', 'Node.js', 'SQL', 'Git', 'REST API', 'Firebase', 'Machine Learning'],
  experience: [{ role: 'AI Engineer', company: 'Shaivika', duration: '2025', desc: 'Built RAG tutor, improved answer quality by 30%, trained 250+ students' }],
  education: [{ degree: 'B.Tech CSE AI', school: 'Siddharth Institute', duration: '2023-2027' }],
  projects: [
    { name: 'CampusRAG', tech: 'Python, RAG, LLM, React', link: 'https://example.com', desc: 'Document QA with citations' },
    { name: 'KaizenQ LMS', tech: 'React, TypeScript, Firebase, Node.js', link: 'https://example.com', desc: 'Learning platform' },
  ],
  github: 'https://github.com/priya', linkedin: 'https://linkedin.com/in/priya',
};

test('deterministic: same resume same score, no random', () => {
  assert.deepEqual(analyzeResume(strong), analyzeResume(strong));
});
test('strong resume scores high with evidence for every check', () => {
  const r = analyzeResume(strong);
  assert.ok(r.score >= 85, `score ${r.score}`);
  assert.equal(r.checks.reduce((a, c) => a + c.max, 0), 100);
  assert.ok(r.checks.every(c => c.evidence.length > 3));
});
test('empty resume scores low, nothing invented', () => {
  const r = analyzeResume({});
  assert.ok(r.score <= 10, `score ${r.score}`);
  assert.equal(r.roles.length, 0);
});
test('role fit from real skills: AI Engineer top for GenAI resume', () => {
  const r = analyzeResume(strong);
  assert.ok(['AI Engineer', 'GenAI Engineer'].includes(r.roles[0].role));
  assert.ok(r.roles[0].matched.includes('RAG'));
});
test('frontend resume suggests Frontend, not AI', () => {
  const r = analyzeResume({ skills: ['HTML', 'CSS', 'JavaScript', 'React', 'TypeScript', 'Git'] });
  assert.equal(r.roles[0].role, 'Frontend Developer');
  assert.ok(r.roles[0].fitPercent >= 80, `fit ${r.roles[0].fitPercent}`);
  assert.ok(r.roles[0].mlSimilarity > 0.3);
});
test('JD keyword match and missing keywords exact', () => {
  const r = analyzeResume(strong, 'Need Python, LangChain, Docker and RAG experience');
  assert.deepEqual(r.matchedKeywords.sort(), ['Python', 'RAG']);
  assert.deepEqual(r.missingKeywords.sort(), ['Docker', 'LangChain']);
});
test('skill detection aliases, no false Java from JavaScript', () => {
  const s = detectSkills('JavaScript and React.js with Node.js');
  assert.ok(s.includes('JavaScript') && s.includes('React') && s.includes('Node.js'));
  assert.ok(!s.includes('Java'));
});
test('adding real evidence never lowers score', () => {
  const a = analyzeResume({ fullName: 'A B' }).score;
  const b = analyzeResume({ fullName: 'A B', email: 'a@b.com', skills: ['Python'] }).score;
  assert.ok(b > a);
});

test('ML matching: data resume ranks Data roles above Frontend', () => {
  const r = analyzeResume({ skills: ['SQL','Excel','Data Analysis','Python','Power BI','Statistics'], summary: 'data analyst dashboards sql excel reports business insights statistics' });
  assert.ok(['Data Analyst','Data Scientist'].includes(r.roles[0].role), r.roles[0].role);
  assert.ok(r.roles[0].classifierScore >= 0);
});
test('ML deterministic and empty resume no roles', () => {
  assert.deepEqual(analyzeResume(strong).roles, analyzeResume(strong).roles);
  assert.equal(analyzeResume({}).roles.length, 0);
});
