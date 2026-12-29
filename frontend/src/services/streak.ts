// Pure daily-streak logic (no storage, no UI) so it can be unit-tested.
//
// Rules:
// - A streak day is a calendar day in Asia/Kolkata (KaizenQ learners are in
//   India); device timezone must not shift the day boundary.
// - Activity today keeps/increments the streak; yesterday -> +1.
// - A missed day (last active before yesterday) breaks the streak: the
//   effective/displayed streak is 0 until the learner is active again,
//   then it restarts at 1. Longest streak is never lost.
// - weeklyStreak is derived: full weeks inside the current daily streak.

export interface StreakState {
  dailyStreak: number;
  weeklyStreak: number;
  longestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD (Asia/Kolkata)
}

export const EMPTY_STREAK: StreakState = {
  dailyStreak: 0,
  weeklyStreak: 0,
  longestStreak: 0,
  lastActiveDate: '',
};

/** Calendar date key (YYYY-MM-DD) in Asia/Kolkata for an instant. */
export function kolkataDateKey(now: Date = new Date()): string {
  try {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

/** Date key one calendar day before the given YYYY-MM-DD key. */
export function previousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const prev = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) - 1));
  return prev.toISOString().slice(0, 10);
}

function sanitize(state: Partial<StreakState> | null | undefined): StreakState {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return {
    dailyStreak: num(state?.dailyStreak),
    weeklyStreak: num(state?.weeklyStreak),
    longestStreak: num(state?.longestStreak),
    lastActiveDate: typeof state?.lastActiveDate === 'string' ? state.lastActiveDate : '',
  };
}

/**
 * Streak as it should be displayed right now. If the last active day is
 * before yesterday, the streak is broken (0) even though storage still
 * holds the old value; longest is preserved.
 */
export function effectiveStreak(
  stored: Partial<StreakState> | null | undefined,
  todayKey: string = kolkataDateKey(),
): StreakState {
  const state = sanitize(stored);
  if (!state.lastActiveDate) return { ...EMPTY_STREAK, longestStreak: state.longestStreak };
  if (state.lastActiveDate >= previousDateKey(todayKey)) {
    // Active today or yesterday (or a future date from clock skew): alive.
    return { ...state, weeklyStreak: Math.floor(state.dailyStreak / 7) };
  }
  return { dailyStreak: 0, weeklyStreak: 0, longestStreak: state.longestStreak, lastActiveDate: state.lastActiveDate };
}

/**
 * Record activity on `todayKey`. Returns the new state and whether this
 * is the first activity of the day (so callers award daily XP once).
 */
export function recordStreakActivity(
  stored: Partial<StreakState> | null | undefined,
  todayKey: string = kolkataDateKey(),
): { state: StreakState; firstToday: boolean; continued: boolean } {
  const state = sanitize(stored);
  if (state.lastActiveDate === todayKey && state.dailyStreak > 0) {
    return { state: effectiveStreak(state, todayKey), firstToday: false, continued: true };
  }
  const continued = state.lastActiveDate === previousDateKey(todayKey) && state.dailyStreak > 0;
  const dailyStreak = continued ? state.dailyStreak + 1 : 1;
  return {
    state: {
      dailyStreak,
      weeklyStreak: Math.floor(dailyStreak / 7),
      longestStreak: Math.max(state.longestStreak, dailyStreak),
      lastActiveDate: todayKey,
    },
    firstToday: true,
    continued,
  };
}
