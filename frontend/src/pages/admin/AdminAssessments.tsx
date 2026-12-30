import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { AssignmentSubmissionsTable } from '@/components/admin/students/AssignmentSubmissionsTable';
import { TodayActivity } from '@/components/admin/students/TodayActivity';

interface Attempt { id: string; name?: string; email?: string; courseSlug?: string; courseTitle?: string; moduleTitle?: string; score?: number; total?: number; answered?: number; createdAt?: string; }
interface Follower { id: string; courseSlug?: string; courseTitle?: string; email?: string; name?: string; }

export const AdminAssessments: React.FC = () => {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [followers, setFollowers] = useState<Follower[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!db) { setError('Firebase is not configured.'); setLoading(false); return; }
    // Live Firestore tracking data; every count updates in real time.
    const onErr = (err: any) => { setError(err?.message || 'Failed to load tracking data.'); setLoading(false); };
    const unsubs = [
      onSnapshot(
        query(collection(db, 'quizAttempts'), orderBy('created_at', 'desc'), limit(500)),
        (snap) => { setAttempts(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))); setLoading(false); },
        onErr
      ),
      onSnapshot(collection(db, 'courseFollowers'),
        (snap) => setFollowers(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))), onErr),
      onSnapshot(collection(db, 'enrollments'),
        (snap) => setEnrollments(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }))), onErr),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const perCourse = useMemo(() => {
    const map = new Map<string, { course: string; followers: number; attempts: number; answered: number }>();
    const get = (k: string) => { if (!map.has(k)) map.set(k, { course: k, followers: 0, attempts: 0, answered: 0 }); return map.get(k)!; };
    followers.forEach(f => { get(f.courseTitle || f.courseSlug || 'Unknown').followers++; });
    enrollments.forEach((e: any) => { get(e.course_title || e.courseTitle || e.course_id || e.courseId || 'Unknown').followers++; });
    attempts.forEach(a => { const r = get(a.courseTitle || a.courseSlug || 'Unknown'); r.attempts++; r.answered += a.answered || a.total || 0; });
    return [...map.values()].sort((x, y) => y.followers - x.followers);
  }, [attempts, followers, enrollments]);

  const totalAnswered = attempts.reduce((s, a) => s + (a.answered || a.total || 0), 0);
  const avg = attempts.length ? Math.round(attempts.reduce((s, a) => s + ((a.score || 0) / Math.max(a.total || 1, 1)) * 100, 0) / attempts.length) : 0;
  const students = new Set(attempts.map(a => a.email || a.name)).size;

  const card = (label: string, value: React.ReactNode) => (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-[11px] font-bold uppercase text-slate-400">{label}</p>
      <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{value}</p>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto pb-12 space-y-6 text-slate-900 dark:text-slate-100">
      <header>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Assessments & Tracking</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">What each student did, their assignments and quiz scores, and how many students follow each course.</p>
      </header>
      {error && <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-600 text-sm">{error}</div>}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {card('Quiz Attempts', attempts.length)}
        {card('Questions Answered', totalAnswered)}
        {card('Students Attempted', students)}
        {card('Average Score', `${avg}%`)}
        {card('Course Followers', followers.length + enrollments.length)}
      </div>

      <AssignmentSubmissionsTable />
      <TodayActivity />

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="font-extrabold mb-3">Students following each course</h2>
        {loading ? <p className="text-sm text-slate-400">Loading…</p> : perCourse.length === 0 ? (
          <p className="text-sm text-slate-400">No tracking data yet. Data appears here as students open courses and attempt topic quizzes.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-slate-400 text-xs uppercase"><th className="py-2">Course</th><th>Followers</th><th>Quiz Attempts</th><th>Questions Answered</th></tr></thead>
            <tbody>{perCourse.map(r => (
              <tr key={r.course} className="border-t border-slate-100 dark:border-slate-800"><td className="py-2 font-semibold">{r.course}</td><td>{r.followers}</td><td>{r.attempts}</td><td>{r.answered}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="font-extrabold mb-3">Recent quiz attempts</h2>
        {loading ? <p className="text-sm text-slate-400">Loading…</p> : attempts.length === 0 ? (
          <p className="text-sm text-slate-400">No quiz attempts yet. When a student submits a topic assessment, their name, course, topic, questions answered and score will show here.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-slate-400 text-xs uppercase"><th className="py-2">Student</th><th>Course</th><th>Topic</th><th>Answered</th><th>Score</th><th>Date</th></tr></thead>
            <tbody>{attempts.slice(0, 100).map(a => (
              <tr key={a.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2 font-semibold">{a.name || a.email || 'Student'}<span className="block text-xs font-normal text-slate-400">{a.email || ''}</span></td>
                <td>{a.courseTitle || a.courseSlug}</td><td>{a.moduleTitle}</td>
                <td>{a.answered ?? a.total}/{a.total}</td>
                <td>{a.score}/{a.total} ({Math.round(((a.score || 0) / Math.max(a.total || 1, 1)) * 100)}%)</td>
                <td className="text-slate-400">{a.createdAt ? new Date(a.createdAt).toLocaleDateString() : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </div>
  );
};
export default AdminAssessments;
