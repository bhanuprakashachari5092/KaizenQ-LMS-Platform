export interface InternshipLike {
  id?: string;
  slug?: string;
  title?: string;
  domain?: string;
  department?: string;
  requiredSkills?: string;
  thumbnail?: string;
  thumbnailUrl?: string;
  coverImage?: string;
  coverImageUrl?: string;
  banner?: string;
}

/**
 * Curated cover for every known KaizenQ internship, audited one by one.
 * Each designed cover is specific to that role (role motif and label),
 * so no two known internships share a thumbnail and none depends on a
 * generic stock photo. Keys cover both the careers slugs and the
 * courses-json/internships.json ids.
 */
export const INTERNSHIP_COVERS: Record<string, string> = {
  'full-stack-web-development-internship': '/assets/internship-covers/full-stack-web-development-internship.svg',
  'frontend-react-engineering-internship': '/assets/internship-covers/frontend-react-engineering-internship.svg',
  'ai-ml-engineering-internship': '/assets/internship-covers/ai-ml-engineering-internship.svg',
  'data-science-analytics-internship': '/assets/internship-covers/data-science-analytics-internship.svg',
  'cloud-devops-internship': '/assets/internship-covers/cloud-devops-internship.svg',
  'ui-ux-design-product-internship': '/assets/internship-covers/ui-ux-design-product-internship.svg',
  'cybersecurity-secure-code-internship': '/assets/internship-covers/cybersecurity-secure-code-internship.svg',
  'qa-automated-testing-internship': '/assets/internship-covers/qa-automated-testing-internship.svg',
  'intern-fullstack-react': '/assets/internship-covers/intern-fullstack-react.svg',
  'intern-java-backend': '/assets/internship-covers/intern-java-backend.svg',
  'intern-python-ai': '/assets/internship-covers/intern-python-ai.svg',
  'intern-devops-linux': '/assets/internship-covers/intern-devops-linux.svg',
  'intern-database-sql': '/assets/internship-covers/intern-database-sql.svg',
  'intern-git-opensource': '/assets/internship-covers/intern-git-opensource.svg',
};

/**
 * Specific designed cover for an admin-created internship, chosen from its
 * own title/domain/skills. Word-boundary matching only: the old substring
 * check sent every role containing the letters "ai" to the same AI photo.
 */
const DOMAIN_COVERS: [RegExp, string][] = [
  [/\b(full stack|fullstack)\b/, 'domain-fullstack'],
  [/\b(ui\/ux|ux|design|figma|product strategy)\b/, 'domain-design'],
  [/\b(cyber|security|owasp|network security)\b/, 'domain-security'],
  [/\b(qa|testing|playwright|jest|selenium)\b/, 'domain-qa'],
  [/\b(mobile|android|ios|flutter|react native)\b/, 'domain-mobile'],
  [/\b(data science|analytics|pandas|statistics|machine learning)\b/, 'domain-data'],
  [/\b(ai|artificial intelligence|llm|rag|genai|generative)\b/, 'domain-ai-ml'],
  [/\b(devops|cloud|kubernetes|docker|linux|ci\/cd)\b/, 'domain-devops'],
  [/\b(database|sql|postgresql|supabase|data)\b/, 'domain-data'],
  [/\b(frontend|front-end|react|angular|vue)\b/, 'domain-frontend'],
  [/\b(backend|back-end|java|spring|node|api|python)\b/, 'domain-backend'],
  [/\b(web development)\b/, 'domain-fullstack'],
];

/**
 * An uploaded cover comes first, then the curated cover for the role,
 * then a domain-specific designed cover. Generic stock photos never win,
 * so a thumbnail always belongs to its own internship.
 */
export function getInternshipCover(internship: InternshipLike): string {
  const urls = [
    internship.thumbnail,
    internship.thumbnailUrl,
    internship.coverImage,
    internship.coverImageUrl,
    internship.banner,
  ].filter(
    (url): url is string =>
      typeof url === 'string' && url !== '' && !url.includes('placeholder'),
  );
  const uploaded = urls.find(
    (url) => /^https?:\/\//.test(url) && !url.includes('images.unsplash.com'),
  );
  if (uploaded) return uploaded;

  const key = String(internship.slug || internship.id || '').toLowerCase();
  if (INTERNSHIP_COVERS[key]) return INTERNSHIP_COVERS[key];
  const idKey = String(internship.id || '').toLowerCase();
  if (INTERNSHIP_COVERS[idKey]) return INTERNSHIP_COVERS[idKey];

  const local = urls.find((url) => url.startsWith('/assets/internship-covers/'));
  if (local) return local;

  const text =
    `${internship.title || ''} ${internship.domain || ''} ${internship.department || ''} ${internship.requiredSkills || ''}`.toLowerCase();
  const domain = DOMAIN_COVERS.find(([re]) => re.test(text))?.[1] ?? 'domain-generic';
  return `/assets/internship-covers/${domain}.svg`;
}
