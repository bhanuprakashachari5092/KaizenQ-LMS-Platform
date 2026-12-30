// Structured Certifications & Accreditation entries for the Resume Builder.
// Legacy drafts stored plain strings; normalizeCertifications migrates them
// without inventing issuer/date/credential details.
export interface CertificationItem {
  name: string;
  issuer?: string;
  date?: string;
  credentialId?: string;
  link?: string;
  verified?: boolean; // true only for KaizenQ-issued auto-imported certs
}

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function normalizeCertificationLink(link?: string): string {
  const value = clean(link);
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(value)) return `https://${value}`;
  return value;
}

/** Parse one resume line into structured fields; invents nothing. */
export function parseCertificationLine(raw: string): CertificationItem | null {
  let line = clean(raw.replace(/^[-•*·✓]\s*/, ''));
  if (line.length < 4) return null;

  let link = '';
  const linkMatch = line.match(/https?:\/\/\S+|(?:www\.)?[\w-]+\.(?:com|in|io|org|dev|app)(?:\/\S*)?/i);
  if (linkMatch && /credential|verify|certificat|credly|badgr|accredit/i.test(line + linkMatch[0])) {
    link = normalizeCertificationLink(linkMatch[0].replace(/[),.;]+$/, ''));
    line = clean(line.replace(linkMatch[0], ''));
  }

  let credentialId = '';
  const idMatch = line.match(/(?:credential\s*(?:id|no\.?|number)|certificate\s*(?:id|no\.?)|verification\s*id|id)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,})/i);
  if (idMatch) {
    credentialId = idMatch[1];
    line = clean(line.replace(idMatch[0], ''));
  }

  let date = '';
  const dateMatch = line.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}\b|\b\d{1,2}[/-]\d{4}\b|\b(?:19|20)\d{2}\b/i);
  if (dateMatch) {
    date = dateMatch[0];
    line = clean(line.replace(dateMatch[0], ''));
  }

  line = line.replace(/\(\s*\)/g, '').replace(/[\s|•·,;-]+$/g, '').replace(/^[\s|•·,;-]+/g, '').trim();

  // Legacy KaizenQ auto-import: "KaizenQ LMS: Course (ID: KQ-...)"
  const kaizenq = line.match(/^KaizenQ LMS:\s*(.+)$/i);
  if (kaizenq) {
    return { name: clean(kaizenq[1]), issuer: 'KaizenQ LMS', date, credentialId, link, verified: true };
  }

  // "Name — Issuer" / "Name | Issuer" / "Name, Issuer"
  const parts = line.split(/\s+(?:—|–|-|\|)\s+|,\s+/).map(clean).filter(Boolean);
  const name = parts[0] || line;
  const issuer = parts.slice(1).join(', ');
  if (!name) return null;
  return {
    name,
    ...(issuer ? { issuer } : {}),
    ...(date ? { date } : {}),
    ...(credentialId ? { credentialId } : {}),
    ...(link ? { link } : {}),
  };
}

export function normalizeCertifications(input: unknown): CertificationItem[] {
  if (!Array.isArray(input)) return [];
  const out: CertificationItem[] = [];
  for (const item of input) {
    if (typeof item === 'string') {
      const parsed = parseCertificationLine(item);
      if (parsed) out.push(parsed);
    } else if (item && typeof item === 'object') {
      const c = item as Record<string, unknown>;
      const name = clean(c.name || c.title || c.courseTitle);
      if (!name) continue;
      out.push({
        name,
        ...(clean(c.issuer) ? { issuer: clean(c.issuer) } : {}),
        ...(clean(c.date) ? { date: clean(c.date) } : {}),
        ...(clean(c.credentialId || c.credentialID || c.verificationId)
          ? { credentialId: clean(c.credentialId || c.credentialID || c.verificationId) }
          : {}),
        ...(clean(c.link || c.url) ? { link: normalizeCertificationLink(clean(c.link || c.url)) } : {}),
        ...(c.verified === true ? { verified: true } : {}),
      });
    }
  }
  return dedupeCertifications(out);
}

export function dedupeCertifications(items: CertificationItem[]): CertificationItem[] {
  const seen = new Set<string>();
  return items.filter((c) => {
    const key = [c.name, c.issuer || '', c.credentialId || ''].join('|').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function formatCertification(c: CertificationItem): string {
  const parts = [c.name];
  if (c.issuer) parts.push(c.issuer);
  if (c.date) parts.push(c.date);
  if (c.credentialId) parts.push(`Credential ID: ${c.credentialId}`);
  if (c.link) parts.push(c.link);
  return parts.join(' • ');
}
