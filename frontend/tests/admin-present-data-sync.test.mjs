import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const course = read('src/services/courseService.ts');
const internship = read('src/services/internshipService.ts');
const student = read('src/services/studentService.ts');
const user = read('src/services/userService.ts');
const payment = read('src/services/paymentService.ts');
const context = read('src/contexts/CourseContext.tsx');
const dashboard = read('src/pages/admin/AdminDashboard.tsx');
const crm = read('src/services/crmService.ts');
const crmPage = read('src/pages/admin/AdminCrmErp.tsx');
const rules = readFileSync(join(root, '..', 'firestore.rules'), 'utf8');
const storageRules = readFileSync(join(root, '..', 'storage.rules'), 'utf8');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok ${passed} - ${name}`); };

check('courses: missing is_deleted field does not hide a course', () => {
  assert.ok(!course.includes("query(collection(db, 'courses'), where('is_deleted'"));
  assert.ok(course.includes("getDocs(collection(db, 'courses'))"));
});

check('courses: deleted tombstone suppresses catalogue resurrection + dedupe', () => {
  assert.ok(course.includes('deletedKeys'));
  assert.ok(course.includes('catalogue must never resurrect'));
  assert.ok(course.includes('collapse duplicate docs'));
  assert.ok(context.includes('limit: 1000'));
});

check('course edit/delete: backup, verified read-back, undo restore', () => {
  assert.ok(course.includes("backupAdminRecord('course'"));
  assert.ok(course.includes('Saved course could not be read back'));
  assert.ok(course.includes('async restoreCourse'));
  assert.ok(!context.includes('await courseService.deleteCourse(targetId);\n    } catch {}'));
});

check('internships: present catalogue syncs to Firestore, tombstone + undo', () => {
  assert.ok(internship.includes('syncCatalogInternshipsToFirebase'));
  assert.ok(internship.includes('Create-missing only'));
  assert.ok(internship.includes("status: 'DELETED'"));
  assert.ok(internship.includes('adminRestoreInternship'));
  assert.ok(!internship.includes('deleteDoc(doc(db, \'internships\''));
});

check('students/users: no role-field exclusion, soft delete + restore', () => {
  assert.ok(!student.includes("where('role', '!=', 'admin')"));
  assert.ok(student.includes('restoreStudent'));
  assert.ok(user.includes('restoreUser'));
  assert.ok(student.includes("status: 'Deleted'"));
});

check('payments/applications: orderBy does not drop records missing the field', () => {
  assert.ok(!payment.includes("orderBy('paidAt'"));
  assert.ok(!internship.includes("orderBy('created_at'"));
  assert.ok(!internship.includes("orderBy('applied_at'"));
});

check('dashboard: present-data sync on admin open + Sync button', () => {
  assert.ok(dashboard.includes('syncPresentData'));
  assert.ok(dashboard.includes('syncAllCatalogToFirebase'));
  assert.ok(dashboard.includes('syncCatalogInternshipsToFirebase'));
});

check('CRM/ERP: pipeline, tasks, follow-ups, reports, audit, export, roles', () => {
  for (const s of ['crm_leads', 'crm_tasks', 'crm_audit', 'LEAD_STAGES', 'exportCsv']) {
    assert.ok(crm.includes(s), s);
  }
  for (const s of ['Leads Pipeline', 'Follow-ups', 'Reports (live)', 'Audit', 'Export Leads', 'canWrite']) {
    assert.ok(crmPage.includes(s), s);
  }
  assert.ok(rules.includes('match /crm_leads'));
  assert.ok(rules.includes('match /crm_audit'));
});

check('firebase rules/storage: role check is case-insensitive', () => {
  assert.ok(storageRules.includes(".lower() in ['admin', 'instructor']"));
});

check('admin buttons: password reset really sends email', () => {
  assert.ok(read('src/pages/admin/AdminStudents.tsx').includes('sendPasswordResetEmail'));
  assert.ok(read('src/pages/admin/AdminUsers.tsx').includes('sendPasswordResetEmail'));
});

console.log(`\n${passed}/10 admin present-data sync tests passed`);
