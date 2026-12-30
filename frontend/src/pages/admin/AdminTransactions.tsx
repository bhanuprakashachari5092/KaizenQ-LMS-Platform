import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  IndianRupee,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { paymentService, type TransactionRecord } from '@/services/paymentService';

function formatDate(raw: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminTransactions: React.FC = () => {
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [loadError, setLoadError] = useState('');
  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const list = await paymentService.getAllTransactions();
      setTransactions(list);
      setLoadError('');
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load transaction history.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Real-time: verified payments appear here the moment Firestore changes.
  useEffect(
    () =>
      paymentService.subscribeToTransactions(
        (list) => {
          setTransactions(list);
          setLoadError('');
          setLoading(false);
        },
        (err) => {
          setLoadError(err.message);
          setLoading(false);
        }
      ),
    []
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (tx) =>
        (tx.studentName || '').toLowerCase().includes(q) ||
        (tx.studentEmail || '').toLowerCase().includes(q) ||
        (tx.courseTitle || '').toLowerCase().includes(q) ||
        (tx.paymentId || '').toLowerCase().includes(q) ||
        (tx.orderId || '').toLowerCase().includes(q)
    );
  }, [transactions, searchQuery]);

  const totalRevenue = useMemo(
    () => transactions.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0),
    [transactions]
  );

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      toast.info('No transactions to export.');
      return;
    }
    const headers = ['Date', 'Student Name', 'Student Email', 'Course', 'Amount', 'Method', 'Payment ID', 'Order ID', 'Status'];
    const rows = filtered.map((tx) => [
      tx.paidAt,
      tx.studentName,
      tx.studentEmail,
      tx.courseTitle,
      tx.amount,
      tx.paymentMethod,
      tx.paymentId,
      tx.orderId,
      tx.status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaizenq-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto pb-12 space-y-6 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 flex items-center justify-center text-[#0284c7]">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Transaction History
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Live server-verified course payments from Firestore. Unverified browser claims are not counted as revenue.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void loadTransactions()}
            disabled={loading}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-600 text-sm">{loadError}</div>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Revenue
          </span>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 inline-flex items-center gap-0.5 block">
            <IndianRupee className="w-5 h-5 text-[#0284c7]" />
            <span>{totalRevenue.toLocaleString('en-IN')}</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Completed Payments
          </span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {transactions.length}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0284c7]">
            Filtered Results
          </span>
          <div className="text-2xl font-black text-[#0284c7] mt-1">
            {filtered.length}
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search student, email, course, or payment ID..."
          className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm focus:outline-none focus:border-[#0284c7]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* List / Table */}
      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-[#0284c7]" />
          <span>Loading completed transactions...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
          <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
            No completed course transactions found.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Borderless Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[820px] text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">Student</th>
                  <th className="py-3 px-4">Course</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Payment ID / Method</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 pl-4 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 pr-4">
                      <div className="font-bold text-slate-900 dark:text-white">{tx.studentName || 'Student'}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{tx.studentEmail || '—'}</div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-200 max-w-xs truncate">
                      {tx.courseTitle || tx.courseId}
                      {tx.couponCode && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-[#0284c7] text-[10px] font-mono">
                          {tx.couponCode}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-extrabold text-slate-900 dark:text-white">
                      ₹{Number(tx.amount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <div>{tx.paymentId || tx.orderId || '—'}</div>
                      <div className="text-slate-400 font-sans">{tx.paymentMethod || 'Razorpay'}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{tx.status}</span>
                      </span>
                    </td>
                    <td className="py-3.5 pl-4 text-right text-slate-500 dark:text-slate-400">
                      {formatDate(tx.paidAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filtered.map((tx) => (
              <article
                key={tx.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{tx.studentName || 'Student'}</div>
                    <div className="text-[11px] text-slate-500">{tx.studentEmail}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                    {tx.status}
                  </span>
                </div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">{tx.courseTitle}</div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                    ₹{Number(tx.amount || 0).toLocaleString('en-IN')}
                  </span>
                  <span className="text-slate-500">{formatDate(tx.paidAt)}</span>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default AdminTransactions;
