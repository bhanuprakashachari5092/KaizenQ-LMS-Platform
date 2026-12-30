import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Building2,
  Copy,
  Download,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import { SEOHead } from '@/components/seo/SEOHead';

interface CohortRecord {
  id: string;
  collegeName: string;
  code: string;
  maxSeats: number;
  isActive: boolean;
  createdAt: string;
  joinedStudents: Array<{ uid: string; name: string; email: string }>;
}

export const AdminCohorts: React.FC = () => {
  const [cohorts, setCohorts] = useState<CohortRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [collegeName, setCollegeName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [maxSeats, setMaxSeats] = useState('100');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadCohorts = async () => {
    if (!isFirebaseConfigured || !db) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cohortSnap, profilesSnap] = await Promise.all([
        getDocs(collection(db, 'cohorts')),
        getDocs(query(collection(db, 'profiles'), where('cohortCode', '!=', ''))),
      ]);

      const studentsByCode = new Map<string, Array<{ uid: string; name: string; email: string }>>();
      profilesSnap.forEach((pDoc) => {
        const d = pDoc.data() || {};
        const code = String(d.cohortCode || '').trim().toUpperCase();
        if (!code) return;
        const arr = studentsByCode.get(code) || [];
        arr.push({
          uid: pDoc.id,
          name: String(d.fullName || d.name || d.email || 'Student'),
          email: String(d.email || ''),
        });
        studentsByCode.set(code, arr);
      });

      const list: CohortRecord[] = cohortSnap.docs.map((cDoc) => {
        const d = cDoc.data() || {};
        const code = String(d.code || cDoc.id).trim().toUpperCase();
        return {
          id: cDoc.id,
          collegeName: String(d.collegeName || 'Partner Institution'),
          code,
          maxSeats: Number(d.maxSeats || 100),
          isActive: d.isActive !== false,
          createdAt: String(d.createdAt || ''),
          joinedStudents: studentsByCode.get(code) || [],
        };
      });

      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setCohorts(list);
    } catch (err: any) {
      console.error('[AdminCohorts] load error:', err);
      toast.error(err?.message || 'Failed to load cohorts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCohorts();
  }, []);

  const handleCreateCohort = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !isFirebaseConfigured) return;

    const cleanName = collegeName.trim();
    const cleanCode = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const seats = Math.max(1, parseInt(maxSeats, 10) || 100);

    if (!cleanName || cleanCode.length < 4) {
      toast.error('Enter a college name and an invite code (at least 4 characters).');
      return;
    }

    setCreating(true);
    try {
      await setDoc(doc(db, 'cohorts', cleanCode), {
        collegeName: cleanName,
        code: cleanCode,
        maxSeats: seats,
        isActive: true,
        createdAt: new Date().toISOString(),
      });
      toast.success(`Cohort ${cleanCode} created for ${cleanName}.`);
      setCollegeName('');
      setInviteCode('');
      setMaxSeats('100');
      await loadCohorts();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create cohort.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (cohort: CohortRecord) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'cohorts', cohort.id), { isActive: !cohort.isActive });
      setCohorts((prev) =>
        prev.map((c) => (c.id === cohort.id ? { ...c, isActive: !c.isActive } : c))
      );
      toast.success(`${cohort.code} ${!cohort.isActive ? 'activated' : 'paused'}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update cohort.');
    }
  };

  const handleDelete = async (cohort: CohortRecord) => {
    if (!db) return;
    try {
      await deleteDoc(doc(db, 'cohorts', cohort.id));
      setCohorts((prev) => prev.filter((c) => c.id !== cohort.id));
      toast.success(`Cohort ${cohort.code} deleted.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete cohort.');
    }
  };

  const handleCopyInvite = async (code: string) => {
    const text = `${window.location.origin}/settings?cohort=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(code);
      toast.success(`Invite link copied for ${code}`);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      toast.error('Could not copy invite link.');
    }
  };

  const handleExportCsv = (cohort: CohortRecord) => {
    const rows = [
      ['College', 'Cohort Code', 'Student Name', 'Email', 'User ID'],
      ...cohort.joinedStudents.map((s) => [cohort.collegeName, cohort.code, s.name, s.email, s.uid]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cohort-${cohort.code.toLowerCase()}-students.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 pb-12">
      <SEOHead title="College & Bootcamp Cohorts | KaizenQ Admin" description="Manage B2B college cohorts and seat limits." />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-indigo-600 dark:text-cyan-400" />
            <span>College &amp; Bootcamp Cohorts</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Create bulk seat invite codes for partner colleges, bootcamps, and corporate teams.
          </p>
        </div>

        <button
          type="button"
          onClick={loadCohorts}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Create New Cohort Form */}
      <form
        onSubmit={handleCreateCohort}
        className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end"
      >
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
            College / Organization Name
          </label>
          <input
            type="text"
            value={collegeName}
            onChange={(e) => setCollegeName(e.target.value)}
            placeholder="e.g. JNTU Hyderabad CSE 2026"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold focus:border-indigo-500 focus:outline-hidden"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
            Invite Code
          </label>
          <input
            type="text"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
            placeholder="JNTU-2026"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold uppercase focus:border-indigo-500 focus:outline-hidden"
          />
        </div>

        <div className="flex items-end gap-2">
          <div className="space-y-1.5 w-24">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Seats</label>
            <input
              type="number"
              min={1}
              max={5000}
              value={maxSeats}
              onChange={(e) => setMaxSeats(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold focus:border-indigo-500 focus:outline-hidden"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Saving...' : 'Create'}</span>
          </button>
        </div>
      </form>

      {/* Cohorts List */}
      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading cohorts...</div>
      ) : cohorts.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          No college cohorts created yet. Use the form above to issue your first bulk invite code.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cohorts.map((cohort) => {
            const used = cohort.joinedStudents.length;
            const pct = Math.min(100, Math.round((used / Math.max(1, cohort.maxSeats)) * 100));
            return (
              <div
                key={cohort.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {cohort.collegeName}
                    </h2>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-cyan-300 border border-indigo-200 dark:border-indigo-800 font-mono text-[11px] font-bold">
                      {cohort.code}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleActive(cohort)}
                    className={`px-3 py-2 min-h-[36px] rounded-full text-[11px] font-bold cursor-pointer ${
                      cohort.isActive
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {cohort.isActive ? 'Active' : 'Paused'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      <span>Seats Used</span>
                    </span>
                    <span className="font-bold">
                      {used} / {cohort.maxSeats} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-600 dark:bg-cyan-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyInvite(cohort.code)}
                      className="px-3 py-2.5 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {copiedCode === cohort.code ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy Invite Link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCsv(cohort)}
                      disabled={used === 0}
                      className="px-3 py-2.5 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(cohort)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    title="Delete Cohort"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminCohorts;
