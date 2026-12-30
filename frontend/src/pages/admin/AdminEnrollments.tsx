import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { isAdminUserEmail } from '@/utils/adminAuth';
import { assessDropoutRisk, type DropoutRiskLevel, type DropoutRiskQuizAttempt } from '@/services/dropoutRisk';

interface EnrollmentRow {
  id: string;
  user_id?: string;
  user_name?: string;
  user_email?: string;
  course_id?: string;
  course_slug?: string;
  course_title?: string;
  status?: string;
  access_type?: string;
  amount?: number | null;
  coupon_code?: string | null;
  payment_id?: string | null;
  progress?: number;
  progressPercentage?: number;
  progress_percentage?: number;
  completed?: boolean;
  enrolled_at?: string;
  progress_updated_at?: unknown;
  updated_at?: unknown;
}

type RiskFilter = 'all' | DropoutRiskLevel;

const RISK_BADGE: Record<DropoutRiskLevel, string> = {
  high: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  medium: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  low: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  insufficient: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};
const RISK_LABEL: Record<DropoutRiskLevel, string> = {
  high: 'High risk', medium: 'Medium risk', low: 'Low risk', insufficient: 'Insufficient data',
};

const fmtDate = (v?: string) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

export const AdminEnrollments: React.FC = () => {
  const { user, userProfile } = useAuth();
  const isAdmin = isAdminUserEmail(user?.email) || userProfile?.role === 'admin';
  const [rows, setRows] = useState<EnrollmentRow[]>([]);
  const [unreadIds, setUnreadIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [quizAttempts, setQuizAttempts] = useState<DropoutRiskQuizAttempt[]>([]);
  const [quizUnavailable, setQuizUnavailable] = useState(false);
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');

  useEffect(() => {
    if (!db || !isAdmin) { setLoading(false); return; }
    const unsubEnroll = onSnapshot(
      collection(db, 'enrollments'),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as EnrollmentRow[];
        list.sort((a, b) => String(b.enrolled_at || '').localeCompare(String(a.enrolled_at || '')));
        setRows(list);
        setLoading(false);
      },
      (err) => { setError(err?.message || 'Failed to load enrollments. Check Firestore rules are published.'); setLoading(false); }
    );
    const unsubNotif = onSnapshot(
      collection(db, 'admin_notifications'),
      (snap) => setUnreadIds(snap.docs.filter((d) => (d.data() as any).read === false).map((d) => d.id)),
      () => setUnreadIds([])
    );
    // Quiz signal for dropout risk, live (read-only, admin-only rules).
    const unsubQuiz = onSnapshot(
      query(collection(db, 'quizAttempts'), orderBy('created_at', 'desc'), limit(500)),
      (snap) => { setQuizAttempts(snap.docs.map((d) => d.data() as DropoutRiskQuizAttempt)); setQuizUnavailable(false); },
      () => { setQuizAttempts([]); setQuizUnavailable(true); }
    );
    return () => { unsubEnroll(); unsubNotif(); unsubQuiz(); };
  }, [isAdmin]);

  const riskById = useMemo(() => {
    const now = Date.now();
    return new Map(rows.map((r) => [r.id, assessDropoutRisk(r, quizAttempts, now)]));
  }, [rows, quizAttempts]);

  const riskCounts = useMemo(() => {
    const counts: Record<RiskFilter, number> = { all: rows.length, high: 0, medium: 0, low: 0, insufficient: 0 };
    riskById.forEach((risk) => { counts[risk.level] += 1; });
    return counts;
  }, [rows, riskById]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (riskFilter !== 'all' && riskById.get(r.id)?.level !== riskFilter) return false;
      if (!q) return true;
      return [r.user_name, r.user_email, r.course_title, r.course_id, r.coupon_code]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [rows, search, riskFilter, riskById]);

  const totalRevenue = rows.reduce((sum, r) => sum + (typeof r.amount === 'number' ? r.amount : 0), 0);
  const paidCount = rows.filter((r) => r.access_type === 'PAID' || (r.amount ?? 0) > 0).length;
  const uniqueStudents = new Set(rows.map((r) => r.user_id || r.user_email).filter(Boolean)).size;

  const markAllRead = async () => {
    if (!db || unreadIds.length === 0) return;
    try {
      const batch = writeBatch(db);
      unreadIds.slice(0, 400).forEach((id) => batch.update(doc(db, 'admin_notifications', id), { read: true }));
      await batch.commit();
    } catch {
      await Promise.allSettled(unreadIds.map((id) => updateDoc(doc(db!, 'admin_notifications', id), { read: true })));
    }
  };

  if (!isAdmin) {
    return <div className="p-6 text-sm text-slate-600">Admin only. Sign in with an admin account to view enrolled students.</div>;
  }

  const card = (label: string, value: React.ReactNode) => (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-[11px] font-bold uppercase text-slate-400">{label}</p>
      <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{value}</p>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto pb-12 space-y-6 text-slate-900 dark:text-slate-100">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Enrolled Students
            {unreadIds.length > 0 && (
              <span className="ml-3 align-middle text-xs font-black bg-rose-500 text-white px-2.5 py-1 rounded-full">
                {unreadIds.length} new
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Every student enrollment appears here live, with a dropout-risk view for admins. Risk uses real inactivity, progress since the enrollment date (no course deadline is set), and quiz averages — nothing is written back.
          </p>
        </div>
        {unreadIds.length > 0 && (
          <button onClick={markAllRead} className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer">
            Mark all as read
          </button>
        )}
      </header>

      {error && <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-600 text-sm">{error}</div>}
      {quizUnavailable && (
        <div className="p-4 rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm">
          Quiz data unavailable, so risk below uses enrollment activity and progress only.
        </div>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {card('Total Enrollments', rows.length)}
        {card('Unique Students', uniqueStudents)}
        {card('Paid Enrollments', paidCount)}
        {card('Collected (recorded)', `₹${totalRevenue.toLocaleString('en-IN')}`)}
      </div>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold">All enrollments</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student, email, course, coupon…"
            className="w-full sm:w-72 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Filter by dropout risk">
          {([
            ['all', 'All'], ['high', 'High'], ['medium', 'Medium'], ['insufficient', 'Insufficient data'],
          ] as [RiskFilter, string][]).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setRiskFilter(value)}
              className={`px-3.5 py-2.5 min-h-[40px] rounded-full text-xs font-bold cursor-pointer border ${riskFilter === value
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'}`}
            >
              {label} ({riskCounts[value]})
            </button>
          ))}
        </div>
        {loading ? (
          <p className="text-sm text-slate-400">Loading enrollments…</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-slate-400">No enrollments match. When a student enrolls in a course, they will appear here automatically.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px] lg:min-w-[1080px]">
              <thead>
                <tr className="text-left text-slate-400 text-xs uppercase">
                  <th className="py-2 pr-3">Student</th><th className="pr-3">Course</th><th className="pr-3">Date</th>
                  <th className="pr-3 hidden lg:table-cell">Amount</th><th className="pr-3 hidden lg:table-cell">Coupon</th><th className="pr-3 hidden lg:table-cell">Type</th><th className="pr-3">Progress</th>
                  <th className="pr-3">Dropout risk</th><th className="pr-3">Last active</th><th className="pr-3">Reason</th><th>Suggested action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const isNew = unreadIds.includes(r.id);
                  const risk = riskById.get(r.id);
                  return (
                    <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800 align-top">
                      <td className="py-3 pr-3 font-semibold">
                        {r.user_name || r.user_email?.split('@')[0] || 'Student'}
                        {isNew && <span className="ml-2 text-[10px] font-black bg-rose-500 text-white px-1.5 py-0.5 rounded-full">NEW</span>}
                        <span className="block text-xs font-normal text-slate-400">{r.user_email || '—'}</span>
                      </td>
                      <td className="py-3 pr-3">{r.course_title || r.course_id || '—'}</td>
                      <td className="py-3 pr-3 text-slate-500 whitespace-nowrap">{fmtDate(r.enrolled_at)}</td>
                      <td className="py-3 pr-3 font-bold hidden lg:table-cell">{typeof r.amount === 'number' ? `₹${r.amount.toLocaleString('en-IN')}` : '—'}</td>
                      <td className="py-3 pr-3 hidden lg:table-cell">{r.coupon_code ? <span className="font-mono text-xs bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full">{r.coupon_code}</span> : '—'}</td>
                      <td className="py-3 pr-3 hidden lg:table-cell">{r.access_type || ((r.amount ?? 0) > 0 ? 'PAID' : 'FREE')}</td>
                      <td className="py-3 pr-3">{risk?.progress === null || risk?.progress === undefined ? '—' : `${Math.round(risk.progress)}%`}</td>
                      <td className="py-3 pr-3">
                        {risk && (
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap ${RISK_BADGE[risk.level]}`}>
                            {risk.excluded ? risk.reasons[0] : RISK_LABEL[risk.level]}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-slate-500 whitespace-nowrap">
                        {risk?.lastActiveAt ? fmtDate(new Date(risk.lastActiveAt).toISOString()) : '—'}
                        {risk?.daysInactive !== null && risk?.daysInactive !== undefined && (
                          <span className="block text-xs text-slate-400">{risk.daysInactive} day{risk.daysInactive === 1 ? '' : 's'} ago</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 min-w-[180px] max-w-[260px] break-words text-slate-600 dark:text-slate-300">
                        {risk?.reasons.join('; ') || '—'}
                        {risk && risk.quizCount > 0 && (
                          <span className="block text-xs text-slate-400 mt-1">Quiz avg {risk.quizAvg}% ({risk.quizCount} attempt{risk.quizCount === 1 ? '' : 's'})</span>
                        )}
                      </td>
                      <td className="py-3 min-w-[160px] max-w-[240px] break-words text-slate-600 dark:text-slate-300">{risk?.suggestedAction || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default AdminEnrollments;
