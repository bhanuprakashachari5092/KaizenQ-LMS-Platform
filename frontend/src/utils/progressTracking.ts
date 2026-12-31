// Shared, lightweight course-progress helpers.
//
// One source of truth for how completed lessons are keyed and counted, so
// the course page, dashboard, resume card and lesson player always agree.
// Progress lives in Firestore `learning_progress/{uid}_{slug}` (written by
// the player on lesson-complete only) with localStorage as an offline cache.
// No backend/Render call is involved anywhere in this module.

export type LessonId = string | number;

/** Slug first (canonical), then id and any other alias, deduped. */
export function courseAliasKeys(...keys: Array<LessonId | null | undefined>): string[] {
  return [...new Set(keys.map((k) => String(k ?? '').trim()).filter(Boolean))];
}

/** Union-merge completed ids from any sources; progress never goes back. */
export function unionCompletedIds(...sources: Array<unknown>): string[] {
  const merged = new Set<string>();
  for (const source of sources) {
    if (Array.isArray(source)) {
      source.forEach((id) => {
        if (id !== null && id !== undefined && String(id) !== '') merged.add(String(id));
      });
    }
  }
  return [...merged];
}

interface StorageLike {
  getItem(key: string): string | null;
}

/**
 * Read completed lessons from every local key shape ever written:
 * scoped `shaivika_completed_{uid}_{alias}` (current player) and legacy
 * unscoped `shaivika_completed_{alias}`, for slug and id aliases alike.
 */
export function readCompletedLocal(
  userId: string | null | undefined,
  aliases: string[],
  storage?: StorageLike,
): string[] {
  const store: StorageLike | null =
    storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return [];
  const sources: unknown[] = [];
  for (const alias of aliases) {
    const keys = userId
      ? [`shaivika_completed_${userId}_${alias}`, `shaivika_completed_${alias}`]
      : [`shaivika_completed_${alias}`];
    for (const key of keys) {
      try {
        const saved = store.getItem(key);
        if (saved) sources.push(JSON.parse(saved));
      } catch {
        // Corrupt cache entry: ignore it, other sources still count.
      }
    }
  }
  return unionCompletedIds(...sources);
}

/** Exact percentage: only lessons that still exist count, capped 0-100. */
export function progressPercent(
  completedIds: Array<LessonId>,
  lessonIds: Array<LessonId>,
): { completedCount: number; totalCount: number; percent: number } {
  const valid = new Set(lessonIds.map(String));
  const completedCount = unionCompletedIds(completedIds).filter((id) => valid.has(id)).length;
  const totalCount = valid.size;
  const percent = totalCount > 0 ? Math.min(100, Math.round((completedCount / totalCount) * 100)) : 0;
  return { completedCount, totalCount, percent };
}

/** Resume: saved lesson if it still exists, else first uncompleted. */
export function resumeLessonId(
  lessonIds: Array<LessonId>,
  completedIds: Array<LessonId>,
  savedLessonId?: LessonId | null,
): string | null {
  const ids = lessonIds.map(String);
  if (savedLessonId !== null && savedLessonId !== undefined && ids.includes(String(savedLessonId))) {
    return String(savedLessonId);
  }
  const done = new Set(unionCompletedIds(completedIds));
  return ids.find((id) => !done.has(id)) ?? ids[0] ?? null;
}
