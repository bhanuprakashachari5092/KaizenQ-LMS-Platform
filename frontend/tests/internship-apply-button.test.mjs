import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const card = readFileSync(new URL('../src/components/careers/InternshipCard.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
const tab = readFileSync(new URL('../src/components/internship/StudentInternshipsTab.tsx', import.meta.url), 'utf8');
const careers = readFileSync(new URL('../src/pages/careers/CareersPage.tsx', import.meta.url), 'utf8');
const service = readFileSync(new URL('../src/services/internshipService.ts', import.meta.url), 'utf8');
const crm = readFileSync(new URL('../src/pages/admin/AdminCrmErp.tsx', import.meta.url), 'utf8');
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
  assert.match(css, /\.kq-intern-actions \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(6\.75rem, 1fr\)\);/s);
  assert.match(css, /\.kq-intern-btn \{[^}]*min-height: 2\.75rem;/s);
  assert.match(css, /\.kq-intern-btn-ghost \{[^}]*min-height: 2\.75rem;/s);
  assert.match(css, /\.kq-intern-btn, \.kq-intern-btn-ghost \{ font-size: 0\.72rem;/);
});
test('title stays white in light mode', () => {
  assert.match(css, /\.kq-intern-card \.kq-intern-title \{[^}]*color: #ffffff;/s);
});

test('dashboard card is normal flow, not overlay (Manoj 30 Dec screenshot)', () => {
  assert.match(card, /kq-intern-cover/);
  assert.doesNotMatch(card, /kq-intern-layer/);
  assert.match(css, /\.kq-intern-card \{[^}]*display: flex;[^}]*flex-direction: column;/s);
  assert.doesNotMatch(css, /\.kq-intern-card \{[^}]*height: 24\.5rem/s);
  assert.match(css, /\.kq-intern-cover \{[^}]*aspect-ratio: 16 \/ 9;/s);
  assert.match(css, /html:not\(\.dark\) \.kq-intern-card \.kq-intern-title/);
  assert.match(css, /\.kq-intern-chip \{[^}]*overflow-wrap: anywhere;/s);
  assert.match(tab, /<InternshipCard/);
  assert.match(careers, /<InternshipCard/);
});
test('applicants: verified save, Admin reads same collection, no local-only success', () => {
  assert.match(service, /internship_applications/);
  assert.match(service, /if \(!apiSaved && !firestoreSaved\)/);
  assert.match(service, /could not be saved to KaizenQ Admin/);
  assert.match(service, /saved\.data\(\) as any\)\.full_name !== newApp\.fullName/);
  const adminRead = service.slice(service.indexOf('async adminGetApplications'));
  assert.doesNotMatch(adminRead.slice(0, adminRead.indexOf('async adminUpdateApplicationStatus')), /LOCAL_STORAGE_APPLICATIONS_KEY/);
  assert.match(crm, /Applicants \(\$\{applicants\.length\}\)/);
  assert.match(crm, /collection\(db, 'internship_applications'\)/);
});
test('admin post/publish auto-displays student + public, deleted/draft hidden', () => {
  assert.match(service, /subscribeOpenInternships/);
  assert.match(service, /onSnapshot\(\s*collection\(db, 'internships'\)/);
  assert.match(tab, /subscribeOpenInternships/);
  assert.match(careers, /subscribeOpenInternships/);
  assert.match(service, /status === 'DRAFT' \|\| status === 'ARCHIVED' \|\| status === 'CLOSED'/);
  assert.match(service, /String\(item\.status \|\| 'PUBLISHED'\)\.toUpperCase\(\)/);
});

test('admin delete hard-deletes Firebase doc, tombstone stops resurrection', () => {
  assert.match(service, /deleteDoc\(doc\(db!, 'internships', id\)\)/);
  assert.match(service, /deleted_internships/);
  assert.match(service, /Opening still exists in Firebase after delete/);
  assert.match(service, /getFirestoreDeletedInternshipIds/);
  const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/deleted_internships\//);
});
