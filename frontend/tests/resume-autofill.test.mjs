import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rb = readFileSync(
  new URL('../src/components/courses/ResumeBuilder.tsx', import.meta.url),
  'utf8'
);

test('resume autofills real profile fields', () => {
  for (const field of ['fullName', 'bio', 'frameworks', 'college', 'branch', 'linkedinUrl', 'portfolio', 'githubUrl']) {
    assert.match(rb, new RegExp(field), field);
  }
});

test('no invented location or GitHub URL', () => {
  assert.doesNotMatch(rb, /useState\('India'\)/);
  assert.doesNotMatch(rb, /github\.com\/\$\{user\.email\.split/);
});

test('empty draft does not mask profile values', () => {
  assert.doesNotMatch(rb, /scopedPhone !== null/);
  assert.doesNotMatch(rb, /d\.phone !== undefined/);
});

test('empty resume shows guidance with auto-import and profile buttons', () => {
  assert.match(rb, /Your resume is empty, so the ATS score is low/);
  assert.match(rb, /Auto-Import My Certificates/);
  assert.match(rb, /Complete Profile/);
  assert.match(rb, /Nothing to auto-import yet/);
});
