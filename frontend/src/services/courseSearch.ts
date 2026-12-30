// Course search: token match with typo tolerance ("pythn", "genrative").
// Every query term must match; a term matches if it appears in the
// haystack or is within edit distance 1 (2 for long words) of a word.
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

export function termMatches(term: string, haystack: string, hayWords: string[]): boolean {
  if (haystack.includes(term)) return true;
  if (term.length < 4) return false;
  const maxDist = term.length >= 8 ? 2 : 1;
  return hayWords.some(
    (w) => Math.abs(w.length - term.length) <= maxDist && editDistance(w, term) <= maxDist,
  );
}

export function courseMatchesQuery(
  course: { title?: string; shortDescription?: string; description?: string; category?: string; skills?: string[]; tags?: string[] },
  query: string,
): boolean {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = [
    course.title, course.shortDescription, course.description, course.category,
    ...(course.skills || []), ...(course.tags || []),
  ].filter(Boolean).join(' ').toLowerCase();
  const hayWords = haystack.split(/[^a-z0-9+#.]+/).filter(Boolean);
  return terms.every((term) => termMatches(term, haystack, hayWords));
}
