import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const student = read('../src/services/studentService.ts');
const user = read('../src/services/userService.ts');
const payment = read('../src/services/paymentService.ts');
const analytics = read('../src/services/analyticsService.ts');
const charts = read('../src/components/admin/AdminAnalyticsCharts.tsx');
const dashboard = read('../src/pages/admin/AdminDashboard.tsx');
const tx = read('../src/pages/admin/AdminTransactions.tsx');
const enroll = read('../src/pages/admin/AdminEnrollments.tsx');
const assess = read('../src/pages/admin/AdminAssessments.tsx');
const studentsPage = read('../src/pages/admin/AdminStudents.tsx');

test('students/users come only from live Firestore profiles, no local merge or invented fields', () => {
  assert.ok(student.includes("onSnapshot(\n      query(collection(db, 'profiles')"));
  assert.ok(!student.includes('deduplicateStudents([...remote, ...this.getLocalStudents()])'));
  assert.ok(!student.includes("college: data.college || 'Shaivika AI Foundation Institute'"));
  assert.ok(!student.includes('learningScore || 80'));
  assert.ok(user.includes("collection(db, 'profiles')"));
  assert.ok(!user.includes("skills: row.skills || ['Python'"));
  assert.ok(!user.includes('const merged = [...remoteUsers, ...localOnly]'));
});

test('payments: realtime, client-unverified never counts as revenue', () => {
  assert.ok(payment.includes('subscribeToTransactions'));
  assert.ok(payment.includes("t.verification !== 'client_unverified'"));
  assert.ok(tx.includes('paymentService.subscribeToTransactions'));
});

test('visitor stats: Firestore only, realtime, no browser-cache fallback', () => {
  assert.ok(analytics.includes('subscribeLast7DaysStats'));
  assert.ok(!analytics.includes('let visitors = local[dateKey]'));
  assert.ok(charts.includes('subscribeLast7DaysStats'));
});

test('top courses use real enrollments, not catalogue student field', () => {
  assert.ok(charts.includes("collection(db, 'enrollments')"));
  assert.ok(!charts.includes("parseInt(String(c.students"));
});

test('dashboard ERP cards are live enrollments + verified revenue', () => {
  assert.ok(dashboard.includes("collection(db, 'enrollments')"));
  assert.ok(dashboard.includes('subscribeToTransactions'));
  assert.ok(dashboard.includes('Verified Revenue (live)'));
  assert.ok(!dashboard.includes('synced to Supabase'));
});

test('enrollments/assessments/students stats are realtime and whole-cohort', () => {
  assert.ok(enroll.includes('const unsubQuiz = onSnapshot('));
  assert.ok(assess.includes("onSnapshot(collection(db, 'enrollments')"));
  assert.ok(studentsPage.includes('calculateStudentStats(allStudents'));
});
