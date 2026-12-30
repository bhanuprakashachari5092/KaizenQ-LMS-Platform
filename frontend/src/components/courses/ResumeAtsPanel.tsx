import React, { useMemo, useState } from 'react';
import { ShieldCheck, Briefcase, CheckCircle2, AlertCircle } from 'lucide-react';
import { analyzeResume, type AtsResumeInput } from '@/services/resumeAts';

export const ResumeAtsPanel: React.FC<{ resume: AtsResumeInput }> = ({ resume }) => {
  const [jd, setJd] = useState('');
  const report = useMemo(() => analyzeResume(resume, jd), [resume, jd]);
  return (
    <div className="no-print p-5 rounded-3xl border border-emerald-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-500" /> ATS Checker — real rubric, no random score
        </h3>
        <div className="text-right">
          <span className="text-3xl font-black text-emerald-600">{report.score}</span>
          <span className="text-xs font-bold text-slate-500"> / 100 · {report.grade}</span>
        </div>
      </div>
      <div className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
        <div className="h-full bg-emerald-500 transition-all" style={{ width: `${report.score}%` }} />
      </div>
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">{report.note}</p>
      <textarea value={jd} onChange={e => setJd(e.target.value)} rows={3}
        placeholder="Paste a job description here for exact keyword matching (optional)"
        className="w-full p-3 text-xs bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
      {report.missingKeywords.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Missing JD keywords — add only if true for you: <strong>{report.missingKeywords.join(', ')}</strong>
        </p>
      )}
      <div className="grid sm:grid-cols-2 gap-2">
        {report.checks.map(c => (
          <div key={c.id} className="flex gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-100 dark:border-zinc-800">
            {c.points === c.max
              ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              : <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />}
            <div className="text-[11px] leading-snug">
              <div className="font-bold text-slate-800 dark:text-zinc-100">{c.label}: {c.points}/{c.max}</div>
              <div className="text-slate-500 dark:text-zinc-400">{c.evidence}</div>
              {c.fix && <div className="text-amber-700 dark:text-amber-300">Fix: {c.fix}</div>}
            </div>
          </div>
        ))}
      </div>
      <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2 pt-1">
        <Briefcase className="w-4 h-4 text-indigo-500" /> Job roles you fit (ML matching from your real skills)
      </h4>
      {report.roles.length === 0 ? (
        <p className="text-xs text-slate-500">Add your real skills and projects above — role suggestions appear automatically from evidence, never guessed.</p>
      ) : (
        <div className="space-y-2">
          {report.roles.map(r => (
            <div key={r.role} className="p-3 rounded-xl border border-indigo-100 dark:border-zinc-800 bg-indigo-50/50 dark:bg-zinc-950">
              <div className="flex justify-between text-xs font-bold text-slate-900 dark:text-white">
                <span>{r.role}</span><span className="text-indigo-600">{r.fitPercent}% ML fit</span>
              </div>
              <div className="h-1.5 mt-1.5 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                <div className="h-full bg-indigo-500" style={{ width: `${r.fitPercent}%` }} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5">{r.evidence}</p>
              {r.missing.length > 0 && <p className="text-[11px] text-slate-500 dark:text-zinc-400">Learn next: {r.missing.join(', ')}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
