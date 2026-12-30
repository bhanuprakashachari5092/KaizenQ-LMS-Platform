// Deterministic, evidence-based ATS checker + job-role fit.
// No randomness, no invented score: same resume in -> same score out.
// Every point is tied to a visible check the student can verify and fix.
import { formatCertification, normalizeCertifications, type CertificationItem } from './certifications.ts';

export interface AtsResumeInput {
  fullName?: string; email?: string; phone?: string; location?: string;
  jobTitle?: string; summary?: string; skills?: string[];
  experience?: { role?: string; company?: string; duration?: string; desc?: string }[];
  education?: { degree?: string; school?: string; duration?: string }[];
  projects?: { name?: string; tech?: string; link?: string; desc?: string }[];
  certifications?: (string | CertificationItem)[]; github?: string; linkedin?: string; website?: string;
}
export interface AtsCheck { id: string; label: string; points: number; max: number; evidence: string; fix?: string }
export interface RoleFit { role: string; fitPercent: number; matched: string[]; missing: string[]; evidence: string; mlSimilarity: number; classifierScore: number }
export interface AtsReport {
  score: number; grade: string; checks: AtsCheck[];
  matchedKeywords: string[]; missingKeywords: string[];
  roles: RoleFit[]; note: string;
}

// Canonical skill -> aliases found in real resumes/JDs
export const SKILL_ALIASES: Record<string, string[]> = {
  'Python': ['python'], 'Java': ['java'], 'JavaScript': ['javascript', 'js'],
  'TypeScript': ['typescript'], 'React': ['react', 'react.js', 'reactjs'],
  'Node.js': ['node.js', 'nodejs', 'node js'], 'Express': ['express'],
  'HTML': ['html'], 'CSS': ['css'], 'SQL': ['sql', 'mysql', 'postgresql', 'postgres'],
  'MongoDB': ['mongodb', 'mongo'], 'Firebase': ['firebase'], 'Git': ['git', 'github'],
  'REST API': ['rest api', 'restful', 'api development'], 'Machine Learning': ['machine learning', 'ml models'],
  'Deep Learning': ['deep learning'], 'Generative AI': ['generative ai', 'genai', 'gen ai'],
  'LLM': ['llm', 'large language model'], 'RAG': ['rag', 'retrieval augmented'],
  'LangChain': ['langchain'], 'Data Analysis': ['data analysis', 'pandas', 'numpy'],
  'Excel': ['excel'], 'Power BI': ['power bi'], 'Tableau': ['tableau'],
  'AWS': ['aws', 'amazon web services'], 'Azure': ['azure'], 'Docker': ['docker'],
  'Linux': ['linux'], 'Testing': ['testing', 'qa', 'selenium', 'jest'],
  'Flutter': ['flutter', 'dart'], 'Android': ['android', 'kotlin'],
  'UI/UX': ['ui/ux', 'figma', 'ui design'], 'C++': ['c++'], 'C': ['c programming'],
  'Django': ['django'], 'FastAPI': ['fastapi'], 'Spring Boot': ['spring boot', 'spring'],
  'Tailwind': ['tailwind'], 'Next.js': ['next.js', 'nextjs'], 'Vue': ['vue'],
  'Statistics': ['statistics'], 'Prompt Engineering': ['prompt engineering'],
  'Vector Database': ['vector database', 'pinecone', 'chroma', 'faiss'],
  'NLP': ['nlp', 'natural language processing'], 'Computer Vision': ['computer vision', 'opencv'],
};

export const ROLE_CATALOG: { role: string; core: string[] }[] = [
  { role: 'AI Engineer', core: ['Python', 'Generative AI', 'LLM', 'RAG', 'REST API', 'Git'] },
  { role: 'GenAI Engineer', core: ['Python', 'Generative AI', 'LLM', 'RAG', 'LangChain', 'Prompt Engineering'] },
  { role: 'Machine Learning Engineer', core: ['Python', 'Machine Learning', 'Data Analysis', 'SQL', 'Statistics', 'Git'] },
  { role: 'Data Scientist', core: ['Python', 'Statistics', 'Machine Learning', 'SQL', 'Data Analysis', 'Excel'] },
  { role: 'Data Analyst', core: ['SQL', 'Excel', 'Data Analysis', 'Python', 'Power BI', 'Statistics'] },
  { role: 'Frontend Developer', core: ['HTML', 'CSS', 'JavaScript', 'React', 'TypeScript', 'Git'] },
  { role: 'Backend Developer', core: ['Node.js', 'Express', 'SQL', 'REST API', 'Git', 'Linux'] },
  { role: 'Full Stack Developer', core: ['React', 'Node.js', 'JavaScript', 'SQL', 'REST API', 'Git'] },
  { role: 'Java Developer', core: ['Java', 'Spring Boot', 'SQL', 'REST API', 'Git', 'Testing'] },
  { role: 'Python Developer', core: ['Python', 'Django', 'SQL', 'REST API', 'Git', 'Linux'] },
  { role: 'Mobile App Developer', core: ['Flutter', 'Android', 'REST API', 'Firebase', 'Git', 'UI/UX'] },
  { role: 'UI/UX Designer', core: ['UI/UX', 'HTML', 'CSS', 'JavaScript', 'React', 'Git'] },
  { role: 'QA / Test Engineer', core: ['Testing', 'Java', 'SQL', 'Git', 'Linux', 'REST API'] },
  { role: 'Cloud / DevOps Engineer', core: ['AWS', 'Docker', 'Linux', 'Git', 'Python', 'SQL'] },
];

const norm = (s: string) => ' ' + s.toLowerCase().replace(/[^a-z0-9+#./ ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
export function resumeText(r: AtsResumeInput): string {
  return norm([r.jobTitle, r.summary, ...(r.skills || []),
    ...(r.experience || []).flatMap(e => [e.role, e.company, e.desc]),
    ...(r.projects || []).flatMap(p => [p.name, p.tech, p.desc]),
    ...(r.education || []).flatMap(e => [e.degree, e.school]),
    ...normalizeCertifications(r.certifications || []).map(formatCertification)].filter(Boolean).join(' '));
}
export function detectSkills(text: string): string[] {
  const t = norm(text);
  return Object.keys(SKILL_ALIASES).filter(skill =>
    SKILL_ALIASES[skill].some(a => t.includes(' ' + a + ' ') || t.includes(' ' + a + '.') || t.includes(' ' + a + ',')));
}
const hasMetric = (s: string) => /\d+\s*(%|\+|users|students|clients|projects|ms|seconds|hours|x\b)/i.test(s);
const ACTION = /\b(built|developed|designed|implemented|improved|reduced|increased|led|created|deployed|automated|optimised|optimized|delivered|trained|mentored)\b/i;


// ---- Honest lightweight ML: TF-IDF + cosine similarity + Naive Bayes ----
// Trained at runtime on the fixed role corpus below (deterministic, no server,
// no randomness). Same resume -> same vectors -> same result, every time.
const ROLE_DOCS: Record<string, string> = {
  'AI Engineer': 'python generative ai llm rag retrieval augmented rest api git prompt embeddings vector database ai products agents evaluation',
  'GenAI Engineer': 'python generative ai genai llm rag langchain prompt engineering agents embeddings vector database evaluation fine tuning',
  'Machine Learning Engineer': 'python machine learning data analysis sql statistics models training features sklearn prediction git ml models',
  'Data Scientist': 'python statistics machine learning sql data analysis excel hypothesis experiments modelling insights',
  'Data Analyst': 'sql excel data analysis python power bi tableau statistics dashboards reports insights business',
  'Frontend Developer': 'html css javascript react typescript ui responsive components tailwind next.js web interface',
  'Backend Developer': 'node.js express sql rest api git linux server database authentication backend services',
  'Full Stack Developer': 'react node.js javascript sql rest api git frontend backend database web application',
  'Java Developer': 'java spring boot sql rest api git testing backend microservices object oriented',
  'Python Developer': 'python django fastapi sql rest api git linux backend scripting automation',
  'Mobile App Developer': 'flutter dart android kotlin rest api firebase git ui/ux mobile application',
  'UI/UX Designer': 'ui/ux figma html css javascript react design wireframe prototype user interface experience',
  'QA / Test Engineer': 'testing qa selenium jest java sql git linux rest api test cases automation quality',
  'Cloud / DevOps Engineer': 'aws azure docker linux git python sql cloud deployment ci cd infrastructure kubernetes',
};
const STOP = new Set('the and for with you your are our will have has from this that work team years experience'.split(' '));
export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9+#./ ]+/g, ' ').split(/\s+/)
    .map(t => t.replace(/^\.+|\.+$/g, '')).filter(t => t.length > 1 && !STOP.has(t));
}
type Vec = Map<string, number>;
function tfidfVectors(docs: string[][]): Vec[] {
  const df = new Map<string, number>();
  docs.forEach(d => new Set(d).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
  const N = docs.length;
  return docs.map(d => {
    const tf = new Map<string, number>();
    d.forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
    const v: Vec = new Map();
    tf.forEach((c, t) => v.set(t, (1 + Math.log(c)) * (Math.log((N + 1) / ((df.get(t) || 0) + 1)) + 1)));
    return v;
  });
}
export function cosine(a: Vec, b: Vec): number {
  let dot = 0, na = 0, nb = 0;
  a.forEach((v, t) => { na += v * v; const w = b.get(t); if (w) dot += v * w; });
  b.forEach(v => { nb += v * v; });
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}
// Multinomial Naive Bayes over role corpus: P(role | resume tokens)
function naiveBayesScores(tokens: string[]): Map<string, number> {
  const roles = Object.keys(ROLE_DOCS);
  const vocab = new Set<string>(); const counts = new Map<string, Map<string, number>>(); const totals = new Map<string, number>();
  roles.forEach(role => {
    const c = new Map<string, number>(); let tot = 0;
    tokenize(ROLE_DOCS[role]).forEach(t => { c.set(t, (c.get(t) || 0) + 1); vocab.add(t); tot++; });
    counts.set(role, c); totals.set(role, tot);
  });
  const logp = new Map<string, number>();
  roles.forEach(role => {
    let lp = Math.log(1 / roles.length);
    const c = counts.get(role)!; const denom = totals.get(role)! + vocab.size;
    tokens.forEach(t => { if (vocab.has(t)) lp += Math.log(((c.get(t) || 0) + 1) / denom); });
    logp.set(role, lp);
  });
  const max = Math.max(...logp.values());
  const exps = roles.map(r => Math.exp(logp.get(r)! - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return new Map(roles.map((r, i) => [r, exps[i] / sum]));
}
export function mlRoleScores(resumePlainText: string): Map<string, { similarity: number; classifier: number }> {
  const roles = Object.keys(ROLE_DOCS);
  const resumeTokens = tokenize(resumePlainText);
  const vectors = tfidfVectors([resumeTokens, ...roles.map(r => tokenize(ROLE_DOCS[r]))]);
  const nb = naiveBayesScores(resumeTokens);
  return new Map(roles.map((role, i) => [role, {
    similarity: Math.round(cosine(vectors[0], vectors[i + 1]) * 1000) / 1000,
    classifier: Math.round((nb.get(role) || 0) * 1000) / 1000,
  }]));
}

export function analyzeResume(r: AtsResumeInput, jobDescription = ''): AtsReport {
  const text = resumeText(r);
  const skills = detectSkills(text);
  const checks: AtsCheck[] = [];
  const add = (id: string, label: string, points: number, max: number, evidence: string, fix?: string) =>
    checks.push({ id, label, points, max, evidence, fix: points < max ? fix : undefined });

  // Contact & identity — 12
  add('name', 'Full name', r.fullName?.trim() ? 3 : 0, 3, r.fullName?.trim() ? `Name: ${r.fullName.trim()}` : 'No name entered', 'Add your full name');
  add('email', 'Professional email', /.+@.+\..+/.test(r.email || '') ? 3 : 0, 3, r.email ? `Email: ${r.email}` : 'No email entered', 'Add a professional email');
  add('phone', 'Phone number', (r.phone || '').replace(/\D/g, '').length >= 10 ? 3 : 0, 3, r.phone ? 'Phone present' : 'No phone entered', 'Add a 10-digit phone number');
  add('location', 'Location', r.location?.trim() ? 3 : 0, 3, r.location?.trim() ? `Location: ${r.location.trim()}` : 'No location entered', 'Add city/state');
  // Title & summary — 13
  add('title', 'Target job title', r.jobTitle?.trim() ? 5 : 0, 5, r.jobTitle?.trim() ? `Title: ${r.jobTitle.trim()}` : 'No target title', 'Add the role you are applying for');
  const sumWords = (r.summary || '').trim().split(/\s+/).filter(Boolean).length;
  add('summary', 'Summary (25-80 words)', sumWords >= 25 && sumWords <= 80 ? 8 : sumWords >= 10 ? 4 : 0, 8,
    `Summary is ${sumWords} words`, 'Write a 25-80 word summary with your skills and proof');
  // Skills — 20 (count of real detected skills, capped)
  add('skills', 'Recognised skills listed', Math.min(20, skills.length * 2), 20,
    skills.length ? `${skills.length} skills found: ${skills.join(', ')}` : 'No recognised skills found',
    'List at least 10 real skills you can prove');
  // Experience — 20
  const exp = (r.experience || []).filter(e => e.role || e.company);
  const expText = exp.map(e => e.desc || '').join(' ');
  add('exp-count', 'Experience entries', Math.min(8, exp.length * 4), 8,
    `${exp.length} experience entr${exp.length === 1 ? 'y' : 'ies'}`, 'Add internship/work experience (or strong projects)');
  add('exp-action', 'Action verbs in experience', ACTION.test(expText) ? 6 : 0, 6,
    ACTION.test(expText) ? 'Action verbs found (built/led/improved...)' : 'No action verbs found',
    'Start bullets with Built / Led / Improved / Delivered');
  add('exp-metric', 'Measurable results', hasMetric(expText) ? 6 : 0, 6,
    hasMetric(expText) ? 'Numbers/results found in experience' : 'No measurable result found',
    'Add numbers: users, %, time saved, students trained');
  // Projects — 15
  const proj = (r.projects || []).filter(p => p.name);
  const projText = proj.map(p => `${p.tech || ''} ${p.desc || ''}`).join(' ');
  add('proj-count', 'Projects listed', Math.min(6, proj.length * 3), 6, `${proj.length} project(s)`, 'Add at least 2 real projects');
  add('proj-tech', 'Project tech stack named', detectSkills(projText).length >= 3 ? 5 : detectSkills(projText).length ? 2 : 0, 5,
    detectSkills(projText).length ? `Project tech: ${detectSkills(projText).join(', ')}` : 'No project tech detected',
    'Name the tech used in each project');
  add('proj-link', 'Project link', proj.some(p => /^https?:\/\//.test(p.link || '')) ? 4 : 0, 4,
    proj.some(p => p.link) ? 'At least one project link present' : 'No project link', 'Add live/GitHub link for a project');
  // Education & links — 12
  const edu = (r.education || []).filter(e => e.degree || e.school);
  add('education', 'Education entry', edu.length ? 5 : 0, 5, edu.length ? `${edu[0].degree || ''} ${edu[0].school || ''}`.trim() : 'No education entered', 'Add degree, college and years');
  const links = [r.github, r.linkedin, r.website].filter(l => /^https?:\/\//.test(l || '')).length;
  add('links', 'GitHub / LinkedIn links', Math.min(4, links * 2), 4, `${links} profile link(s)`, 'Add GitHub and LinkedIn URLs');
  // Certifications & Accreditation — 3 (name + issuer/date + credential proof)
  const certs = normalizeCertifications(r.certifications || []);
  const certPoints = certs.length
    ? 1 + (certs.some(c => c.issuer || c.date) ? 1 : 0) + (certs.some(c => c.credentialId || c.link) ? 1 : 0)
    : 0;
  add('certifications', 'Certifications & Accreditation', certPoints, 3,
    certs.length
      ? `${certs.length} certification(s): ${certs.map(formatCertification).join('; ')}`
      : 'No certifications added',
    'Add certification name, issuer and date; credential ID/link is optional proof');
  // Keyword match vs job description — 8 (only when JD pasted; otherwise skills depth)
  const jdSkills = jobDescription.trim() ? detectSkills(jobDescription) : [];
  const matchedKeywords = jdSkills.filter(s => skills.includes(s));
  const missingKeywords = jdSkills.filter(s => !skills.includes(s));
  if (jdSkills.length) {
    add('jd-match', 'Job-description keyword match', Math.round(8 * matchedKeywords.length / jdSkills.length), 8,
      `${matchedKeywords.length}/${jdSkills.length} JD skills present${matchedKeywords.length ? ': ' + matchedKeywords.join(', ') : ''}`,
      missingKeywords.length ? `Missing JD keywords (add only if true): ${missingKeywords.join(', ')}` : undefined);
  } else {
    add('jd-match', 'Skill depth (paste a JD for exact match)', skills.length >= 10 ? 8 : Math.min(7, skills.length), 8,
      'No job description pasted, scored on skill depth only', 'Paste a job description for exact keyword matching');
  }

  const score = checks.reduce((a, c) => a + c.points, 0);
  const grade = score >= 85 ? 'Strong' : score >= 70 ? 'Good' : score >= 50 ? 'Needs work' : 'Weak';
  const ml = mlRoleScores(text);
  const roles: RoleFit[] = ROLE_CATALOG.map(({ role, core }) => {
    const matched = core.filter(s => skills.includes(s));
    const missing = core.filter(s => !skills.includes(s));
    const coverage = matched.length / core.length;
    const m = ml.get(role) || { similarity: 0, classifier: 0 };
    // ML fit = 55% proven core-skill coverage + 30% TF-IDF cosine + 15% Naive Bayes
    const fitPercent = matched.length === 0 ? 0
      : Math.min(100, Math.round(100 * (0.55 * coverage + 0.30 * Math.min(1, m.similarity * 1.6) + 0.15 * Math.min(1, m.classifier * 3))));
    return {
      role, fitPercent, matched, missing, mlSimilarity: m.similarity, classifierScore: m.classifier,
      evidence: matched.length
        ? `Matched ${matched.length}/${core.length} core skills: ${matched.join(', ')} · ML text similarity ${Math.round(m.similarity * 100)}%`
        : 'No core skills matched yet',
    };
  }).filter(x => x.matched.length >= 2 && x.fitPercent >= 30)
    .sort((a, b) => b.fitPercent - a.fitPercent || a.role.localeCompare(b.role))
    .slice(0, 5);
  return {
    score, grade, checks, matchedKeywords, missingKeywords, roles,
    note: 'Fixed rubric + ML (TF-IDF cosine similarity and Naive Bayes role classifier), no randomness: same resume always gives the same score and role ranking. This checks resume quality and keyword fit; it cannot guarantee shortlisting.',
  };
}
