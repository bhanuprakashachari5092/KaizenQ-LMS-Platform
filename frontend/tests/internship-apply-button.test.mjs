import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const card = readFileSync(new URL('../src/components/careers/InternshipCard.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
test('every internship card has Apply and Details buttons wired', () => {
  assert.match(card, /onClick=\{\(\) => onApply\(internship\)\}/);
  assert.match(card, /Apply Now/);
  assert.match(card, /onClick=\{\(\) => onViewDetails\(internship\)\}/);
  assert.match(card, />\s*Details\s*</);
});
test('actions are not hover-hidden (visible on phone)', () => {
  assert.doesNotMatch(css, /translateY\(52%\)/);
  assert.doesNotMatch(css, /\.kq-intern-details,\s*\n\s*\.kq-intern-actions \{\s*\n\s*opacity: 0/);
  assert.match(css, /\.kq-intern-actions \{[^}]*opacity: 1;[^}]*visibility: visible;/s);
});
test('buttons clear, aligned, touch size', () => {
  assert.match(css, /\.kq-intern-actions \{[^}]*grid-template-columns: 1fr auto;/s);
  assert.match(css, /\.kq-intern-btn \{[^}]*min-height: 2\.75rem;/s);
  assert.match(css, /\.kq-intern-btn-ghost \{[^}]*min-height: 2\.75rem;/s);
  assert.match(css, /\.kq-intern-btn, \.kq-intern-btn-ghost \{ font-size: 0\.72rem;/);
});
test('title stays white in light mode', () => {
  assert.match(css, /\.kq-intern-card \.kq-intern-title \{[^}]*color: #ffffff;/s);
});
