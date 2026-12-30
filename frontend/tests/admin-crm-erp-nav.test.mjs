import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const layout = fs.readFileSync(new URL('../src/layouts/DashboardLayout.tsx', import.meta.url), 'utf8');
const iso = fs.readFileSync(new URL('../src/components/admin/AdminIsometricMenu.tsx', import.meta.url), 'utf8');
const required = ['/admin/dashboard','/admin/courses','/admin/course-content','/admin/careers','/admin/students','/admin/enrollments','/admin/assessments','/admin/tutor-usage','/admin/ai-interviewer','/admin/coupons','/admin/transactions','/admin/users','/admin/cohorts','/admin/text-courses','/admin/courses/bulk-import'];
test('admin CRM/ERP menu shows every admin section', () => {
  for (const href of required) {
    assert.ok(layout.includes(`href: '${href}'`), `layout missing ${href}`);
    assert.ok(iso.includes(`href: '${href}'`), `iso missing ${href}`);
  }
});
