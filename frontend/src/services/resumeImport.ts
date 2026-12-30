// Resume upload/import for the ATS Checker + Resume Builder.
// Reuses the AI Interviewer's proven browser-only PDF parser
// (extractPdfText / extractResumeProfile — verified on a real resume
// PDF) and maps the extracted profile into builder fields so the ATS
// score and ML job-role matching update immediately after upload.
// Nothing is uploaded to a server; parsing happens in the browser.
import { extractPdfText, extractResumeProfile } from './aiInterviewer.ts';
import { detectSkills } from './resumeAts.ts';
import { parseCertificationLine, dedupeCertifications, type CertificationItem } from './certifications.ts';

export interface ImportedResume {
  fullName: string;
  jobTitle: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  github: string;
  linkedin: string;
  summary: string;
  skills: string[];
  experience: { role: string; company: string; duration: string; desc: string }[];
  education: { degree: string; school: string; duration: string }[];
  projects: { name: string; tech: string; link: string; desc: string }[];
  certifications: CertificationItem[];
}

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export function validateResumeFile(file: { name: string; size: number }): string {
  if (file.size > MAX_RESUME_BYTES) {
    return 'Resume file is too large (max 5 MB). Please upload a smaller PDF.';
  }
  if (/\.(docx?|odt|rtf)$/i.test(file.name)) {
    return 'Word files are not supported here. Please save/export your resume as PDF, then upload it.';
  }
  if (!/\.(pdf|txt|md)$/i.test(file.name)) {
    return 'Please upload your resume as a PDF (or .txt/.md) file.';
  }
  return '';
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const titleCaseName = (s: string) =>
  s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function sectionBlock(lines: string[], heading: RegExp): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of lines) {
    const isHeading =
      line.length < 48 &&
      /^(professional summary|summary|technical skills|skills|experience|work experience|professional experience|education|certifications?(?:\s*&\s*accreditations?)?|accreditations?|licen[cs]es?(?:\s*&\s*certifications?)?|credentials?|achievements?|key achievements|teaching.*|target roles.*|languages?|strengths|core competencies|objective|profile|(top \d+ )?(key |selected |personal )?projects?)$/i.test(
        line.replace(/:$/, '').trim(),
      );
    if (isHeading) {
      inside = heading.test(line.replace(/:$/, '').trim());
      continue;
    }
    if (inside) out.push(line);
  }
  return out;
}

/** Pure text -> builder fields. Deterministic; invents nothing. */
export function parseResumeTextToBuilder(text: string): ImportedResume {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const flat = clean(text);
  const profile = extractResumeProfile(text);

  const email = (flat.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0];
  const phoneMatch = flat.match(/(\+?\d[\d\s-]{8,}\d)/);
  const phone = phoneMatch ? clean(phoneMatch[1]) : '';
  const githubMatch = flat.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)/i);
  const github = githubMatch ? `https://github.com/${githubMatch[1]}` : '';
  const linkedinMatch = flat.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([\w-]+)/i);
  const linkedin = linkedinMatch ? `https://linkedin.com/in/${linkedinMatch[1]}` : '';
  const siteMatch = flat.match(/\b([\w-]+\.(?:vercel\.app|netlify\.app|github\.io|in|com|dev|io)(?:\/[\w/-]*)?)\b/i);
  const website =
    siteMatch && !/github\.com|linkedin\.com|gmail\.com/i.test(siteMatch[1])
      ? `https://${siteMatch[1]}`
      : '';

  // Name: first short line that looks like a person's name (2-4 words,
  // letters only, before any contact line).
  let fullName = '';
  for (const line of lines.slice(0, 6)) {
    if (/@|https?:|www\.|\d{5,}/.test(line)) continue;
    const words = line.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && /^[A-Za-z][A-Za-z.'-]*(\s[A-Za-z][A-Za-z.'-]*)+$/.test(line)) {
      fullName = line === line.toUpperCase() ? titleCaseName(line) : line;
      break;
    }
  }

  // Title: line right after the name when it carries a role keyword.
  let jobTitle = '';
  const nameIdx = lines.findIndex((l) => clean(l).toLowerCase() === clean(fullName).toLowerCase());
  const titleLine = nameIdx >= 0 ? lines[nameIdx + 1] || '' : lines[1] || '';
  if (/\b(engineer|developer|designer|analyst|scientist|lead|manager|intern|architect)\b/i.test(titleLine)) {
    jobTitle = clean(titleLine.split(/[|•·]/)[0]).slice(0, 60);
  }

  // Location: "City, State" style line near the top, before contact info.
  let location = '';
  for (const line of lines.slice(0, 8)) {
    const m = line.match(/^([A-Z][A-Za-z ]{2,30}),\s*([A-Z][A-Za-z ]{2,30})(?:\s*[•|].*)?$/);
    if (m && !/@/.test(line)) { location = `${m[1].trim()}, ${m[2].trim()}`; break; }
  }

  const summary = clean(sectionBlock(lines, /^(professional summary|summary|objective|profile)$/i).join(' ')).slice(0, 700);

  // Skills: interviewer profile skills + ATS vocabulary, de-duplicated.
  const skills = Array.from(new Set([...profile.skills, ...detectSkills(text)])).slice(0, 30);

  // Experience: role/company from profile + bullet duties as description.
  const expLines = sectionBlock(lines, /^(experience|work experience|professional experience)$/i);
  const expBullets = expLines
    .filter((l) => /^[-•*·]/.test(l))
    .map((l) => clean(l.replace(/^[-•*·]\s*/, '')));
  const experience = (profile.experience || []).map((e, i) => ({
    role: e.role || jobTitle,
    company: e.company,
    duration: e.years || '',
    desc: i === 0 ? expBullets.slice(0, 5).join(' ') : '',
  }));

  const education = (profile.education || []).map((e) => ({
    degree: e.degree,
    school: e.institution,
    duration: e.year ? `${e.expected ? 'Expected ' : ''}${e.year}` : '',
  }));

  // Projects: name from profile; tech/link/desc from the project block.
  const projLines = sectionBlock(lines, /^(top \d+ )?(key |selected |personal )?projects?$/i);
  const projects = profile.projects.map((name) => {
    const start = projLines.findIndex((l) => l.toLowerCase().startsWith(name.toLowerCase()));
    const block = start >= 0 ? projLines.slice(start, start + 8).join(' ') : '';
    const techLine = (block.match(/Tech:\s*([^.]+(?:\.[^A-Z][^.]*)*)/i) || [])[1] || '';
    const linkMatch = block.match(/\b([\w-]+\.(?:vercel\.app|netlify\.app|github\.io|in|com|dev|io)(?:\/[\w/-]*)?)\b/i);
    const desc = clean(
      projLines
        .slice(start >= 0 ? start + 1 : 0, start >= 0 ? start + 4 : 0)
        .filter((l) => /^[-•*·]/.test(l))
        .map((l) => l.replace(/^[-•*·]\s*/, ''))
        .join(' '),
    ).slice(0, 400);
    return {
      name,
      tech: clean(techLine).slice(0, 120) || detectSkills(block).join(', '),
      link: linkMatch ? `https://${linkMatch[1]}` : '',
      desc,
    };
  });

  const certLines = sectionBlock(
    lines,
    /^(certifications?(\s*&\s*accreditations?)?|accreditations?|licen[cs]es?(\s*&\s*certifications?)?|credentials?)$/i,
  );
  // Also catch cert lines under combined headings, e.g.
  // "TEACHING, LEADERSHIP & CERTIFICATIONS" -> only lines that actually
  // mention a certificate/credential, so teaching lines are not invented
  // into certifications.
  const combinedLines = sectionBlock(lines, /^teaching.*certifications?.*$/i)
    .filter((l) => /certificat|credential|accredit/i.test(l));
  const certifications = dedupeCertifications(
    [...certLines, ...combinedLines]
      .map((l) => clean(l.replace(/^[-•*·]\s*/, '')))
      .filter((l) => l.length >= 6 && l.length <= 220)
      .map(parseCertificationLine)
      .filter((c): c is CertificationItem => Boolean(c)),
  ).slice(0, 8);

  return {
    fullName, jobTitle, email, phone, location, website, github, linkedin,
    summary, skills, experience, education, projects, certifications,
  };
}

export function importedCounts(r: ImportedResume): string {
  const parts: string[] = [];
  if (r.skills.length) parts.push(`${r.skills.length} skills`);
  if (r.projects.length) parts.push(`${r.projects.length} projects`);
  if (r.experience.length) parts.push(`${r.experience.length} experience`);
  if (r.education.length) parts.push('education');
  if (r.certifications.length) parts.push(`${r.certifications.length} certification(s)`);
  if (r.email || r.phone) parts.push('contact details');
  return parts.join(', ');
}

/** Read an uploaded resume file (PDF/txt/md) in the browser. */
export async function importResumeFile(file: File): Promise<ImportedResume> {
  const error = validateResumeFile(file);
  if (error) throw new Error(error);
  const text = file.name.toLowerCase().endsWith('.pdf')
    ? await extractPdfText(file)
    : await file.text();
  if (text.trim().length < 40) {
    throw new Error(
      'Could not read text from this file. If it is a scanned/photo PDF, please upload a text PDF exported from Word/Google Docs.',
    );
  }
  const parsed = parseResumeTextToBuilder(text);
  if (!parsed.skills.length && !parsed.projects.length && !parsed.experience.length) {
    throw new Error(
      'Resume read, but no skills/projects/experience were found in it. Please check the file, or add your details manually below.',
    );
  }
  return parsed;
}
