import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const { getCourseCover } = await import('../src/components/courses/courseCovers.ts');
const root = new URL('../public/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('courses-json/index.json', root), 'utf8'));
const courses = Array.isArray(index) ? index : index.courses;

test('every catalogue course has a picture, and local ones exist', () => {
  for (const course of courses) {
    const cover = getCourseCover(course);
    assert.ok(cover, `${course.slug} has no picture`);
    if (cover.startsWith('/')) assert.ok(existsSync(new URL(`.${cover}`, root)), `${cover} is missing`);
  }
});

test('a cover uploaded by an admin wins; a course without one gets the drawn cover', () => {
  const uploaded = 'https://firebasestorage.googleapis.com/v0/b/x/o/cover.webp';
  assert.equal(getCourseCover({ slug: 'python-through-oops', thumbnail: uploaded }), uploaded);
  assert.equal(getCourseCover({ slug: 'new-course' }), null);
});

test('every catalogue course has a curated cover and label; no picture is shared', async () => {
  const { COURSE_COVERS, COURSE_LABELS, getCourseLabel } = await import(
    '../src/components/courses/courseCovers.ts'
  );
  const seen = new Map();
  for (const course of courses) {
    assert.ok(course.slug in COURSE_COVERS, `${course.slug} has no curated cover`);
    assert.ok(COURSE_LABELS[course.slug], `${course.slug} has no cover label`);
    assert.equal(getCourseLabel(course), COURSE_LABELS[course.slug]);
    const cover = getCourseCover(course);
    assert.ok(!seen.has(cover), `${course.slug} shares its thumbnail with ${seen.get(cover)}`);
    seen.set(cover, course.slug);
    // Catalogue data agrees with the curated cover, so raw-thumbnail
    // surfaces (dashboard, details, OG) show the same right picture.
    if (COURSE_COVERS[course.slug] === null) {
      assert.equal(cover, `/assets/course-covers/${course.slug}.svg`);
      assert.equal(course.thumbnail, cover, `${course.slug} catalogue thumbnail is not its designed cover`);
    } else {
      assert.ok(cover.includes(COURSE_COVERS[course.slug]), `${course.slug} cover photo mismatch`);
      assert.ok(course.thumbnail.includes(COURSE_COVERS[course.slug]), `${course.slug} catalogue thumbnail mismatch`);
    }
  }
  assert.equal(seen.size, courses.length);
});

test('known wrong thumbnails are gone', () => {
  const wrong = {
    docker: '1605745341112', // cargo ship
    'kubernetes-complete-course-beginner-to-advanced': '1494412574643', // container port
    microbiology: '1532187863486', // resort pool
    'android-app-development': '1512941937669', // iPhone
    'sap-fico-finance-controlling': '1526304640581', // dollar bills
    'matlab-engineering-computing': '1507413245164', // plasma ball
    'generative-ai-agentic-ai': '1620712943543', // robot doll
    'vlsi-design': '1591799264318', // branded Ryzen CPU
  };
  for (const [slug, bad] of Object.entries(wrong)) {
    const course = courses.find((c) => c.slug === slug);
    assert.ok(course, slug);
    assert.ok(!getCourseCover(course).includes(bad), `${slug} still uses the wrong photo`);
    assert.ok(!course.thumbnail.includes(bad), `${slug} catalogue still uses the wrong photo`);
  }
});
