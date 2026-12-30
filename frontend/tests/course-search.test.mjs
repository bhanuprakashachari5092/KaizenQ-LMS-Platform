import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { courseMatchesQuery } = await import('../src/services/courseSearch.ts');
const index = JSON.parse(readFileSync(new URL('../public/courses-json/index.json', import.meta.url), 'utf8'));
const courses = Array.isArray(index) ? index : index.courses;
const search = (query) => courses.filter((c) => courseMatchesQuery(c, query)).map((c) => c.slug);
test('course search token + typo tolerant', () => {
  assert.ok(search('python oops').includes('python-through-oops'), search('python oops').join(','));
  assert.ok(search('pythn').length >= 1);
  assert.ok(search('react').includes('react-js-complete-course'));
  assert.ok(search('machine learning').length >= 1);
  assert.equal(search('zxqw vbnm').length, 0);
});
