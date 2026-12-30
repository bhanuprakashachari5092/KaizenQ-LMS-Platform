import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const layout = read('../src/layouts/DashboardLayout.tsx');
const charts = read('../src/components/admin/AdminAnalyticsCharts.tsx');
const css = read('../src/styles/index.css');

test('admin CRM/ERP: sidebar on laptop/desktop, rotary dock only below lg', () => {
  assert.ok(layout.includes('const showSidebar = isAdmin || isInstructor;'));
  assert.ok(layout.includes('<div className="lg:hidden">'));
  assert.ok(layout.includes('max-w-[1600px]'));
  assert.ok(layout.includes('pb-28 lg:pb-10'));
  assert.ok(layout.includes('min-h-[44px]'));
});

test('admin chart never crashes on empty visitor trend', () => {
  assert.ok(charts.includes('visitorStats.dailyTrend?.length ? visitorStats.dailyTrend : EMPTY_STATS.dailyTrend'));
});

test('admin tables keep readable columns inside horizontal scroll areas', () => {
  assert.ok(read('../src/pages/admin/AdminStudents.tsx').includes('min-w-[860px]'));
  assert.ok(read('../src/pages/admin/AdminTransactions.tsx').includes('min-w-[820px]'));
  assert.ok(read('../src/pages/admin/AdminCoupons.tsx').includes('min-w-[780px]'));
  assert.ok(read('../src/pages/admin/AdminInternships.tsx').includes('min-w-[1120px]'));
  assert.ok(read('../src/pages/admin/AdminEnrollments.tsx').includes('min-w-[760px] lg:min-w-[1080px]'));
});

test('admin filters and actions are touch sized, inputs do not zoom on iOS', () => {
  const students = read('../src/pages/admin/AdminStudents.tsx');
  assert.ok(students.includes('min-h-[44px] px-2.5 text-base sm:text-sm'));
  assert.ok(students.includes('xl:grid-cols-6'));
  assert.ok(read('../src/pages/admin/AdminEnrollments.tsx').includes('min-h-[40px]'));
  assert.ok(read('../src/pages/admin/Courses.tsx').includes('min-h-[44px]'));
});

test('rotary dock respects phone safe area', () => {
  assert.ok(css.includes('env(safe-area-inset-bottom'));
});

test('content studio is usable on phone and tablet', () => {
  const studio = read('../src/pages/admin/AdminContentStudio.tsx');
  assert.ok(studio.includes('h-dvh w-full'));
  assert.ok(studio.includes('window.innerWidth >= 1024'));
  assert.ok(studio.includes('w-[min(20rem,85vw)]'));
});
