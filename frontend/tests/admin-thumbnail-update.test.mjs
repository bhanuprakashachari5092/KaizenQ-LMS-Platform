import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const editor = read('../src/components/admin/ThumbnailEditor.tsx');
const courseEdit = read('../src/pages/admin/AdminCourseEdit.tsx');
const wizard = read('../src/components/admin/courses/CourseWizardModal.tsx');
const studio = read('../src/pages/admin/AdminInternshipStudio.tsx');
const svc = read('../src/services/internshipService.ts');
const zone = read('../src/components/admin/CloudinaryUploadZone.tsx');

test('thumbnail editor: preview, upload/replace, remove, reset curated', () => {
  for (const s of ['Your uploaded thumbnail', 'Curated KaizenQ thumbnail', 'Remove thumbnail', 'Reset to curated', 'CloudinaryUploadZone'])
    assert.ok(editor.includes(s), `editor missing ${s}`);
});

test('validation: image types and 5MB limit', () => {
  assert.ok(zone.includes("'image/jpeg', 'image/png', 'image/webp', 'image/avif'"));
  assert.ok(zone.includes('5 * 1024 * 1024'));
});

test('course edit uses editor and cleared thumbnail stays cleared', () => {
  assert.ok(courseEdit.includes('<ThumbnailEditor'));
  assert.ok(courseEdit.includes("thumbnail: thumbnailPreview || ''"));
  assert.ok(!courseEdit.includes('thumbnailPreview || formValues.thumbnail || courseData.thumbnail'));
});

test('course wizard preview/remove/reset and upload replaces', () => {
  for (const s of ['Remove thumbnail', 'Reset to curated', 'Curated KaizenQ thumbnail', 'setThumbnail(url);'])
    assert.ok(wizard.includes(s), `wizard missing ${s}`);
  assert.ok(!wizard.includes('if (!thumbnail.trim()) setThumbnail(url)'));
});

test('internship studio thumbnail section saves live', () => {
  assert.ok(studio.includes('Internship Thumbnail'));
  assert.ok(studio.includes('<ThumbnailEditor'));
  assert.ok(studio.includes('thumbnail: url, thumbnailPublicId: publicId'));
  assert.ok(svc.includes("thumbnail: payload.thumbnail || ''"), 'create must keep thumbnail');
  assert.ok(svc.includes('thumbnail_public_id: item.thumbnailPublicId'), 'db map must keep public id');
});
