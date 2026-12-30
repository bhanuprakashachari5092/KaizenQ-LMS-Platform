// KaizenQ AI Interviewer engine — honest, zero-cost, browser-only.
// Resume text never leaves the browser. Questions come from a curated
// simple-English bank (role core + resume-skill + project). Scoring is a
// transparent rubric: key-point coverage with synonyms + typo tolerance,
// partial credit, and no credit for empty / off-topic answers.

export type InterviewRole =
  | 'ai-engineer' | 'frontend' | 'backend' | 'full-stack'
  | 'data-science' | 'java' | 'python';
export type InterviewLevel = 'beginner' | 'intermediate' | 'advanced';

export interface KeyPoint { label: string; keywords: string[] }
export interface InterviewQuestion {
  id: string;
  topic: string;
  source: 'role' | 'skill' | 'project' | 'achievement' | 'experience' | 'education' | 'strength';
  question: string;      // short, simple English, one concept
  explain: string;       // simpler rephrase, no answer given
  hint: string;          // example-style hint, no answer given
  keyPoints: KeyPoint[]; // rubric
  resumeRef?: string;    // exact resume item this question cites
}
export interface AnswerScore {
  score: number; // 0-10
  matched: string[];
  missing: string[];
  feedback: string;
  offTopic: boolean;
}
export interface ResumeExperience { role: string; company: string; years: string }
export interface ResumeEducation { degree: string; institution: string; year: string; expected: boolean }
export interface ResumeProfile {
  skills: string[];
  projects: string[];
  achievements?: string[];
  experience?: ResumeExperience[];
  education?: ResumeEducation[];
  strengths?: string[];
}

export const ROLES: { id: InterviewRole; label: string }[] = [
  { id: 'ai-engineer', label: 'AI Engineer' },
  { id: 'frontend', label: 'Frontend Developer' },
  { id: 'backend', label: 'Backend Developer' },
  { id: 'full-stack', label: 'Full Stack Developer' },
  { id: 'data-science', label: 'Data Science' },
  { id: 'java', label: 'Java Developer' },
  { id: 'python', label: 'Python Developer' },
];

// ── Skill vocabulary for resume extraction ──────────────────────────────────
const SKILL_ALIASES: Record<string, string[]> = {
  Python: ['python'], Java: ['java'], JavaScript: ['javascript'],
  TypeScript: ['typescript'], React: ['react', 'reactjs', 'react.js'],
  'Node.js': ['node.js', 'nodejs'], SQL: ['sql', 'mysql', 'postgresql', 'postgres'],
  MongoDB: ['mongodb', 'mongo'], Firebase: ['firebase'], Git: ['git', 'github'],
  HTML: ['html'], CSS: ['css'], 'REST API': ['rest api', 'restful api', 'restful'],
  'Machine Learning': ['machine learning'], 'Deep Learning': ['deep learning'],
  'Generative AI': ['generative ai', 'genai', 'gen ai'], LLM: ['llm', 'large language model'],
  RAG: ['rag', 'retrieval augmented'], Pandas: ['pandas'], NumPy: ['numpy'],
  'Spring Boot': ['spring boot'], Docker: ['docker'], AWS: ['aws', 'amazon web services'],
  'Data Structures': ['data structures', 'dsa'], OOP: ['oops', 'oop', 'object oriented'],
  DBMS: ['dbms', 'database management'], Excel: ['excel'], 'Power BI': ['power bi'],
  TensorFlow: ['tensorflow'], PyTorch: ['pytorch'], 'scikit-learn': ['scikit-learn', 'sklearn'],
  Express: ['express.js', 'expressjs'], Angular: ['angular'], Vue: ['vue'], Flutter: ['flutter'],
  Django: ['django'], Flask: ['flask'], FastAPI: ['fastapi'],
  'Agentic AI': ['agentic ai', 'ai agents', 'ai agent'],
  'Prompt Engineering': ['prompt engineering'],
  'Hybrid Search': ['hybrid search', 'bm25', 'tf-idf'],
  'Next.js': ['next.js', 'nextjs'], Vercel: ['vercel'], Render: ['render.com'],
  Supabase: ['supabase'], 'Tailwind CSS': ['tailwind css', 'tailwind'],
  Vite: ['vite'], Postman: ['postman'],
};

// ── Resume sections: achievements / experience / education / strengths ─────
const SECTION_HEADINGS: [string, RegExp][] = [
  ['achievements', /^(key\s+)?(achievements?|accomplishments?|awards?(\s*&\s*honou?rs?)?|honou?rs?)$/i],
  ['experience', /^(work\s+|professional\s+)?experience$|^employment(\s+history)?$|^work\s+history$/i],
  ['education', /^education(al\s+background)?$|^academics?$/i],
  ['strengths', /^(key\s+|core\s+|personal\s+)?strengths$|^strengths\s*&\s*skills$/i],
  ['other', /^(professional\s+)?summary$|^(technical\s+)?skills$|^(top\s+\d+\s+)?(key\s+|selected\s+|personal\s+)?projects?$|^certifications?$|^teaching.*$|^target\s+roles.*$|^languages?$|^core\s+competencies$|^objective$|^profile$/i],
];

function sectionOf(line: string): string | null {
  const clean = line.replace(/:$/, '').trim();
  if (clean.length > 48) return null;
  for (const [name, re] of SECTION_HEADINGS) if (re.test(clean)) return name;
  return null;
}

function sectionLines(lines: string[], wanted: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of lines) {
    const section = sectionOf(line);
    if (section) { inside = section === wanted; continue; }
    if (inside) out.push(line);
  }
  return out;
}

const stripBullet = (line: string) => line.replace(/^[-•*·▪◦]\s*/, '').trim();

function extractAchievements(lines: string[], text: string): string[] {
  const items: string[] = [];
  for (const raw of sectionLines(lines, 'achievements')) {
    const isBullet = /^[-•*·▪◦]/.test(raw);
    const line = stripBullet(raw);
    if (!line) continue;
    if (isBullet || !items.length) items.push(line);
    else items[items.length - 1] += ` ${line}`; // wrapped bullet line
    if (items.length >= 5 && isBullet) break;
  }
  const cleaned = items.map((a) => a.replace(/\s+/g, ' ').slice(0, 180)).filter((a) => a.length >= 8);
  if (cleaned.length) return cleaned.slice(0, 5);
  // Fallback: a finalist / winner / award line anywhere in the resume.
  const hit = lines.map(stripBullet).find((l) =>
    /\b(finalist|winner|won|award|hackathon|ranked|scholarship)\b/i.test(l) && l.length >= 12 && l.length <= 180);
  return hit && text ? [hit] : [];
}

function extractExperience(lines: string[], text: string): ResumeExperience[] {
  const out: ResumeExperience[] = [];
  for (const raw of sectionLines(lines, 'experience')) {
    if (/^[-•*·▪◦]/.test(raw)) continue; // duty bullet, not a job title
    const line = raw.trim();
    // "AI Engineer & Team Lead — Shaivika Groups | 2024 – Present (2 years)"
    const m = line.match(/^(.{3,60}?)\s[-–—]\s(.{2,60}?)(?:\s*\||\s+\d{4}\b|$)/);
    const at = !m && line.match(/^(.{3,60}?)\s+at\s+(.{2,60}?)(?:\s*\||\s+\d{4}\b|$)/i);
    const match = m || at;
    if (!match) continue;
    const role = match[1].trim();
    const company = match[2].replace(/\s*\|.*$/, '').trim();
    if (/^(divisions?|live|tech)$/i.test(role) || company.length < 2) continue;
    const yearsMatch = line.match(/\(?\b(\d+(?:\.\d+)?)\s*(?:\+\s*)?years?\b\)?/i);
    const range = line.match(/\b(20\d{2})\s*[-–—]\s*(20\d{2}|present|current)\b/i);
    const years = yearsMatch
      ? `${yearsMatch[1]} years`
      : range && /20\d{2}/.test(range[2])
        ? `${Math.max(1, parseInt(range[2], 10) - parseInt(range[1], 10))} years`
        : '';
    if (!out.some((e) => e.role === role && e.company === company)) {
      out.push({ role, company, years });
    }
    if (out.length >= 3) break;
  }
  if (out.length) return out;
  // Fallback from summary: "2 years of ... experience ... at Shaivika Groups"
  const summary = text.replace(/\s+/g, ' ').match(
    /(\d+(?:\.\d+)?)\s*years?[^.]{0,90}?\bat\s+([A-Z][A-Za-z0-9& ]{2,40}?)(?:\.|,| leading| building)/);
  if (summary) {
    return [{ role: '', company: summary[2].trim(), years: `${summary[1]} years` }];
  }
  return [];
}

function extractEducation(lines: string[], text: string): ResumeEducation[] {
  const section = sectionLines(lines, 'education');
  const pool = section.length ? section : lines;
  const degreeRe = /\b(B\.?\s?Tech|M\.?\s?Tech|B\.?\s?E\.?|M\.?\s?E\.?|BCA|MCA|B\.?\s?Sc|M\.?\s?Sc|B\.?\s?Com|MBA|Ph\.?\s?D|Bachelor[^,—-]*|Master[^,—-]*)\b/i;
  for (let i = 0; i < pool.length; i++) {
    const line = stripBullet(pool[i]);
    if (!degreeRe.test(line)) continue;
    const [degreePart, institutionPart] = line.split(/\s[-–—]\s/);
    const degree = degreePart.replace(/^\s*education\s*[:–-]\s*/i, '').trim().slice(0, 90);
    const institution = (institutionPart || '').trim().slice(0, 90);
    const nearby = [line, pool[i + 1] || '', pool[i + 2] || ''].join(' ');
    const yearMatch = nearby.match(/\b(?:expected|graduating|graduation|passing\s+out|class\s+of)?\s*(20[2-9]\d)\b/i)
      || text.match(/\b(?:graduating|expected|passing\s+out)[^.]{0,30}?(20[2-9]\d)\b/i);
    const expected = /\b(expected|graduating|final[-\s]year|passing\s+out|pursuing)\b/i.test(`${nearby} ${text.slice(0, 2000)}`)
      && !/\b(graduated|completed)\b/i.test(nearby);
    return [{ degree, institution, year: yearMatch ? yearMatch[1] : '', expected }];
  }
  return [];
}

function extractStrengths(lines: string[], text: string): string[] {
  const explicit: string[] = [];
  for (const raw of sectionLines(lines, 'strengths')) {
    for (const part of stripBullet(raw).split(/[,•·|]/)) {
      const item = part.trim().replace(/\.$/, '');
      if (item.length >= 3 && item.length <= 45) explicit.push(item);
    }
  }
  if (explicit.length) return [...new Set(explicit)].slice(0, 5);
  // Evidence-based strengths only — each must be visible in the resume.
  const evidence: [RegExp, string][] = [
    [/\b(team\s+lead|lead(s|ing)?\s+a\s+\d+|led\s+a\s+\d+)/i, 'Team leadership'],
    [/\b(mentor(ed|ing)?|trained\s+\d+\+?\s+students|bootcamps?)\b/i, 'Mentoring and teaching'],
    [/\b(built|shipped|deployed)[^.]{0,60}\b(production|live)\b/i, 'Building and shipping production products'],
    [/\bproblem[-\s]solving\b/i, 'Problem solving'],
    [/\bquick\s+learner\b/i, 'Quick learning'],
    [/\bcommunication\s+skills?\b/i, 'Communication'],
    [/\bteam\s*(work|player)\b/i, 'Teamwork'],
  ];
  return evidence.filter(([re]) => re.test(text)).map(([, label]) => label).slice(0, 5);
}

export function extractResumeProfile(text: string): ResumeProfile {
  const lower = ` ${text.toLowerCase()} `;
  const skills = Object.entries(SKILL_ALIASES)
    .filter(([, aliases]) => aliases.some((a) => {
      const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, 'g');
      // Negated mentions ("no experience in Python", "not familiar
      // with Docker") are not skills.
      for (const m of lower.matchAll(re)) {
        const before = lower.slice(Math.max(0, (m.index || 0) - 40), m.index || 0);
        if (!/\b(no|not|never|without|unfamiliar|no experience|not familiar|learning|beginner in)\b[^.]*$/.test(before)) return true;
      }
      return false;
    }))
    .map(([skill]) => skill);

  // Projects: heading variants ("Projects", "TOP 3 PROJECTS",
  // "Key Projects:"), then title lines. Skip Live:/Tech:/bullet detail
  // lines; a title is short-ish, not a sentence, often "Name — desc".
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const projects: string[] = [];
  let inProjects = false;
  for (const line of lines) {
    if (/^(top\s+\d+\s+)?(key\s+|selected\s+|personal\s+)?projects?\b/i.test(line) && line.length < 40) {
      inProjects = true; continue;
    }
    if (inProjects && line.length < 40 && /^(skills|technical skills|education|experience|certifications|summary|achievements|key achievements)\b/i.test(line)
      && !/[.!?]$/.test(line)) break;
    if (!inProjects) continue;
    if (/^(live|tech|github|link|demo|stack)\s*:/i.test(line)) continue;
    if (/^[-•*·]/.test(line)) continue; // bullet detail, not a title
    if (line.length < 3 || line.length > 110) continue;
    const name = line.replace(/^\d+[.)]\s*/, '').split(/\s[-–—]\s|\s\|\s|:\s/)[0].trim();
    const words = name.split(/\s+/).filter(Boolean);
    if (name.length >= 3 && words.length >= 1 && words.length <= 6
      && !/[.!?]$/.test(name)
      && !projects.some((p) => p.toLowerCase() === name.toLowerCase())) {
      projects.push(name);
      if (projects.length >= 4) break;
    }
  }
  return {
    skills,
    projects,
    achievements: extractAchievements(lines, text),
    experience: extractExperience(lines, text),
    education: extractEducation(lines, text),
    strengths: extractStrengths(lines, text),
  };
}

// ── Question bank: simple English, one concept, explain + hint, rubric ─────
type Q = [topic: string, question: string, explain: string, hint: string, points: [string, string[]][]];
const q = (source: InterviewQuestion['source'], i: number, [topic, question, _explain, _hint, points]: Q): InterviewQuestion => ({
  id: `${source}-${topic.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i}`,
  topic, source, question,
  // Explain/hint must never leak the answer: bank explain/hint text
  // contained definitions, so only safe structure guidance is shown.
  explain: `Answer in your own simple words about ${topic}. Give one real example.`,
  hint: 'Start with the meaning, then one example, then why it is useful.',
  keyPoints: points.map(([label, keywords]) => ({ label, keywords })),
});

const ROLE_QUESTIONS: Record<InterviewRole, Q[]> = {
  'ai-engineer': [
    ['Generative AI', 'What is Generative AI? Give one example.', 'In simple words: what does Generative AI do? Then give one real example.', 'Think of a tool that creates text or images.', [
      ['Creates new content', ['create', 'generate', 'new content', 'produce']],
      ['Learns patterns from data', ['pattern', 'learn', 'data', 'train']],
      ['Valid example', ['chatgpt', 'gemini', 'image', 'text', 'code', 'chatbot']],
    ]],
    ['RAG', 'What is RAG? Why do we use it?', 'RAG helps an AI answer from our own documents. Explain how, and why it is useful.', 'Think: search first, then answer.', [
      ['Retrieval / search documents first', ['retriev', 'search', 'document', 'fetch']],
      ['Answer generated using found context', ['context', 'generate', 'answer', 'llm']],
      ['Reduces wrong answers / hallucination', ['hallucin', 'wrong', 'accurate', 'correct', 'source']],
    ]],
    ['LLM', 'What is an LLM? How does it give an answer?', 'LLM means Large Language Model. Explain in simple words how it replies.', 'Think: it guesses the next word again and again.', [
      ['Trained on large text data', ['train', 'large', 'text', 'data']],
      ['Predicts next token / word', ['predict', 'next word', 'token', 'probability']],
      ['Uses context of the prompt', ['context', 'prompt', 'input']],
    ]],
    ['Embeddings', 'What is an embedding? Where is it used?', 'An embedding turns words into numbers. Why do we do that?', 'Similar meaning should get similar numbers.', [
      ['Text converted to numbers / vector', ['vector', 'number', 'convert']],
      ['Similar meaning = close vectors', ['similar', 'close', 'meaning', 'distance']],
      ['Used in search / RAG', ['search', 'rag', 'recommend', 'similarity']],
    ]],
  ],
  frontend: [
    ['React', 'What is React? Why do we use it?', 'Explain React in simple words. Why do companies use it?', 'Think: small reusable pieces of a page.', [
      ['Library for building UI', ['library', 'ui', 'user interface', 'frontend']],
      ['Reusable components', ['component', 'reusable', 'reuse']],
      ['Fast updates / virtual DOM / state', ['virtual dom', 'state', 'fast', 'update']],
    ]],
    ['State', 'What is state in React? Give one example.', 'State is data that can change on the page. Give one example.', 'Think of a counter button: 0, 1, 2…', [
      ['Data that changes over time', ['change', 'data', 'value']],
      ['UI updates when state changes', ['re-render', 'rerender', 'update', 'screen']],
      ['Valid example (counter/form)', ['counter', 'form', 'input', 'button', 'count']],
    ]],
    ['HTML CSS JS', 'What is the difference between HTML, CSS and JavaScript?', 'Three tools, three jobs. Explain each job in one line.', 'Think of a house: structure, paint, electricity.', [
      ['HTML = structure / content', ['structure', 'content', 'skeleton']],
      ['CSS = style / design', ['style', 'design', 'color', 'layout']],
      ['JavaScript = action / logic', ['logic', 'action', 'interactive', 'behaviour', 'behavior']],
    ]],
    ['API Call', 'How do you get data from an API in a web page?', 'The page needs data from a server. How do you ask for it?', 'Think of fetch or axios.', [
      ['Use fetch / axios request', ['fetch', 'axios', 'request']],
      ['Handle JSON response', ['json', 'response', 'data']],
      ['Handle loading / error', ['loading', 'error', 'catch', 'try']],
    ]],
  ],
  backend: [
    ['REST API', 'What is a REST API? Give one example.', 'An API lets two software talk. What makes it REST?', 'Think: GET to read, POST to create.', [
      ['Client-server communication over HTTP', ['http', 'client', 'server', 'request']],
      ['Methods GET POST PUT DELETE', ['get', 'post', 'put', 'delete', 'method']],
      ['Valid example endpoint', ['/users', 'endpoint', 'example', 'url']],
    ]],
    ['Database', 'Why do we use a database? Name one you know.', 'Why not store data in a normal file? Explain simply.', 'Think: many users, search fast, data safe.', [
      ['Store data permanently', ['store', 'save', 'permanent', 'persist']],
      ['Fast search / query', ['query', 'search', 'fast', 'index']],
      ['Names a database', ['mysql', 'postgres', 'mongodb', 'firebase', 'sql']],
    ]],
    ['Authentication', 'What is authentication? How does login work?', 'Authentication checks: who are you? Explain login steps.', 'Think: password check, then a token.', [
      ['Verifies user identity', ['identity', 'verify', 'who', 'login']],
      ['Password stored hashed, not plain', ['hash', 'encrypt', 'secure', 'bcrypt']],
      ['Token / session after login', ['token', 'jwt', 'session', 'cookie']],
    ]],
    ['Error Handling', 'What do you do when your API gets wrong input?', 'A user sends bad data. What should your code do?', 'Think: check first, reply clearly.', [
      ['Validate input', ['validat', 'check', 'input']],
      ['Return clear error status/message', ['400', 'error', 'message', 'status']],
      ['Do not crash the server', ['crash', 'try', 'catch', 'handle']],
    ]],
  ],
  'full-stack': [
    ['Full Stack Flow', 'A user clicks Login. What happens step by step?', 'Follow the click: page, server, database, reply. Explain each step.', 'Start from the button, end at the dashboard.', [
      ['Frontend sends request', ['frontend', 'request', 'api', 'send']],
      ['Backend checks database', ['backend', 'database', 'check', 'verify']],
      ['Response shown to user', ['response', 'dashboard', 'token', 'success']],
    ]],
    ['Frontend vs Backend', 'What is the difference between frontend and backend?', 'One part user sees. One part works behind. Explain both.', 'Think of a restaurant: dining hall and kitchen.', [
      ['Frontend = what user sees', ['see', 'ui', 'browser', 'screen']],
      ['Backend = server logic', ['server', 'logic', 'database', 'api']],
      ['They talk through APIs', ['api', 'request', 'json', 'http']],
    ]],
    ['Deployment', 'How do you put your project live on the internet?', 'Your project works on your laptop. How do others open it?', 'Think: Vercel for frontend, Render for backend.', [
      ['Build / push code to GitHub', ['github', 'build', 'push', 'git']],
      ['Deploy on a platform', ['vercel', 'render', 'deploy', 'host', 'netlify']],
      ['Environment variables for secrets', ['env', 'environment', 'secret', 'key']],
    ]],
    ['Database Choice', 'SQL or NoSQL — how do you choose for a project?', 'Two types of database. When do you pick each one?', 'Think: fixed tables vs flexible documents.', [
      ['SQL = tables, fixed structure', ['table', 'fixed', 'relation', 'schema']],
      ['NoSQL = flexible documents', ['flexible', 'document', 'json', 'schema']],
      ['Choice depends on data/project', ['depend', 'project', 'data', 'need']],
    ]],
  ],
  'data-science': [
    ['Machine Learning', 'What is Machine Learning? Give one example.', 'The computer learns from data. Explain simply with one example.', 'Think: spam email filter learns from old emails.', [
      ['Learns patterns from data', ['pattern', 'learn', 'data']],
      ['Predicts or decides', ['predict', 'decide', 'classify', 'output']],
      ['Valid example', ['spam', 'recommend', 'price', 'image', 'fraud']],
    ]],
    ['Data Cleaning', 'Your data has missing values. What will you do?', 'Some cells are empty. How do you fix the data before use?', 'Think: remove, fill, or check why.', [
      ['Check how much is missing', ['check', 'count', 'how many', 'percent']],
      ['Fill or remove rows', ['fill', 'mean', 'median', 'remove', 'drop', 'impute']],
      ['Depends on column importance', ['depend', 'important', 'column', 'reason']],
    ]],
    ['Overfitting', 'What is overfitting in simple words?', 'The model memorises training data. Why is that bad?', 'Think: student memorises answers, fails new questions.', [
      ['Memorises training data', ['memor', 'training', 'remember']],
      ['Fails on new data', ['new data', 'test', 'fail', 'general']],
      ['Fix: more data / simpler model / validation', ['more data', 'validation', 'regular', 'simple', 'cross']],
    ]],
    ['Train Test Split', 'Why do we split data into train and test?', 'We keep some data aside. Why?', 'Think: exam questions should be new for the student.', [
      ['Train = model learns', ['train', 'learn', 'fit']],
      ['Test = check on unseen data', ['test', 'unseen', 'check', 'evaluate']],
      ['Avoids false good score', ['honest', 'real', 'overfit', 'accuracy']],
    ]],
  ],
  java: [
    ['OOP', 'What are the four pillars of OOP? Explain one.', 'OOP has four main ideas. Name them, explain any one simply.', 'Think: class, object, inheritance…', [
      ['Names pillars', ['encapsulation', 'inheritance', 'polymorphism', 'abstraction']],
      ['Explains one correctly', ['hide', 'reuse', 'parent', 'many forms', 'details']],
      ['Uses class/object idea', ['class', 'object']],
    ]],
    ['JVM', 'What is JVM? Why is Java platform independent?', 'Java code runs on any computer. How?', 'Think: bytecode is the middle language.', [
      ['JVM runs bytecode', ['bytecode', 'runs', 'virtual machine']],
      ['Write once run anywhere', ['anywhere', 'platform', 'windows', 'linux']],
      ['Compiler makes .class file', ['compile', 'class file', 'javac']],
    ]],
    ['Exception', 'What is an exception? How do you handle it?', 'Something goes wrong while running. What does Java do?', 'Think: dividing by zero.', [
      ['Error during runtime', ['runtime', 'error', 'wrong']],
      ['try-catch handling', ['try', 'catch', 'finally']],
      ['Program does not crash', ['crash', 'continue', 'handle']],
    ]],
    ['Collection', 'ArrayList or HashMap — when do you use each?', 'Two ways to store data. When is each one better?', 'Think: list of names vs name → phone number.', [
      ['ArrayList = ordered list', ['list', 'order', 'index']],
      ['HashMap = key-value pairs', ['key', 'value', 'pair', 'map']],
      ['Gives a use case', ['example', 'phone', 'name', 'search']],
    ]],
  ],
  python: [
    ['List vs Tuple', 'What is the difference between list and tuple?', 'Both store many values. One can change, one cannot. Explain.', 'Think: shopping list you edit vs fixed date.', [
      ['List is mutable / can change', ['mutable', 'change', 'edit', 'append']],
      ['Tuple is immutable / fixed', ['immutable', 'fixed', 'cannot change']],
      ['Syntax [] vs ()', ['bracket', '[]', '()', 'square', 'round']],
    ]],
    ['Function', 'What is a function? Why do we use it?', 'A function is a reusable block of code. Explain with example.', 'Think: write once, use many times.', [
      ['Reusable block of code', ['reuse', 'block', 'again']],
      ['Takes input, returns output', ['input', 'return', 'parameter', 'argument']],
      ['Valid example', ['def', 'example', 'add', 'calculate']],
    ]],
    ['Dictionary', 'What is a dictionary in Python? Give one example.', 'It stores key and value pairs. Give a real example.', 'Think: name → age, like a phone book.', [
      ['Key-value pairs', ['key', 'value', 'pair']],
      ['Fast lookup by key', ['lookup', 'fast', 'access', 'search']],
      ['Valid example', ['name', 'age', 'phone', 'example', '{']],
    ]],
    ['OOP Python', 'What is a class and an object in Python?', 'Class is a design. Object is a real thing from that design.', 'Think: house plan vs real house.', [
      ['Class = blueprint / design', ['blueprint', 'design', 'template']],
      ['Object = instance / real copy', ['instance', 'object', 'copy', 'real']],
      ['Example given', ['car', 'student', 'example', 'dog']],
    ]],
  ],
};

const SKILL_QUESTIONS: Record<string, Q> = {
  React: ['React Hooks', 'What is useState? When do you use it?', 'useState remembers a value on the page. Explain simply.', 'Think of a counter that goes up on click.', [
    ['Stores changing value', ['store', 'value', 'state', 'remember']],
    ['Updating re-renders UI', ['re-render', 'update', 'screen', 'ui']],
    ['Example given', ['counter', 'form', 'input', 'toggle']],
  ]],
  Python: ['Python', 'Why is Python easy for beginners?', 'Give two reasons Python is simple to learn.', 'Think: reads like English.', [
    ['Simple readable syntax', ['simple', 'readable', 'english', 'easy']],
    ['Many libraries available', ['librar', 'package', 'module']],
    ['Used in many fields', ['web', 'data', 'ai', 'automation']],
  ]],
  Java: ['Java', 'What is the difference between JDK, JRE and JVM?', 'Three Java tools. Explain each in one line.', 'Think: JVM runs, JRE supports, JDK builds.', [
    ['JVM runs bytecode', ['jvm', 'bytecode', 'runs']],
    ['JRE = JVM + libraries', ['jre', 'librar', 'runtime']],
    ['JDK = JRE + compiler tools', ['jdk', 'compiler', 'develop', 'tools']],
  ]],
  SQL: ['SQL Join', 'What is a JOIN in SQL? Give one example.', 'JOIN connects two tables. Why do we need it?', 'Think: orders table + customers table.', [
    ['Combines rows from tables', ['combine', 'two tables', 'rows', 'connect']],
    ['Uses a common key', ['key', 'id', 'common', 'match']],
    ['Example given', ['order', 'customer', 'example', 'student']],
  ]],
  'Node.js': ['Node.js', 'What is Node.js? Where do you use it?', 'JavaScript normally runs in browser. Node runs it on server.', 'Think: one language for frontend and backend.', [
    ['JavaScript runtime on server', ['runtime', 'server', 'javascript']],
    ['Non-blocking / async handling', ['async', 'non-blocking', 'event', 'fast']],
    ['Use case: APIs / backend', ['api', 'backend', 'real-time', 'chat']],
  ]],
  Firebase: ['Firebase', 'What is Firebase? How does it work, and why do developers use it?', 'Firebase is a Google backend service. Explain your use.', 'Think: login, database, hosting without own server.', [
    ['Backend-as-a-service by Google', ['google', 'backend', 'service']],
    ['Auth / database / hosting', ['auth', 'firestore', 'database', 'hosting', 'login']],
    ['Why: no own server to manage', ['server', 'manage', 'fast', 'scale', 'cost']],
  ]],
  Git: ['Git', 'What is Git? Difference between commit and push?', 'Git saves code history. Commit vs push — explain.', 'Think: commit = save at home, push = send to GitHub.', [
    ['Version control / history', ['version', 'history', 'track', 'changes']],
    ['Commit saves locally', ['commit', 'local', 'save']],
    ['Push sends to remote/GitHub', ['push', 'github', 'remote', 'upload']],
  ]],
  'Machine Learning': ['ML Types', 'Supervised vs unsupervised learning — difference?', 'One learns with answers given. One finds groups alone.', 'Think: labelled photos vs grouping customers.', [
    ['Supervised uses labelled data', ['label', 'supervised', 'answer']],
    ['Unsupervised finds patterns/groups', ['unsupervised', 'cluster', 'group', 'pattern']],
    ['Example given', ['spam', 'customer', 'example', 'price']],
  ]],
  RAG: ['RAG', 'What is RAG? How does it work step by step, and why do we use it?', 'Definition, steps, then why it is useful.', 'Search first, then answer from found documents.', [
    ['Retrieval: search documents first', ['retriev', 'search', 'document', 'fetch']],
    ['Documents split into chunks / indexed', ['chunk', 'split', 'index', 'embedding', 'vector']],
    ['LLM answers using found context', ['context', 'generate', 'answer', 'llm']],
    ['Why: reduces wrong answers / hallucination', ['hallucin', 'wrong', 'accurate', 'correct', 'source']],
  ]],
  LLM: ['LLM', 'What is an LLM? How does it generate an answer, and why is it useful?', 'Definition, how it works, then one use.', 'It predicts the next word again and again.', [
    ['Large model trained on text data', ['train', 'large', 'text', 'data']],
    ['Predicts next token / word', ['predict', 'next word', 'token', 'probability']],
    ['Uses prompt context', ['context', 'prompt', 'input']],
    ['Useful example', ['chat', 'summary', 'answer', 'generate', 'code']],
  ]],
  DBMS: ['Normalisation', 'What is normalisation? Why do we do it?', 'Normalisation organises tables. Why is it needed?', 'Think: same data repeated many times is a problem.', [
    ['Organises tables/columns', ['organis', 'organiz', 'table', 'structure']],
    ['Reduces duplicate data', ['duplicate', 'redundan', 'repeat']],
    ['Avoids update problems', ['update', 'anomal', 'error', 'consistent']],
  ]],
  'Data Structures': ['Stack Queue', 'Stack vs queue — difference with example?', 'One is last-in-first-out. One is first-in-first-out.', 'Think: plates stack vs people in a line.', [
    ['Stack LIFO', ['lifo', 'last in', 'stack']],
    ['Queue FIFO', ['fifo', 'first in', 'queue']],
    ['Real example', ['plate', 'line', 'undo', 'ticket']],
  ]],
  Docker: ['Docker', 'What is Docker? Why do teams use it?', 'Docker packs app with everything it needs. Explain why.', 'Think: works on my machine problem.', [
    ['Container packs app + dependencies', ['container', 'pack', 'dependencies']],
    ['Same environment everywhere', ['same', 'environment', 'anywhere', 'machine']],
    ['Image vs container idea', ['image', 'container', 'run']],
  ]],
  'REST API': ['HTTP Status', 'What do 200, 404 and 500 status codes mean?', 'Server replies with a number code. Explain these three.', 'Think: success, not found, server error.', [
    ['200 = success', ['200', 'success', 'ok']],
    ['404 = not found', ['404', 'not found']],
    ['500 = server error', ['500', 'server error']],
  ]],
  MongoDB: ['MongoDB', 'What is MongoDB? How is it different from SQL?', 'MongoDB stores documents, not tables. Explain.', 'Think: JSON-like records.', [
    ['NoSQL document database', ['nosql', 'document', 'json']],
    ['Flexible schema', ['flexible', 'schema', 'fields']],
    ['Collection vs table idea', ['collection', 'table', 'record']],
  ]],
  TypeScript: ['TypeScript', 'Why use TypeScript instead of JavaScript?', 'TypeScript adds types. Why does that help?', 'Think: catching mistakes before running.', [
    ['Adds static types', ['type', 'static']],
    ['Catches errors early', ['error', 'early', 'compile', 'mistake']],
    ['Better editor help / large code', ['editor', 'autocomplete', 'large', 'maintain']],
  ]],
  CSS: ['CSS Flexbox', 'What is Flexbox? When do you use it?', 'Flexbox arranges items in a row or column. Explain.', 'Think: navbar items side by side.', [
    ['Layout in row/column', ['row', 'column', 'layout', 'arrange']],
    ['Alignment / spacing control', ['align', 'space', 'center', 'justify']],
    ['Example given', ['navbar', 'card', 'button', 'example']],
  ]],
  HTML: ['Semantic HTML', 'What is semantic HTML? Give two tags.', 'Semantic tags tell the meaning of content. Give examples.', 'Think: header, nav, footer.', [
    ['Tags describe meaning', ['meaning', 'semantic', 'describe']],
    ['Two valid tags', ['header', 'nav', 'footer', 'main', 'article', 'section']],
    ['Helps SEO / accessibility', ['seo', 'accessib', 'screen reader', 'google']],
  ]],
  Pandas: ['Pandas', 'What is Pandas? What do you use it for?', 'Pandas works with table data in Python. Explain.', 'Think: Excel-like work in code.', [
    ['Data analysis library', ['data', 'analysis', 'librar']],
    ['DataFrame table structure', ['dataframe', 'table', 'rows', 'columns']],
    ['Clean/filter/group data', ['clean', 'filter', 'group', 'missing']],
  ]],
  'Generative AI': ['GenAI Use', 'What is Generative AI? How does it work, and where is it used?', 'Give two real company uses of Generative AI.', 'Think: customer support, documents, code help.', [
    ['Creates new content', ['create', 'generate', 'new content', 'produce']],
    ['Learns patterns from data', ['pattern', 'learn', 'data', 'train']],
    ['Real use: support / document / code', ['support', 'chatbot', 'document', 'content', 'code', 'summary']],
    ['Saves time / cost point', ['time', 'cost', 'fast', 'productivity']],
  ]],

  JavaScript: ['JavaScript', 'What is JavaScript? How does it run in a web page, and why is it needed?', 'Definition, how, why.', 'HTML shows, CSS styles, JavaScript acts.', [
    ['Programming language of the browser', ['language', 'browser', 'web']],
    ['Makes pages interactive / dynamic', ['interactive', 'dynamic', 'click', 'event', 'dom']],
    ['Async work with promises/fetch', ['async', 'promise', 'fetch', 'await']],
    ['Example given', ['button', 'form', 'example', 'counter']],
  ]],
  'Deep Learning': ['Deep Learning', 'What is Deep Learning? How is it different from Machine Learning?', 'Definition, then difference.', 'Many layers of a neural network.', [
    ['Neural networks with many layers', ['neural', 'layer', 'network']],
    ['Learns features automatically from raw data', ['feature', 'automatic', 'raw', 'data']],
    ['Needs large data / compute', ['large data', 'gpu', 'compute', 'many examples']],
    ['Example: image / speech / language', ['image', 'speech', 'language', 'example']],
  ]],
  NumPy: ['NumPy', 'What is NumPy? Why is it faster than a normal Python list?', 'Definition, then why fast.', 'Arrays stored together in memory.', [
    ['Library for arrays / numbers', ['array', 'librar', 'numeric', 'number']],
    ['Vectorised operations, no slow loops', ['vector', 'loop', 'fast', 'operation']],
    ['Same data type, compact memory', ['type', 'memory', 'compact']],
    ['Example use', ['matrix', 'data', 'example', 'calculation']],
  ]],
  'Spring Boot': ['Spring Boot', 'What is Spring Boot? Why do Java developers use it for APIs?', 'Definition, then why.', 'Ready-made setup, less configuration.', [
    ['Framework to build Java web apps / APIs', ['framework', 'java', 'api', 'web']],
    ['Auto-configuration, less setup', ['auto', 'configuration', 'setup', 'starter']],
    ['Embedded server runs the app', ['embedded', 'server', 'tomcat', 'run']],
    ['Example endpoint idea', ['endpoint', 'controller', 'example', 'rest']],
  ]],
  AWS: ['AWS', 'What is AWS? Name two services and what they do.', 'Cloud definition, then services.', 'Rent computers and storage on internet.', [
    ['Cloud platform by Amazon', ['cloud', 'amazon', 'internet']],
    ['Compute service e.g. EC2 / Lambda', ['ec2', 'lambda', 'compute', 'server']],
    ['Storage / database e.g. S3 / RDS', ['s3', 'rds', 'storage', 'database']],
    ['Why: scale and pay as you use', ['scale', 'pay', 'cost', 'demand']],
  ]],
  OOP: ['OOP', 'What is OOP? Explain encapsulation and inheritance with one example.', 'Definition, then two pillars.', 'Class is design, object is real thing.', [
    ['Code organised as classes and objects', ['class', 'object']],
    ['Encapsulation hides internal data', ['encapsulation', 'hide', 'private', 'data']],
    ['Inheritance reuses parent class', ['inheritance', 'parent', 'reuse', 'extends']],
    ['Example given', ['example', 'car', 'student', 'animal']],
  ]],
  Excel: ['Excel', 'What is Excel used for in data work? Explain a formula or pivot table.', 'Use, then one feature.', 'Rows, columns, formulas.', [
    ['Spreadsheet for table data', ['spreadsheet', 'table', 'rows', 'columns']],
    ['Formulas calculate values', ['formula', 'calculate', 'sum', 'average']],
    ['Pivot / filter summarises data', ['pivot', 'filter', 'summar', 'group']],
    ['Example given', ['sales', 'marks', 'example', 'report']],
  ]],
  'Power BI': ['Power BI', 'What is Power BI? How does a dashboard help a company?', 'Definition, then why dashboard.', 'Charts from business data.', [
    ['Business intelligence / dashboard tool', ['dashboard', 'business', 'report', 'visual']],
    ['Connects to data sources', ['connect', 'source', 'excel', 'database', 'data']],
    ['Charts update with fresh data', ['refresh', 'update', 'chart', 'live']],
    ['Helps decisions with numbers', ['decision', 'insight', 'sales', 'trend']],
  ]],
  TensorFlow: ['TensorFlow', 'What is TensorFlow? How do you train a model with it?', 'Definition, then training steps.', 'Define model, feed data, adjust weights.', [
    ['Library for machine / deep learning', ['librar', 'deep learning', 'neural', 'model']],
    ['Model learns from training data', ['train', 'data', 'learn']],
    ['Loss and optimiser update weights', ['loss', 'optim', 'weight', 'gradient']],
    ['Example use', ['image', 'prediction', 'example', 'classification']],
  ]],
  PyTorch: ['PyTorch', 'What is PyTorch? What is a tensor?', 'Definition, then tensor.', 'Tensor is a multi-dimension array.', [
    ['Deep learning library / framework', ['deep learning', 'librar', 'framework', 'neural']],
    ['Tensor = multi-dimension array of numbers', ['tensor', 'array', 'dimension', 'number']],
    ['Autograd calculates gradients', ['autograd', 'gradient', 'backward']],
    ['Example use', ['image', 'model', 'example', 'training']],
  ]],
  'scikit-learn': ['scikit-learn', 'What is scikit-learn? How do you train and test a model with it?', 'Definition, then steps.', 'Fit on train, predict on test.', [
    ['Machine learning library for Python', ['machine learning', 'librar', 'python']],
    ['Fit model on training data', ['fit', 'train', 'data']],
    ['Predict and measure accuracy on test data', ['predict', 'accuracy', 'test', 'score']],
    ['Example algorithm', ['regression', 'classification', 'tree', 'example']],
  ]],
  Express: ['Express', 'What is Express? How does a route handle a request?', 'Definition, then route flow.', 'Request comes, route replies.', [
    ['Web framework for Node.js', ['framework', 'node', 'server', 'backend']],
    ['Routes match URL and method', ['route', 'url', 'get', 'post', 'method']],
    ['Middleware runs between request and response', ['middleware', 'request', 'response']],
    ['Example endpoint', ['endpoint', 'example', '/users', 'api']],
  ]],
  Angular: ['Angular', 'What is Angular? How is it different from React?', 'Definition, then difference.', 'Full framework vs library.', [
    ['Frontend framework by Google', ['framework', 'google', 'frontend']],
    ['Components with TypeScript', ['component', 'typescript']],
    ['Built-in routing / forms / http', ['routing', 'forms', 'http', 'built-in', 'builtin']],
    ['React is a library, Angular is a framework', ['library', 'framework', 'difference']],
  ]],
  Vue: ['Vue', 'What is Vue? Why do developers like it for web pages?', 'Definition, then why.', 'Reactive data updates the page.', [
    ['Frontend framework for user interfaces', ['framework', 'ui', 'user interface', 'frontend']],
    ['Reactive data updates view automatically', ['reactive', 'update', 'automatically', 'data']],
    ['Components reuse page pieces', ['component', 'reuse']],
    ['Example given', ['example', 'form', 'list', 'page']],
  ]],
  Flutter: ['Flutter', 'What is Flutter? How does one code base run on Android and iOS?', 'Definition, then how.', 'Widgets drawn by its own engine.', [
    ['UI toolkit by Google for apps', ['google', 'app', 'ui', 'toolkit']],
    ['One Dart code base, many platforms', ['dart', 'android', 'ios', 'platform', 'single']],
    ['Everything is a widget', ['widget']],
    ['Hot reload speeds development', ['hot reload', 'fast', 'develop']],
  ]],
  Django: ['Django', 'What is Django? Explain model, view and template.', 'Definition, then MVT.', 'Model data, view logic, template page.', [
    ['Python web framework', ['python', 'framework', 'web']],
    ['Model defines database structure', ['model', 'database', 'table']],
    ['View handles request logic', ['view', 'logic', 'request']],
    ['Template shows the page', ['template', 'html', 'page']],
  ]],
  Flask: ['Flask', 'What is Flask? When do you choose it over Django?', 'Definition, then choice.', 'Small and light vs full framework.', [
    ['Light Python web framework', ['python', 'framework', 'light', 'micro']],
    ['Routes handle URLs', ['route', 'url', 'request']],
    ['Choose for small apps / APIs', ['small', 'api', 'simple', 'choose']],
    ['Example given', ['example', 'endpoint', 'app']],
  ]],
  FastAPI: ['FastAPI', 'What is FastAPI? Why is it called fast?', 'Definition, then why fast.', 'Async plus automatic validation.', [
    ['Python framework to build APIs', ['python', 'api', 'framework']],
    ['Async support handles many requests', ['async', 'request', 'concurrent']],
    ['Type hints validate data automatically', ['type', 'validat', 'pydantic']],
    ['Auto API documentation', ['documentation', 'docs', 'swagger', 'openapi']],
  ]],
  'Agentic AI': ['Agentic AI', 'What is an AI agent? How does it plan and use tools?', 'Definition, then plan and tools.', 'Goal, plan, act, check.', [
    ['AI system that works toward a goal', ['goal', 'task', 'autonomous', 'agent']],
    ['Plans steps before acting', ['plan', 'steps', 'decide']],
    ['Uses tools / APIs to act', ['tool', 'api', 'search', 'call']],
    ['Checks result and corrects itself', ['check', 'result', 'correct', 'feedback']],
  ]],
  'Prompt Engineering': ['Prompt Engineering', 'What is prompt engineering? How do you write a good prompt?', 'Definition, then good prompt rules.', 'Clear task, context, format, example.', [
    ['Designing input instructions for an LLM', ['prompt', 'instruction', 'llm', 'input']],
    ['Clear task and context', ['clear', 'task', 'context']],
    ['Output format specified', ['format', 'json', 'list', 'structure']],
    ['Example improves output', ['example', 'few-shot', 'sample']],
  ]],
  'Hybrid Search': ['Hybrid Search', 'What is hybrid search? Why combine keyword search and vector search?', 'Definition, then why combine.', 'Exact words plus meaning.', [
    ['Combines keyword and vector search', ['keyword', 'vector', 'combine', 'both']],
    ['Keyword finds exact terms like names / codes', ['exact', 'term', 'bm25', 'name']],
    ['Vector finds similar meaning', ['meaning', 'similar', 'embedding', 'semantic']],
    ['Merged ranking gives better results', ['rank', 'result', 'better', 'score']],
  ]],
  'Next.js': ['Next.js', 'What is Next.js? What is server-side rendering?', 'Definition, then SSR.', 'Page made on server first.', [
    ['React framework for web apps', ['react', 'framework', 'web']],
    ['SSR renders page on server', ['server', 'render', 'ssr']],
    ['Faster first load / better SEO', ['fast', 'seo', 'load', 'google']],
    ['File-based routing', ['routing', 'file', 'page', 'route']],
  ]],
  Vercel: ['Vercel', 'What is Vercel? How does deployment work from GitHub?', 'Definition, then deploy flow.', 'Push code, site goes live.', [
    ['Hosting platform for frontend apps', ['hosting', 'frontend', 'deploy', 'platform']],
    ['Connects GitHub repo, builds on push', ['github', 'push', 'build', 'automatic']],
    ['Preview link for every change', ['preview', 'link', 'branch']],
    ['Environment variables hold secrets', ['environment', 'variable', 'secret', 'env']],
  ]],
  Render: ['Render', 'What is Render? Why does a free backend sleep, and how do you handle it?', 'Definition, then sleep problem.', 'No traffic, server pauses.', [
    ['Cloud platform to host backend services', ['cloud', 'backend', 'host', 'server']],
    ['Free service sleeps when idle', ['sleep', 'idle', 'free', 'pause']],
    ['First request is slow while waking', ['slow', 'wake', 'first request', 'delay']],
    ['Handle with retry / loading message', ['retry', 'loading', 'wait', 'timeout']],
  ]],
  Supabase: ['Supabase', 'What is Supabase? How is it different from Firebase?', 'Definition, then difference.', 'Postgres SQL vs NoSQL documents.', [
    ['Backend platform with Postgres database', ['postgres', 'database', 'backend']],
    ['Auth, storage and APIs included', ['auth', 'storage', 'api']],
    ['SQL tables and relations', ['sql', 'table', 'relation']],
    ['Firebase is NoSQL documents', ['firebase', 'nosql', 'document']],
  ]],
  'Tailwind CSS': ['Tailwind CSS', 'What is Tailwind CSS? How is utility-first styling different from normal CSS?', 'Definition, then difference.', 'Small classes directly in HTML.', [
    ['Utility-first CSS framework', ['utility', 'css', 'framework', 'class']],
    ['Style with small classes in markup', ['class', 'html', 'markup', 'small']],
    ['Responsive prefixes for screen sizes', ['responsive', 'screen', 'mobile', 'md:']],
    ['Example class given', ['flex', 'p-4', 'text-', 'example']],
  ]],
  Vite: ['Vite', 'What is Vite? Why is it faster than older bundlers?', 'Definition, then why fast.', 'Serves modules directly in development.', [
    ['Build tool / dev server for frontend', ['build', 'dev server', 'frontend', 'tool']],
    ['Native ES modules in development', ['module', 'es', 'browser', 'native']],
    ['Hot module replacement updates instantly', ['hot', 'hmr', 'instant', 'update']],
    ['Production build is optimised', ['production', 'optim', 'bundle']],
  ]],
  Postman: ['Postman', 'What is Postman? How do you test an API with it?', 'Definition, then testing steps.', 'Send request, check response.', [
    ['Tool to test APIs', ['test', 'api', 'tool']],
    ['Send GET / POST with headers and body', ['get', 'post', 'header', 'body', 'request']],
    ['Check status code and JSON response', ['status', 'json', 'response', '200']],
    ['Collections / environments reuse tests', ['collection', 'environment', 'reuse', 'variable']],
  ]],
};

// Short label for quoting resume items inside a spoken question.
function shortLabel(text: string, max = 52): string {
  const clean = text.replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).trim();
}

function significantWords(text: string): string[] {
  const stop = new Set(['with', 'from', 'that', 'this', 'your', 'have', 'been', 'were', 'india', 'nationwide']);
  return [...new Set(text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w)))].slice(0, 6);
}

// One question each from achievements, experience, graduation, strengths —
// only when the resume actually shows them (never invented).
function personalQuestions(profile: ResumeProfile): InterviewQuestion[] {
  const out: InterviewQuestion[] = [];
  const exp = profile.experience?.[0];
  if (exp && (exp.company || exp.role)) {
    const where = exp.role && exp.company
      ? `as ${shortLabel(exp.role, 34)} at ${shortLabel(exp.company, 28)}`
      : `at ${shortLabel(exp.company || exp.role, 34)}`;
    const years = exp.years ? ` for ${exp.years}` : '';
    out.push({
      id: 'experience-0', topic: 'Experience', source: 'experience', resumeRef: shortLabel(exp.company || exp.role, 40),
      question: `You worked ${where}${years}. What was your main work there?`,
      explain: 'Tell your daily work, your team, and one result you are proud of.',
      hint: 'Start with your role, then one real task, then the result.',
      keyPoints: [
        { label: 'Main responsibilities', keywords: ['built', 'developed', 'led', 'managed', 'worked', 'responsib', 'designed', 'shipped'] },
        { label: 'Team / company context', keywords: ['team', 'company', 'client', 'users', 'students', ...significantWords(exp.company)] },
        { label: 'Result / impact', keywords: ['result', 'live', 'improved', 'users', 'delivered', 'launched', 'impact'] },
        { label: 'Skills used', keywords: ['python', 'react', 'java', 'sql', 'api', 'ai', 'javascript', 'firebase'] },
      ],
    });
  }
  const achievement = profile.achievements?.[0];
  if (achievement) {
    out.push({
      id: 'achievement-0', topic: 'Achievement', source: 'achievement', resumeRef: shortLabel(achievement, 52),
      question: `Tell me about this achievement: "${shortLabel(achievement)}". How did you do it?`,
      explain: 'What was the achievement, what did you personally do, and what did you learn?',
      hint: 'Name the event, your contribution, and the final result.',
      keyPoints: [
        { label: 'Names the achievement', keywords: significantWords(achievement) },
        { label: 'Your personal contribution', keywords: ['i ', 'my role', 'i built', 'i did', 'contribut', 'worked'] },
        { label: 'Challenge faced', keywords: ['challenge', 'difficult', 'problem', 'hard', 'time'] },
        { label: 'Result / learning', keywords: ['learned', 'result', 'finalist', 'selected', 'won', 'proud'] },
      ],
    });
  }
  const edu = profile.education?.[0];
  if (edu && edu.degree) {
    const degree = shortLabel(
      edu.degree.replace(/computer science engineering/i, 'CSE').replace(/data science/i, 'DS'), 44);
    const yearPart = edu.year ? (edu.expected ? `, graduating in ${edu.year}` : ` in ${edu.year}`) : '';
    out.push({
      id: 'education-0', topic: 'Education', source: 'education', resumeRef: shortLabel(`${degree}${edu.institution ? ` at ${edu.institution}` : ''}`, 60),
      question: edu.expected
        ? `You are doing ${degree}${edu.institution ? ` at ${shortLabel(edu.institution, 40)}` : ''}${yearPart}. Which subject helped you most, and why?`
        : `You completed ${degree}${edu.institution ? ` at ${shortLabel(edu.institution, 40)}` : ''}${yearPart}. Which subject helped you most, and why?`,
      explain: 'Name one subject from your graduation and connect it to your work or projects.',
      hint: 'Pick a subject you used in a real project.',
      keyPoints: [
        { label: 'Names a subject', keywords: ['subject', 'programming', 'database', 'machine learning', 'data', 'computer', 'maths', 'java', 'python'] },
        { label: 'Why it helped', keywords: ['helped', 'useful', 'because', 'learned', 'understand'] },
        { label: 'Used in project / work', keywords: ['project', 'work', 'built', 'used', 'applied'] },
        { label: 'Future goal', keywords: ['goal', 'want', 'job', 'career', 'learn', 'grow'] },
      ],
    });
  }
  const strength = profile.strengths?.[0];
  if (strength) {
    out.push({
      id: 'strength-0', topic: 'Strength', source: 'strength', resumeRef: shortLabel(strength, 40),
      question: `Your resume shows strength in ${shortLabel(strength, 40)}. Give one real example.`,
      explain: 'Do not only name the strength. Tell one real situation where you used it.',
      hint: 'Situation, your action, then the result.',
      keyPoints: [
        { label: 'Real example / situation', keywords: ['example', 'when', 'time', 'project', 'team', 'students'] },
        { label: 'Action you took', keywords: ['i ', 'led', 'helped', 'built', 'taught', 'solved', 'organised', 'organized'] },
        { label: 'Result', keywords: ['result', 'finished', 'delivered', 'improved', 'success', 'learned'] },
        { label: 'Why it matters for the job', keywords: ['job', 'company', 'team', 'work', 'help'] },
      ],
    });
  }
  return out;
}

/** Nearby topics for a role, used after its main ones when there is no resume. */
const EXTRA_TOPICS: Record<InterviewRole, string[]> = {
  'ai-engineer': ['SQL', 'REST API', 'Git', 'Data Structures'],
  frontend: ['Git', 'REST API', 'Firebase', 'Node.js'],
  backend: ['DBMS', 'Git', 'Data Structures'],
  'full-stack': ['Git', 'HTML', 'CSS', 'Firebase', 'TypeScript'],
  'data-science': ['Data Structures', 'Git', 'DBMS'],
  java: ['REST API', 'Git'],
  python: ['Pandas', 'REST API', 'Git', 'DBMS'],
};

export function isResumeQuestionsCommand(text: string): boolean {
  const t = ` ${text.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ')} `;
  return /\b(ask|give|start|switch|change|move|next)\b[^.]{0,40}\b(resume|cv)\b/.test(t)
    || /\bquestions?\b[^.]{0,30}\b(based on|from|about)\b[^.]{0,20}\b(my )?(resume|cv)\b/.test(t)
    || /\b(resume|cv) (based )?questions?\b/.test(t)
    || /\bna resume\b/.test(t)
    || /\b(ask|give|start)\b[^.]{0,40}\b(technical|theoretical|theory|skill)\b[^.]{0,30}\bquestions?\b/.test(t)
    || /\b(technical|theoretical) questions?\b[^.]{0,30}\b(skills?|resume|cv)\b/.test(t);
}

// Specific follow-up: always names the exact resume item of the current
// question and asks a concrete dimension of THAT item — never the generic
// "add one more point about this". It does not name the missing rubric
// point, so it cannot leak the scored answer.
export function resumeFollowUp(current: InterviewQuestion, missingLabels: string[]): InterviewQuestion {
  const ref = current.resumeRef || current.topic.replace(/^Project:\s*/, '');
  const bySource: Record<string, string> = {
    project: `In your project "${ref}", what was the hardest part you personally solved, and what was the result?`,
    experience: `At ${ref}, tell me one real task you personally handled, the skills you used, and the result.`,
    achievement: `For "${ref}", what was your personal contribution, and what did you learn from it?`,
    education: `From ${ref}, give one subject you actually used in a project or job, with that example.`,
    strength: `You mentioned ${ref} in your resume. Tell one difficult situation where you used it, and the result.`,
    skill: `Let us stay on ${ref} theory. Explain how ${ref} works step by step, why we use it, and give one clear example.`,
    role: `Give one real example of ${ref} from your studies or work, and the result.`,
  };
  return {
    ...current,
    id: `${current.id}-followup`,
    topic: `${current.topic} (follow-up)`,
    question: bySource[current.source] || bySource.role,
    explain: current.source === 'skill'
      ? `Theory only about ${ref}: how it works, why it is used, one example.`
      : `Answer only about ${ref}: your action, then the result.`,
    hint: current.source === 'skill'
      ? 'How it works first, then why it is useful, then one example.'
      : 'Situation, your action, then the result.',
    keyPoints: current.keyPoints.filter((k) => missingLabels.includes(k.label)),
  };
}

export function buildInterview(
  role: InterviewRole,
  level: InterviewLevel,
  profile: ResumeProfile,
): InterviewQuestion[] {
  const count = level === 'beginner' ? 6 : level === 'intermediate' ? 8 : 10;
  const hasResume = Boolean(profile.skills.length || profile.projects.length
    || profile.achievements?.length || profile.experience?.length
    || profile.education?.length || profile.strengths?.length);
  const skillPriority: Record<InterviewRole, string[]> = {
    'ai-engineer': ['RAG', 'LLM', 'Generative AI', 'Machine Learning', 'Python'],
    frontend: ['React', 'JavaScript', 'TypeScript', 'CSS', 'HTML'],
    backend: ['Node.js', 'REST API', 'SQL', 'Firebase', 'Python', 'Java'],
    'full-stack': ['React', 'Node.js', 'REST API', 'SQL', 'JavaScript'],
    'data-science': ['Machine Learning', 'Python', 'Pandas', 'SQL'],
    java: ['Java', 'SQL', 'DBMS', 'Data Structures'],
    python: ['Python', 'SQL', 'Data Structures', 'Machine Learning'],
  };
  if (!hasResume) {
    // Each role has four questions of its own. Its main topics fill the rest,
    // so every level has the number of questions it promises.
    const items = [...ROLE_QUESTIONS[role]];
    for (const topic of [...skillPriority[role], ...EXTRA_TOPICS[role]]) {
      const item = SKILL_QUESTIONS[topic];
      if (item && !items.some((x) => x[1] === item[1])) items.push(item);
    }
    return items.slice(0, count).map((item, i) => q('role', i, item));
  }
  // Resume present: EVERY question cites an exact resume item. No generic
  // role-bank filler. Deeper variants of the same item fill longer plans.
  const skills = [...profile.skills].sort((a, b) => {
    const rank = (x: string) => { const i = skillPriority[role].indexOf(x); return i === -1 ? 99 : i; };
    return rank(a) - rank(b);
  });
  const anchor = profile.projects[0] || profile.experience?.[0]?.company || '';
  // Technical THEORETICAL questions from resume skills: definition, how it
  // works, why it is used, one example. The curated bank gives each skill
  // its own theory question + fixed rubric; variant 1 goes one level deeper
  // (problem it solves, example, limitation) on the same resume skill.
  const skillQ = (skill: string, i: number, variant: number): InterviewQuestion => {
    const bank = SKILL_QUESTIONS[skill];
    const base = bank ? q('skill', i, bank) : null;
    if (variant === 0) {
      return {
        id: `skill-${skill.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-theory`,
        topic: skill, source: 'skill', resumeRef: skill,
        question: base
          ? `${['Your resume lists', 'Let us talk about', 'From your resume,', 'You have mentioned'][Math.abs(i) % 4]} ${skill}${Math.abs(i) % 4 === 2 ? ' first.' : '.'} ${base.question}`
          : `Your resume lists ${skill}. What is ${skill}? Explain how it works and why it is used, with one example.`,
        explain: `Answer in theory order: definition of ${skill}, how it works, why it is used, then one example.`,
        hint: 'Definition first, then how it works, then why it is useful, then one example.',
        keyPoints: base?.keyPoints || [
          { label: 'Definition', keywords: ['is a', 'means', 'used to', 'tool', 'language', 'framework', 'library'] },
          { label: 'How it works', keywords: ['works', 'step', 'process', 'input', 'output'] },
          { label: 'Why it is used', keywords: ['because', 'helps', 'useful', 'fast', 'easy', 'problem'] },
          { label: 'Example', keywords: ['example', 'for example', 'like'] },
        ],
      };
    }
    return {
      id: `skill-${skill.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-theory-deep`,
      topic: skill, source: 'skill', resumeRef: skill,
      question: `Your resume lists ${skill}. What problem does ${skill} solve, where should we use it, and what is one limitation of ${skill}? Give one example.`,
      explain: `Theory only about ${skill}: problem, correct use, one limitation, one example.`,
      hint: 'Problem first, then where to use it, then one limitation, then one example.',
      keyPoints: [
        { label: 'Problem it solves', keywords: ['problem', 'solve', 'need', 'difficult', 'manual'] },
        { label: 'Where to use it', keywords: ['use', 'when', 'project', 'app', 'website', 'data'] },
        { label: 'One limitation', keywords: ['limitation', 'limit', 'drawback', 'cost', 'slow', 'not good', 'problem'] },
        { label: 'Example', keywords: ['example', 'for example', 'like'] },
      ],
    };
  };
  const projectQ = (name: string, i: number, variant: number): InterviewQuestion => ({
    id: `project-${i}-${variant}`, topic: `Project: ${name}`, source: 'project', resumeRef: name,
    question: variant === 0
      ? `Tell me about your project "${name}". What problem does it solve, and who uses it?`
      : variant === 1
        ? `In your project "${name}", what was your personal role and which technologies did you use?`
        : `In your project "${name}", what was the hardest problem, how did you solve it, and what was the result?`,
    explain: `Answer only about ${name}: problem, your work, then the result.`,
    hint: 'User problem, your action, then the result.',
    keyPoints: [
      { label: 'Problem / user need', keywords: ['problem', 'user', 'need', 'help', 'student', 'customer'] },
      { label: 'What you built', keywords: ['built', 'made', 'developed', 'feature', 'app', 'website', 'system'] },
      { label: 'Tech stack used', keywords: ['react', 'python', 'java', 'firebase', 'node', 'sql', 'api', 'javascript', 'rag', 'llm'] },
      { label: 'Your role / result', keywords: ['i ', 'my role', 'team', 'live', 'users', 'result', 'learned', 'solved'] },
    ],
  });
  const personal = personalQuestions(profile);
  const deeper: InterviewQuestion[] = personal.map((item) => ({
    ...item, id: `${item.id}-deep`,
    question: item.source === 'experience'
      ? `At ${item.resumeRef}, what was the hardest problem you faced, how did you solve it, and what changed after that?`
      : item.source === 'achievement'
        ? `For "${item.resumeRef}", what challenge did you face and what would you do better next time?`
        : item.source === 'education'
          ? `From ${item.resumeRef}, which project or job used your studies most? Tell that example.`
          : `Your resume shows ${item.resumeRef}. Tell one difficult situation where it helped your team, and the result.`,
  }));
  // Round-robin first variants, then deeper variants, until the plan fills.
  const first: InterviewQuestion[] = [];
  const exp = personal.find((x) => x.source === 'experience');
  const ach = personal.find((x) => x.source === 'achievement');
  const edu = personal.find((x) => x.source === 'education');
  const str = personal.find((x) => x.source === 'strength');
  if (exp) first.push(exp);
  if (skills[0]) first.push(skillQ(skills[0], 0, 0));
  if (skills[1]) first.push(skillQ(skills[1], 1, 0));
  if (profile.projects[0]) first.push(projectQ(profile.projects[0], 0, 0));
  if (skills[2]) first.push(skillQ(skills[2], 2, 0));
  if (ach) first.push(ach);
  if (skills[3]) first.push(skillQ(skills[3], 3, 0));
  if (edu) first.push(edu);
  const rest: InterviewQuestion[] = [
    ...skills.slice(4).map((sk, i) => skillQ(sk, i + 4, 0)),
    ...(str ? [str] : []),
    ...(profile.projects[1] ? [projectQ(profile.projects[1], 1, 0)] : []),
    ...profile.projects.slice(2).map((n, i) => projectQ(n, i + 2, 0)),
    ...skills.map((sk, i) => skillQ(sk, i, 1)),
    ...deeper,
    ...profile.projects.map((n, i) => projectQ(n, i, 1)),
    ...profile.projects.map((n, i) => projectQ(n, i, 2)),
  ];
  const picked: InterviewQuestion[] = [];
  const seen = new Set<string>();
  for (const item of [...first, ...rest]) {
    if (picked.length >= count) break;
    if (seen.has(item.id)) continue;
    seen.add(item.id); picked.push(item);
  }
  return picked;
}

// ── Rubric scoring: synonyms + typo tolerance + partial credit ─────────────
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

const NEGATION_BEFORE = /\b(not|no|never|without|don't|doesn't|isn't|aren't|cannot|can't|won't|is not|does not|do not)\b[^.]*$/;
function keywordHit(answerLower: string, answerTokens: string[], keyword: string): boolean {
  const kw = keyword.toLowerCase();
  // Negation-aware: "RAG does not search documents" must not score the
  // retrieval point. Only a non-negated occurrence counts.
  let idx = answerLower.indexOf(kw);
  let sawExact = false;
  while (idx !== -1) {
    sawExact = true;
    const before = answerLower.slice(Math.max(0, idx - 40), idx);
    if (!NEGATION_BEFORE.test(before)) return true;
    idx = answerLower.indexOf(kw, idx + kw.length);
  }
  if (sawExact) return false; // every exact mention was negated
  // Typo tolerance for single words of length >= 5 (edit distance 1,
  // or 2 for long words). Short words must match exactly (in includes()).
  if (!kw.includes(' ') && kw.length >= 5) {
    const maxDist = kw.length >= 9 ? 2 : 1;
    return answerTokens.some(
      (t) => Math.abs(t.length - kw.length) <= maxDist && editDistance(t, kw) <= maxDist,
    );
  }
  return false;
}

export function scoreAnswer(question: InterviewQuestion, answer: string): AnswerScore {
  const trimmed = answer.trim();
  const lower = ` ${trimmed.toLowerCase()} `;
  const tokens = lower.split(/[^a-z0-9+#.]+/).filter(Boolean);
  const matched: string[] = [];
  const missing: string[] = [];
  for (const point of question.keyPoints) {
    const hit = point.keywords.some((kw) => keywordHit(lower, tokens, kw));
    (hit ? matched : missing).push(point.label);
  }
  const words = tokens.length;
  const coverage = question.keyPoints.length ? matched.length / question.keyPoints.length : 0;
  const offTopic = matched.length === 0;
  let score = 0;
  if (!offTopic && words >= 3) {
    // Coverage is the score; a small clarity bonus for a developed answer.
    score = coverage * 9 + (words >= 25 ? 1 : words >= 12 ? 0.5 : 0);
    // Anti keyword-stuffing: a repeated keyword list is not an answer.
    const uniqueRatio = new Set(tokens).size / Math.max(1, words);
    const commaList = (trimmed.match(/,/g) || []).length >= 6 && !/[.!?]/.test(trimmed);
    if ((words >= 12 && uniqueRatio < 0.5) || commaList) score = Math.min(score, 4);
    score = Math.min(10, Math.round(score * 10) / 10);
  }
  const feedback = words < 3
    ? 'Answer is too short. Please speak or write 2-3 lines.'
    : offTopic
      ? 'This answer does not match the question. Read the question again and try with the hint.'
      : coverage >= 0.99
        ? 'Very good. You covered all key points.'
        : coverage >= 0.6
          ? 'Good start. Add the missing points below to make it complete.'
          : 'Partly correct. Learn the missing points below and try again.';
  return { score, matched, missing, feedback, offTopic };
}

export interface TopicBreakdown { topic: string; score: number; max: number }
export function summarise(
  questions: InterviewQuestion[],
  scores: AnswerScore[],
): { total: number; max: number; percent: number; breakdown: TopicBreakdown[]; weakTopics: string[] } {
  const breakdown = questions.map((question, i) => ({
    topic: question.topic, score: scores[i]?.score ?? 0, max: 10,
  }));
  const total = Math.round(breakdown.reduce((s, b) => s + b.score, 0) * 10) / 10;
  const max = questions.length * 10;
  const percent = max ? Math.round((total / max) * 100) : 0;
  const weakTopics = breakdown.filter((b) => b.score < 6).map((b) => b.topic);
  return { total, max, percent, breakdown, weakTopics };
}


// ── Client-side PDF text extraction ─────────────────────────────────────────
// Real resumes (Word/LibreOffice/Google Docs) use compressed streams,
// hex strings <...> Tj/TJ and custom font encodings where glyph codes are
// NOT ASCII — each font carries a /ToUnicode CMap mapping codes to real
// characters. A literal-string-only scan returns '' for those files
// (verified on a real resume PDF), so we parse objects, build the
// font -> ToUnicode map, decompress FlateDecode streams and decode
// hex + literal strings with the current font (Tf) tracked.
// Fully guarded: any failure returns '' so paste fallback works.

type CMap = Map<number, string>;

function parseCMap(content: string): CMap {
  const map: CMap = new Map();
  const decodeDst = (hex: string): string => {
    let out = '';
    for (let i = 0; i + 4 <= hex.length; i += 4) {
      out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return out;
  };
  for (const block of content.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      map.set(parseInt(m[1], 16), decodeDst(m[2]));
    }
  }
  for (const block of content.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      if (m[4]) {
        const base = parseInt(m[4].slice(-4), 16);
        const prefix = m[4].length > 4 ? decodeDst(m[4].slice(0, -4)) : '';
        for (let c = lo; c <= hi && c - lo < 512; c++) {
          map.set(c, prefix + String.fromCharCode(base + (c - lo)));
        }
      } else if (m[5]) {
        const dsts = [...m[5].matchAll(/<([0-9A-Fa-f]+)>/g)];
        dsts.forEach((d, i) => map.set(lo + i, decodeDst(d[1])));
      }
    }
  }
  return map;
}

function decodePdfBytes(bytes: number[], cmap: CMap | undefined): string {
  if (!cmap || cmap.size === 0) {
    return bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : b === 10 || b === 13 ? '\n' : '')).join('');
  }
  const twoByte = [...cmap.keys()].some((k) => k > 0xff);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (twoByte && i + 1 < bytes.length) {
      const code2 = (bytes[i] << 8) | bytes[i + 1];
      if (cmap.has(code2)) { out += cmap.get(code2); i++; continue; }
    }
    out += cmap.get(bytes[i]) ?? '';
  }
  return out;
}

function literalStringBytes(s: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      const next = s[++i];
      if (next === 'n') bytes.push(10);
      else if (next === 'r') bytes.push(13);
      else if (next === 't') bytes.push(9);
      else if (next >= '0' && next <= '7') {
        let oct = next;
        while (oct.length < 3 && i + 1 < s.length && s[i + 1] >= '0' && s[i + 1] <= '7') oct += s[++i];
        bytes.push(parseInt(oct, 8) & 0xff);
      } else if (next !== '\n' && next !== '\r') bytes.push(next.charCodeAt(0) & 0xff);
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }
  return bytes;
}

function hexStringBytes(hex: string): number[] {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, '');
  const padded = clean.length % 2 ? `${clean}0` : clean;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) bytes.push(parseInt(padded.slice(i, i + 2), 16));
  return bytes;
}

/** Decode one content stream. fontCMaps: resource name (F1) -> CMap. */
export function extractPdfStreamText(
  content: string,
  fontCMaps: Record<string, CMap> = {},
): string {
  const chunks: string[] = [];
  let currentFont = '';
  const tokenRe = /\/(F\w+)\s+[\d.]+\s+Tf|\((?:\\.|[^()\\])*\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(?:Tj|'|")|\[((?:[^\[\]]|\((?:\\.|[^()\\])*\))*)\]\s*TJ|(-?[\d.]+)\s+(-?[\d.]+)\s+T[dD]|\bT\*/g;
  let t: RegExpExecArray | null;
  while ((t = tokenRe.exec(content)) !== null) {
    const cmap = fontCMaps[currentFont];
    if (t[1]) { currentFont = t[1]; continue; }
    if (t[2] !== undefined) { chunks.push(decodePdfBytes(hexStringBytes(t[2]), cmap)); continue; }
    if (t[3] !== undefined) {
      const inner = t[3];
      const partRe = /\((?:\\.|[^()\\])*\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
      let p: RegExpExecArray | null;
      while ((p = partRe.exec(inner)) !== null) {
        if (p[1] !== undefined) chunks.push(decodePdfBytes(hexStringBytes(p[1]), cmap));
        else if (p[2] !== undefined) { if (parseFloat(p[2]) < -120) chunks.push(' '); }
        else chunks.push(decodePdfBytes(literalStringBytes(p[0].slice(1, -1)), cmap));
      }
      continue;
    }
    if (t[4] !== undefined || t[0] === 'T*') { chunks.push('\n'); continue; }
    const lit = t[0].match(/^\((?:\\.|[^()\\])*\)/);
    if (lit) chunks.push(decodePdfBytes(literalStringBytes(lit[0].slice(1, -1)), cmap));
  }
  return chunks.join('');
}

interface PdfObject { dict: string; stream?: string }

function parsePdfObjects(raw: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const objRe = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(raw)) !== null) {
    const body = m[2];
    const streamMatch = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);
    objects.set(parseInt(m[1], 10), {
      dict: streamMatch ? body.slice(0, streamMatch.index) : body,
      stream: streamMatch?.[1],
    });
  }
  return objects;
}

// TextDecoder('latin1') is really windows-1252 in browsers: bytes like
// 0x9C become U+0153 and charCodeAt & 0xff then corrupts compressed
// streams. Always convert bytes <-> latin1 manually.
function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

async function inflateLatin1(content: string): Promise<string> {
  try {
    const bytes = Uint8Array.from(content, (c) => c.charCodeAt(0) & 0xff);
    const ds = new (globalThis as any).DecompressionStream('deflate');
    const decompressed = await new Response(
      new Blob([bytes]).stream().pipeThrough(ds),
    ).arrayBuffer();
    return bytesToLatin1(new Uint8Array(decompressed));
  } catch {
    return content;
  }
}

function buildFontCMaps(
  objects: Map<number, PdfObject>,
  streamOf: (num: number) => string | undefined,
): Record<string, CMap> {
  const fontCMaps: Record<string, CMap> = {};
  for (const obj of objects.values()) {
    for (const m of obj.dict.matchAll(/\/(F\w+)\s+(\d+)\s+\d+\s+R/g)) {
      const fontObj = objects.get(parseInt(m[2], 10));
      const tu = fontObj?.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
      const cmapStream = tu ? streamOf(parseInt(tu[1], 10)) : undefined;
      if (cmapStream && cmapStream.includes('begincmap')) {
        fontCMaps[m[1]] = parseCMap(cmapStream);
      }
    }
  }
  return fontCMaps;
}

async function pdfTextFromRaw(raw: string): Promise<string> {
  const objects = parsePdfObjects(raw);
  const streams = new Map<number, string>();
  for (const [num, obj] of objects) {
    if (obj.stream !== undefined) streams.set(num, await inflateLatin1(obj.stream));
  }
  const fontCMaps = buildFontCMaps(objects, (num) => streams.get(num));
  const pieces: string[] = [];
  for (const content of streams.values()) {
    if (/\bBT\b/.test(content) && /(Tj|TJ)/.test(content)) {
      pieces.push(extractPdfStreamText(content, fontCMaps));
    }
  }
  if (!pieces.length) pieces.push(extractPdfStreamText(raw, fontCMaps));
  return pieces.join('\n')
    .replace(/[\uF000-\uF8FF]/g, '•') // private-use bullet glyphs
    .replace(/\n•\n/g, '\n• ') // bullet alone on a line joins its text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractPdfTextFromRaw(raw: string): string {
  try {
    const objects = parsePdfObjects(raw);
    const fontCMaps = buildFontCMaps(objects, (num) => objects.get(num)?.stream);
    const pieces: string[] = [];
    let sawStream = false;
    for (const obj of objects.values()) {
      if (obj.stream && /\bBT\b/.test(obj.stream)) {
        sawStream = true;
        pieces.push(extractPdfStreamText(obj.stream, fontCMaps));
      }
    }
    if (!sawStream) {
      const streamMatch = raw.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);
      pieces.push(extractPdfStreamText(streamMatch ? streamMatch[1] : raw, fontCMaps));
    }
    return pieces.join('\n').replace(/[ \t]+/g, ' ').trim();
  } catch {
    return '';
  }
}

export async function extractPdfText(file: File): Promise<string> {
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const raw = bytesToLatin1(buf);
    return await pdfTextFromRaw(raw);
  } catch {
    return '';
  }
}

// ── Adaptive engine: lightweight ML + reinforcement learning ────────────────
// Honest scope: ML = TF-IDF/rubric skill extraction & scoring above.
// RL = contextual bandit (Q-learning style), NOT deep RL. State is
// topic+performance band, actions are easier/same/harder next question,
// reward comes from the answer score. Epsilon-greedy exploration with a
// seeded RNG so behaviour is deterministic in tests. Q-values persist in
// localStorage in the browser; nothing is uploaded.
export type DifficultyAction = 'easier' | 'same' | 'harder';
export type QTable = Record<string, Record<DifficultyAction, number>>;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function questionDifficulty(q: InterviewQuestion): number {
  // 1 easy .. 3 hard, from rubric size + source.
  const base = q.source === 'project' ? 2 : q.source === 'skill' ? 2 : 1;
  return Math.min(3, base + (q.keyPoints.length >= 4 ? 1 : 0));
}

export class AdaptiveEngine {
  qTable: QTable;
  epsilon: number;
  alpha: number;
  private rng: () => number;
  lastAction: DifficultyAction = 'same';
  lastState = '';

  constructor(opts: { seed?: number; epsilon?: number; alpha?: number; qTable?: QTable } = {}) {
    this.rng = mulberry32(opts.seed ?? 42);
    this.epsilon = opts.epsilon ?? 0.15;
    this.alpha = opts.alpha ?? 0.3;
    this.qTable = opts.qTable ?? {};
  }

  stateFor(topic: string, avgScore: number): string {
    const band = avgScore >= 7 ? 'strong' : avgScore >= 4 ? 'mid' : 'weak';
    return `${topic.toLowerCase()}|${band}`;
  }

  private row(state: string): Record<DifficultyAction, number> {
    if (!this.qTable[state]) {
      // Sensible priors: strong -> harder, weak -> easier.
      const band = state.split('|')[1];
      this.qTable[state] = band === 'strong'
        ? { easier: 0, same: 0.2, harder: 0.5 }
        : band === 'weak'
          ? { easier: 0.5, same: 0.2, harder: 0 }
          : { easier: 0.1, same: 0.3, harder: 0.1 };
    }
    return this.qTable[state];
  }

  chooseAction(state: string): DifficultyAction {
    const actions: DifficultyAction[] = ['easier', 'same', 'harder'];
    let action: DifficultyAction;
    if (this.rng() < this.epsilon) {
      action = actions[Math.floor(this.rng() * actions.length)];
    } else {
      const row = this.row(state);
      action = actions.reduce((best, a) => (row[a] > row[best] ? a : best), 'same' as DifficultyAction);
    }
    this.lastAction = action;
    this.lastState = state;
    return action;
  }

  /** Reward from answer score (0-10) + confidence (answer length). */
  rewardFor(score: number, _answerLength = 0): number {
    // Score only: rewarding length teaches padding, not quality.
    return (score - 5) / 5;
  }

  update(state: string, action: DifficultyAction, reward: number): number {
    const row = this.row(state);
    row[action] += this.alpha * (reward - row[action]);
    return row[action];
  }

  /** Reorder remaining questions toward the chosen difficulty. */
  orderRemaining(
    remaining: InterviewQuestion[],
    currentDifficulty: number,
    action: DifficultyAction,
  ): InterviewQuestion[] {
    const target = action === 'harder'
      ? Math.min(3, currentDifficulty + 1)
      : action === 'easier'
        ? Math.max(1, currentDifficulty - 1)
        : currentDifficulty;
    return [...remaining].sort(
      (a, b) => Math.abs(questionDifficulty(a) - target)
        - Math.abs(questionDifficulty(b) - target),
    );
  }
}

// ── Weak answer -> exact KaizenQ course + skills to learn ───────────────────
export interface CourseLink { title: string; slug: string; skills: string[] }
const COURSE_MAP: { match: RegExp; course: CourseLink }[] = [
  { match: /rag|retriev|embedding|vector/i, course: { title: 'Generative AI — From Fundamentals to Real-World Applications', slug: 'generative-ai-agentic-ai', skills: ['RAG', 'LLM', 'Embeddings', 'Prompting'] } },
  { match: /generative|genai|llm|prompt|agent/i, course: { title: 'Generative AI — From Fundamentals to Real-World Applications', slug: 'generative-ai-agentic-ai', skills: ['Generative AI', 'LLM', 'Agents'] } },
  { match: /machine learning|supervised|overfit|model/i, course: { title: 'Machine Learning', slug: 'machine-learning', skills: ['Machine Learning', 'Training Data', 'Evaluation'] } },
  { match: /deep learning|neural|tensorflow|pytorch/i, course: { title: 'Artificial Intelligence (AI/ML)', slug: 'artificial-intelligence', skills: ['Deep Learning', 'Neural Networks'] } },
  { match: /data science|pandas|numpy|statistics|excel|power bi/i, course: { title: 'Data Science', slug: 'data-science', skills: ['Python', 'Pandas', 'Statistics', 'Data Cleaning'] } },
  { match: /python/i, course: { title: 'Python through OOPs', slug: 'python-through-oops', skills: ['Python', 'OOP', 'Functions'] } },
  { match: /java|spring/i, course: { title: 'Java through OOPs', slug: 'java-through-oops', skills: ['Java', 'OOP', 'Collections'] } },
  { match: /react|frontend|html|css|ui/i, course: { title: 'React JS Complete Course', slug: 'react-js-complete-course', skills: ['React', 'Hooks', 'JavaScript', 'CSS'] } },
  { match: /javascript|typescript/i, course: { title: 'JavaScript', slug: 'javascript', skills: ['JavaScript', 'DOM', 'Async'] } },
  { match: /node|backend|api|express|server/i, course: { title: 'Node.js', slug: 'nodejs', skills: ['Node.js', 'REST API', 'Backend'] } },
  { match: /sql|database|dbms|mongo|mysql/i, course: { title: 'Database Management System (DBMS)', slug: 'database-management-system', skills: ['SQL', 'Tables', 'Joins', 'Normalisation'] } },
  { match: /data structure|algorithm|dsa|array|linked/i, course: { title: 'Data Structures and Algorithms', slug: 'data-structures-and-algorithms', skills: ['DSA', 'Arrays', 'Complexity'] } },
  { match: /git|github/i, course: { title: 'Git & GitHub Mastery', slug: 'git-github-mastery', skills: ['Git', 'GitHub', 'Branches'] } },
  { match: /docker|kubernetes|devops/i, course: { title: 'Docker', slug: 'docker', skills: ['Docker', 'Containers', 'Deployment'] } },
  { match: /aws|cloud|azure/i, course: { title: 'AWS', slug: 'aws', skills: ['AWS', 'Cloud', 'Deployment'] } },
  { match: /full.?stack|web/i, course: { title: 'Web Development', slug: 'web-development', skills: ['HTML', 'CSS', 'JavaScript', 'Backend'] } },
  { match: /project|interview|career|resume/i, course: { title: 'Career Placement & Interview Mastery', slug: 'career-placement-interview-mastery', skills: ['Interview Answers', 'Project Explanation', 'Communication'] } },
];
export function courseForTopic(topic: string): CourseLink {
  const hit = COURSE_MAP.find((entry) => entry.match.test(topic));
  return hit ? hit.course : {
    title: 'Career Placement & Interview Mastery',
    slug: 'career-placement-interview-mastery',
    skills: ['Interview Answers', 'Communication'],
  };
}
