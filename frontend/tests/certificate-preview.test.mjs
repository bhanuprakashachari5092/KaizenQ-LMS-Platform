import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const modal = readFileSync(
  new URL('../src/components/courses/CertificatePreviewModal.tsx', import.meta.url),
  'utf8'
);
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('certificate preview renders an image (Android Chrome cannot iframe PDFs)', () => {
  assert.match(modal, /previewImage/);
  assert.match(modal, /import\('pdfjs-dist'\)/);
  assert.match(modal, /getDocument\(\{ data: bytes\.slice\(\) \}\)/);
  assert.match(modal, /canvas\.toDataURL\('image\/png'\)/);
  assert.match(modal, /<img src=\{previewImage\}/);
  assert.ok(pkg.dependencies['pdfjs-dist'], 'pdfjs-dist dependency present');
});

test('preview validates real PDF bytes before showing anything', () => {
  assert.match(modal, /header !== '%PDF-'/);
});

test('Open PDF opens the blob top-level and download revoke is delayed', () => {
  assert.match(modal, /Open PDF/);
  assert.match(modal, /target="_blank"/);
  assert.match(modal, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 60_000\)/);
  assert.doesNotMatch(modal, /a\.remove\(\);\s*\n\s*URL\.revokeObjectURL\(url\);/);
});
