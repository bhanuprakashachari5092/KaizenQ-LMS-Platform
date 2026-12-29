import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { kolkataDateKey, previousDateKey, effectiveStreak, recordStreakActivity } =
  await import('../src/services/streak.ts');

test('date key is Asia/Kolkata, not UTC or device time', () => {
  // 2026-12-29 20:00 UTC = 2026-12-30 01:30 IST -> next IST day.
  assert.equal(kolkataDateKey(new Date('2026-12-29T20:00:00Z')), '2026-12-30');
  // 2026-12-29 10:00 UTC = 15:30 IST same day.
  assert.equal(kolkataDateKey(new Date('2026-12-29T10:00:00Z')), '2026-12-29');
  assert.equal(previousDateKey('2026-01-01'), '2025-12-31');
  assert.equal(previousDateKey('2026-03-01'), '2026-02-28');
});

test('first activity starts streak at 1 and sets longest', () => {
  const r = recordStreakActivity({}, '2026-12-29');
  assert.deepEqual(r.state, { dailyStreak: 1, weeklyStreak: 0, longestStreak: 1, lastActiveDate: '2026-12-29' });
  assert.equal(r.firstToday, true);
  assert.equal(r.continued, false);
});

test('same-day repeat does not double count', () => {
  const r = recordStreakActivity(
    { dailyStreak: 3, weeklyStreak: 0, longestStreak: 5, lastActiveDate: '2026-12-29' },
    '2026-12-29',
  );
  assert.equal(r.state.dailyStreak, 3);
  assert.equal(r.firstToday, false);
});

test('yesterday activity continues the streak; day 7 makes a weekly streak', () => {
  const r = recordStreakActivity(
    { dailyStreak: 6, weeklyStreak: 0, longestStreak: 6, lastActiveDate: '2026-12-28' },
    '2026-12-29',
  );
  assert.deepEqual(r.state, { dailyStreak: 7, weeklyStreak: 1, longestStreak: 7, lastActiveDate: '2026-12-29' });
  assert.equal(r.continued, true);
});

test('missed day: displayed streak is 0, restart is 1, longest preserved', () => {
  const stored = { dailyStreak: 9, weeklyStreak: 1, longestStreak: 9, lastActiveDate: '2026-12-25' };
  const shown = effectiveStreak(stored, '2026-12-29');
  assert.equal(shown.dailyStreak, 0);
  assert.equal(shown.weeklyStreak, 0);
  assert.equal(shown.longestStreak, 9);
  const r = recordStreakActivity(stored, '2026-12-29');
  assert.deepEqual(r.state, { dailyStreak: 1, weeklyStreak: 0, longestStreak: 9, lastActiveDate: '2026-12-29' });
});

test('active yesterday still shows the streak today before any activity', () => {
  const shown = effectiveStreak(
    { dailyStreak: 4, weeklyStreak: 0, longestStreak: 4, lastActiveDate: '2026-12-28' },
    '2026-12-29',
  );
  assert.equal(shown.dailyStreak, 4);
});

test('corrupt stored values never produce NaN or negative streaks', () => {
  const shown = effectiveStreak({ dailyStreak: 'x', longestStreak: -2, lastActiveDate: 5 }, '2026-12-29');
  assert.deepEqual(shown, { dailyStreak: 0, weeklyStreak: 0, longestStreak: 0, lastActiveDate: '' });
});

test('dashboard login and quiz activity update the streak, not only unit claim', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dash = fs.readFileSync(path.join(here, '../src/pages/dashboard/Dashboard.tsx'), 'utf8');
  assert.match(dash, /checkAndUpdateStreak\(activeUserId\)/);
  assert.match(dash, /\{streakDays\}<\/b> day streak/);
  const svc = fs.readFileSync(path.join(here, '../src/services/achievementService.ts'), 'utf8');
  // incrementStat (quiz/assignment/practice) records streak activity.
  assert.match(svc, /incrementStat[\s\S]{0,300}checkAndUpdateStreak\(userId\)/);
  assert.match(svc, /effectiveStreak\(this\.getStoredStreaks\(userId\), kolkataDateKey\(\)\)/);
});
