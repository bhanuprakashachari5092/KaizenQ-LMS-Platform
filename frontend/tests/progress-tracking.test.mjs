import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  courseAliasKeys,
  unionCompletedIds,
  readCompletedLocal,
  progressPercent,
  resumeLessonId,
} from '../src/utils/progressTracking.ts';

const details = readFileSync(new URL('../src/components/learning/CourseDetailsPage.tsx', import.meta.url), 'utf8');
const player = readFileSync(new URL('../src/components/learning/CourseLearningLayout.tsx', import.meta.url), 'utf8');
const resume = readFileSync(new URL('../src/utils/courseResume.ts', import.meta.url), 'utf8');
const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');

const lessons16 = Array.from({ length: 16 }, (_, i) => `l${i + 1}`);

test('0% / partial / complete exact percentage (ACCA 16 lessons)', () => {
  assert.deepEqual(progressPercent([], lessons16), { completedCount: 0, totalCount: 16, percent: 0 });
  assert.deepEqual(progressPercent(lessons16.slice(0, 4), lessons16), { completedCount: 4, totalCount: 16, percent: 25 });
  assert.deepEqual(progressPercent(lessons16.slice(0, 8), lessons16), { completedCount: 8, totalCount: 16, percent: 50 });
  assert.deepEqual(progressPercent(lessons16, lessons16), { completedCount: 16, totalCount: 16, percent: 100 });
});

test('stale/duplicate ids never inflate progress', () => {
  const r = progressPercent(['l1', 'l1', 'gone', 2], ['l1', '2', 'l3']);
  assert.deepEqual(r, { completedCount: 2, totalCount: 3, percent: 67 });
});

test('alias union: uid+slug, uid+id, legacy slug, legacy id all merge, never erase', () => {
  const store = {
    'shaivika_completed_uid1_acca-f4': JSON.stringify(['l1', 'l2']),
    'shaivika_completed_uid1_42': JSON.stringify(['l3']),
    'shaivika_completed_acca-f4': JSON.stringify(['l4']),
    'shaivika_completed_42': JSON.stringify(['l2', 'l5']),
  };
  const storage = { getItem: (k) => store[k] ?? null };
  const aliases = courseAliasKeys('acca-f4', 'acca-f4', 42);
  assert.deepEqual(aliases, ['acca-f4', '42']);
  assert.deepEqual(readCompletedLocal('uid1', aliases, storage).sort(), ['l1', 'l2', 'l3', 'l4', 'l5']);
  // Union with Firestore ids keeps everything (progress only moves forward)
  assert.deepEqual(unionCompletedIds(['l1'], ['l6'], null, 'junk').sort(), ['l1', 'l6']);
});

test('resume: saved lesson wins, else first uncompleted, complete stays last-safe', () => {
  assert.equal(resumeLessonId(lessons16, lessons16.slice(0, 8), 'l9'), 'l9');
  assert.equal(resumeLessonId(lessons16, lessons16.slice(0, 8), null), 'l9');
  assert.equal(resumeLessonId(lessons16, lessons16.slice(0, 8), 'deleted'), 'l9');
  assert.equal(resumeLessonId(lessons16, lessons16, null), 'l1');
  assert.equal(resumeLessonId([], [], null), null);
});

test('course page reads player keys + one Firestore doc, Continue Learning >0', () => {
  assert.match(details, /readCompletedLocal\(studentUid, progressAliases\)/);
  assert.match(details, /getDoc\(doc\(db, 'learning_progress', `\$\{studentUid\}_\$\{progressAliases\[0\]\}`\)\)/);
  assert.doesNotMatch(details, /onSnapshot|setInterval/);
  assert.match(details, /progressPercent > 0 \? 'Continue Learning' : 'Start Learning'/);
  assert.doesNotMatch(details, /localStorage\.getItem\(`shaivika_completed_\$\{course\.id\}`\)/);
});

test('player: no backend progress calls, Firestore write only on complete', () => {
  assert.doesNotMatch(player, /enrollments\/\$\{courseId\}\/progress/);
  assert.doesNotMatch(player, /enrollments\/progress/);
  assert.match(player, /setDoc\(\s*doc\(db, 'learning_progress', `\$\{studentUid\}_\$\{progressCourseKey\}`\)/);
  assert.match(player, /last_lesson_id: String\(selectedLessonId\)/);
  assert.match(player, /completed: progressPercentage >= 100/);
});

test('resume card uses same alias union as player/dashboard', () => {
  assert.match(resume, /readCompletedLocal\(userId, aliases\)/);
  assert.match(resume, /getCourseCheckpoint\(alias, userId\)/);
});

test('firestore rules: learning_progress owner-only read/create/update', () => {
  assert.match(rules, /match \/learning_progress\/\{progressId\}/);
  assert.match(rules, /resource\.data\.user_id == request\.auth\.uid/);
  assert.match(rules, /request\.resource\.data\.user_id == request\.auth\.uid/);
});
