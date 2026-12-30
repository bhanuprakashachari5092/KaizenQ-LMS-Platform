import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import {
  crmService, exportCsv, LEAD_STAGES,
  type CrmAuditEntry, type CrmLead, type CrmTask, type LeadStage,
} from '@/services/crmService';
import { paymentService } from '@/services/paymentService';

// Advanced CRM/ERP (MNC-style): leads pipeline, tasks, follow-ups,
// students/enrollments/payments reports, audit trail, role-gated access,
// search + filters + CSV export — all real-time Firestore, no demo data.

type Tab = 'pipeline' | 'applicants' | 'tasks' | 'followups' | 'reports' | 'audit';
interface Applicant { id: string; name: string; email: string; role: string; status: string; appliedAt: string; }

const inputCls =
  'w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500';
const btnCls =
  'px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50';
const ghostCls =
  'px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800';

export const AdminCrmErp: React.FC = () => {
  const { userProfile } = useAuth();
  const role = String(userProfile?.role || '').toLowerCase();
  const canWrite = role === 'admin';
  const [tab, setTab] = useState<Tab>('pipeline');
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [inquiries, setInquiries] = useState<CrmLead[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [audit, setAudit] = useState<CrmAuditEntry[]>([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [counts, setCounts] = useState({ students: 0, enrollments: 0, applications: 0, revenue: 0, payments: 0 });
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [leadForm, setLeadForm] = useState<Partial<CrmLead>>({ stage: 'New', source: 'Manual', value: 0 });
  const [taskForm, setTaskForm] = useState<Partial<CrmTask>>({ priority: 'Medium', status: 'Open' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onErr = (e: Error) => setError(e.message);
    const unsubs = [
      crmService.subscribeLeads(setLeads, onErr),
      crmService.subscribeInquiries(setInquiries, () => {}),
      crmService.subscribeTasks(setTasks, onErr),
      crmService.subscribeAudit(
        (list) => setAudit([...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
        () => {}
      ),
      paymentService.subscribeToTransactions(
        (list) => setCounts((c) => ({ ...c, payments: list.length, revenue: list.reduce((s, t) => s + (Number(t.amount) || 0), 0) })),
        () => {}
      ),
    ];
    if (db) {
      const alive = (row: any) => row?.is_deleted !== true && String(row?.status || '').toLowerCase() !== 'deleted';
      unsubs.push(
        onSnapshot(collection(db, 'profiles'), (snap) =>
          setCounts((c) => ({
            ...c,
            students: snap.docs.filter((d) => {
              const r: any = d.data();
              return alive(r) && String(r.role || 'student').toLowerCase() !== 'admin';
            }).length,
          })), () => {}),
        onSnapshot(collection(db, 'enrollments'), (snap) =>
          setCounts((c) => ({ ...c, enrollments: snap.docs.filter((d) => alive(d.data())).length })), () => {}),
        onSnapshot(collection(db, 'internship_applications'), (snap) => {
          // Applicants data, real-time from the same collection student
          // Apply writes to — name / role / status / count always match.
          const list = snap.docs.map((d) => {
            const r: any = d.data();
            return {
              id: d.id,
              name: r.full_name || r.fullName || 'Student',
              email: r.student_email || r.email || '',
              role: r.internship_title || r.internshipTitle || 'Internship',
              status: String(r.status || 'UNDER_REVIEW').toUpperCase(),
              appliedAt: r.applied_at || r.appliedAt || '',
            };
          }).sort((a, b) => String(b.appliedAt).localeCompare(String(a.appliedAt)));
          setApplicants(list);
          setCounts((c) => ({ ...c, applications: list.length }));
        }, () => {})
      );
    }
    return () => unsubs.forEach((u) => u());
  }, []);

  const allLeads = useMemo(() => {
    const converted = new Set(leads.map((l) => l.email.toLowerCase()).filter(Boolean));
    return [...leads, ...inquiries.filter((i) => !i.email || !converted.has(i.email.toLowerCase()))];
  }, [leads, inquiries]);

  const owners = useMemo(
    () => [...new Set([...allLeads.map((l) => l.owner), ...tasks.map((t) => t.owner)].filter(Boolean))],
    [allLeads, tasks]
  );

  const filteredLeads = allLeads.filter((l) => {
    const q = search.trim().toLowerCase();
    return (
      (stageFilter === 'ALL' || l.stage === stageFilter) &&
      (ownerFilter === 'ALL' || l.owner === ownerFilter) &&
      (!q || [l.name, l.email, l.phone, l.company, l.source, l.notes].some((v) => String(v || '').toLowerCase().includes(q)))
    );
  });

  const filteredTasks = tasks.filter((t) => {
    const q = search.trim().toLowerCase();
    return (
      (priorityFilter === 'ALL' || t.priority === priorityFilter) &&
      (ownerFilter === 'ALL' || t.owner === ownerFilter) &&
      (!q || [t.title, t.leadName, t.owner].some((v) => String(v || '').toLowerCase().includes(q)))
    );
  });

  const today = new Date().toISOString().slice(0, 10);
  const followUps = allLeads
    .filter((l) => l.nextFollowUp && l.stage !== 'Won' && l.stage !== 'Lost')
    .sort((a, b) => String(a.nextFollowUp).localeCompare(String(b.nextFollowUp)));
  const overdueTasks = tasks.filter((t) => t.status === 'Open' && t.dueDate && t.dueDate < today);
  const pipelineValue = allLeads.filter((l) => l.stage !== 'Lost').reduce((s, l) => s + l.value, 0);
  const wonValue = allLeads.filter((l) => l.stage === 'Won').reduce((s, l) => s + l.value, 0);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); }
    catch (e: any) { toast.error(e?.message || 'Action failed. Nothing was changed.'); }
    finally { setBusy(false); }
  };

  const saveLead = () => {
    if (!leadForm.name?.trim()) { toast.error('Lead name is required.'); return; }
    void run(async () => {
      await crmService.saveLead(leadForm as Partial<CrmLead> & { name: string });
      setLeadForm({ stage: 'New', source: 'Manual', value: 0 });
    }, 'Lead saved and verified in Firebase.');
  };

  const saveTask = () => {
    if (!taskForm.title?.trim()) { toast.error('Task title is required.'); return; }
    void run(async () => {
      await crmService.saveTask(taskForm as Partial<CrmTask> & { title: string });
      setTaskForm({ priority: 'Medium', status: 'Open' });
    }, 'Task saved and verified in Firebase.');
  };

  const deleteLead = (lead: CrmLead) => {
    if (!window.confirm(`Delete lead "${lead.name}"? You can Undo right after.`)) return;
    void run(async () => {
      await crmService.deleteLead(lead);
      toast.success(`Deleted "${lead.name}".`, {
        action: { label: 'Undo', onClick: () => void run(() => crmService.restoreLead(lead), `Restored "${lead.name}".`) },
      });
    }, 'Lead deleted.');
  };

  const deleteTask = (task: CrmTask) => {
    if (!window.confirm(`Delete task "${task.title}"? You can Undo right after.`)) return;
    void run(async () => {
      await crmService.deleteTask(task);
      toast.success(`Deleted "${task.title}".`, {
        action: { label: 'Undo', onClick: () => void run(() => crmService.restoreTask(task), `Restored "${task.title}".`) },
      });
    }, 'Task deleted.');
  };

  const card = (label: string, value: React.ReactNode, sub?: string) => (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-[11px] font-bold uppercase text-slate-400">{label}</p>
      <p className="text-2xl font-extrabold mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
    </div>
  );

  return (
    <div className="space-y-5 text-slate-900 dark:text-slate-100 max-w-7xl mx-auto pb-12">
      <header>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">CRM / ERP</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Leads pipeline, tasks, follow-ups, students, enrollments, payments, reports and audit — real-time from Firebase.
          {!canWrite && ' Your role can view; only admins can change records.'}
        </p>
      </header>

      {error && <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-600 text-sm">{error}</div>}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {card('Leads', allLeads.length, `Pipeline ₹${pipelineValue.toLocaleString('en-IN')}`)}
        {card('Won', allLeads.filter((l) => l.stage === 'Won').length, `₹${wonValue.toLocaleString('en-IN')}`)}
        {card('Students / Enrollments', `${counts.students} / ${counts.enrollments}`, `${counts.applications} internship applications`)}
        {card('Verified Revenue', `₹${counts.revenue.toLocaleString('en-IN')}`, `${counts.payments} verified payments`)}
        {card('Open Tasks', tasks.filter((t) => t.status === 'Open').length, `${overdueTasks.length} overdue`)}
        {card('Follow-ups Due', followUps.filter((l) => String(l.nextFollowUp) <= today).length, `${followUps.length} scheduled`)}
      </div>

      <div className="flex flex-wrap gap-2">
        {(['pipeline', 'applicants', 'tasks', 'followups', 'reports', 'audit'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={tab === t ? btnCls : ghostCls}>
            {t === 'pipeline' ? 'Leads Pipeline' : t === 'applicants' ? `Applicants (${applicants.length})` : t === 'tasks' ? 'Tasks' : t === 'followups' ? 'Follow-ups' : t === 'reports' ? 'Reports' : 'Audit'}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <input className={inputCls} placeholder="Search name, email, company, task…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={inputCls} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Stage filter">
          <option value="ALL">All stages</option>
          {LEAD_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={inputCls} value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} aria-label="Owner filter">
          <option value="ALL">All owners</option>
          {owners.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <select className={inputCls} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priority filter">
          <option value="ALL">All priorities</option>
          {['Low', 'Medium', 'High'].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>

      {tab === 'pipeline' && (
        <>
          {canWrite && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="font-extrabold">{leadForm.id ? 'Edit lead' : 'Add lead'}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <input className={inputCls} placeholder="Name *" value={leadForm.name || ''} onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })} />
                <input className={inputCls} placeholder="Email" value={leadForm.email || ''} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} />
                <input className={inputCls} placeholder="Phone" value={leadForm.phone || ''} onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })} />
                <input className={inputCls} placeholder="Company / College" value={leadForm.company || ''} onChange={(e) => setLeadForm({ ...leadForm, company: e.target.value })} />
                <input className={inputCls} placeholder="Source" value={leadForm.source || ''} onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value })} />
                <input className={inputCls} type="number" min="0" placeholder="Value ₹" value={leadForm.value ?? 0} onChange={(e) => setLeadForm({ ...leadForm, value: Number(e.target.value) || 0 })} />
                <select className={inputCls} value={leadForm.stage || 'New'} onChange={(e) => setLeadForm({ ...leadForm, stage: e.target.value as LeadStage })} aria-label="Lead stage">
                  {LEAD_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input className={inputCls} type="date" value={leadForm.nextFollowUp || ''} onChange={(e) => setLeadForm({ ...leadForm, nextFollowUp: e.target.value })} aria-label="Next follow-up" />
              </div>
              <textarea className={inputCls} placeholder="Notes" value={leadForm.notes || ''} onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })} />
              <div className="flex gap-2">
                <button className={btnCls} disabled={busy} onClick={saveLead}>Save Lead</button>
                {leadForm.id && <button className={ghostCls} onClick={() => setLeadForm({ stage: 'New', source: 'Manual', value: 0 })}>Cancel edit</button>}
                <button className={ghostCls} onClick={() => exportCsv('kaizenq-leads.csv', filteredLeads as unknown as Record<string, unknown>[])}>Export Leads CSV</button>
              </div>
            </section>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredLeads.map((lead) => (
              <article key={lead.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold">{lead.name}</h3>
                    <p className="text-xs text-slate-500">{lead.email || lead.phone || lead.company}</p>
                  </div>
                  <span className="text-[11px] font-black px-2 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">{lead.stage}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {lead.source} · ₹{lead.value.toLocaleString('en-IN')}{lead.owner ? ` · ${lead.owner}` : ''}
                  {lead.nextFollowUp ? ` · Follow-up ${lead.nextFollowUp}` : ''}
                </p>
                {lead.notes && <p className="text-sm">{lead.notes}</p>}
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {lead.id.startsWith('inquiry:') ? (
                      <button className={btnCls} disabled={busy} onClick={() => void run(async () => { await crmService.saveLead({ ...lead, id: undefined }); }, 'Inquiry converted to lead.')}>Convert to Lead</button>
                    ) : (
                      <>
                        <select className="px-2 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                          value={lead.stage} aria-label={`Move ${lead.name} stage`}
                          onChange={(e) => void run(() => crmService.moveLeadStage(lead, e.target.value as LeadStage), `${lead.name} moved to ${e.target.value}.`)}>
                          {LEAD_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button className={ghostCls} onClick={() => setLeadForm(lead)}>Edit</button>
                        <button className={ghostCls} onClick={() => { setTaskForm({ title: `Follow up ${lead.name}`, leadId: lead.id, leadName: lead.name, priority: 'Medium', status: 'Open', dueDate: lead.nextFollowUp || today }); setTab('tasks'); }}>Add Task</button>
                        <button className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer" onClick={() => deleteLead(lead)}>Delete</button>
                      </>
                    )}
                  </div>
                )}
              </article>
            ))}
            {filteredLeads.length === 0 && <p className="text-sm text-slate-500">No leads match. Add a lead or clear the search/filters.</p>}
          </div>
        </>
      )}

      {tab === 'applicants' && (
        <div className="space-y-2">
          <p className="text-sm text-slate-500">Internship applicants — live from Firebase. Student Apply chesthe ikkada automatic ga kanipistundi.</p>
          {applicants
            .filter((a) => !search.trim() || [a.name, a.email, a.role, a.status].some((v) => v.toLowerCase().includes(search.trim().toLowerCase())))
            .map((a) => (
              <div key={a.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-52">
                  <p className="font-bold">{a.name}</p>
                  <p className="text-xs text-slate-500">{a.role}{a.email ? ` · ${a.email}` : ''}{a.appliedAt ? ` · ${new Date(a.appliedAt).toLocaleDateString('en-IN')}` : ''}</p>
                </div>
                <span className="text-[11px] font-black px-2 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">{a.status}</span>
              </div>
            ))}
          {applicants.length === 0 && <p className="text-sm text-slate-500">No applicants yet. Student Apply chesthe ikkada kanipistundi.</p>}
        </div>
      )}

      {tab === 'tasks' && (
        <>
          {canWrite && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="font-extrabold">{taskForm.id ? 'Edit task' : 'Add task / follow-up'}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <input className={inputCls} placeholder="Task title *" value={taskForm.title || ''} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
                <input className={inputCls} placeholder="Lead name" value={taskForm.leadName || ''} onChange={(e) => setTaskForm({ ...taskForm, leadName: e.target.value })} />
                <input className={inputCls} type="date" value={taskForm.dueDate || ''} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} aria-label="Due date" />
                <select className={inputCls} value={taskForm.priority || 'Medium'} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as CrmTask['priority'] })} aria-label="Task priority">
                  {['Low', 'Medium', 'High'].map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div className="flex gap-2">
                <button className={btnCls} disabled={busy} onClick={saveTask}>Save Task</button>
                <button className={ghostCls} onClick={() => exportCsv('kaizenq-tasks.csv', filteredTasks as unknown as Record<string, unknown>[])}>Export Tasks CSV</button>
              </div>
            </section>
          )}
          <div className="space-y-2">
            {filteredTasks.map((task) => (
              <div key={task.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-52">
                  <p className={`font-bold ${task.status === 'Done' ? 'line-through text-slate-400' : ''}`}>{task.title}</p>
                  <p className="text-xs text-slate-500">
                    {task.priority} · {task.owner || 'Unassigned'}{task.dueDate ? ` · Due ${task.dueDate}` : ''}
                    {task.status === 'Open' && task.dueDate && task.dueDate < today ? ' · OVERDUE' : ''}
                  </p>
                </div>
                {canWrite && (
                  <>
                    <button className={ghostCls} onClick={() => void run(() => crmService.completeTask(task, task.status !== 'Done'), task.status === 'Done' ? 'Task reopened.' : 'Task completed.')}>
                      {task.status === 'Done' ? 'Reopen' : 'Mark Done'}
                    </button>
                    <button className={ghostCls} onClick={() => setTaskForm(task)}>Edit</button>
                    <button className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer" onClick={() => deleteTask(task)}>Delete</button>
                  </>
                )}
              </div>
            ))}
            {filteredTasks.length === 0 && <p className="text-sm text-slate-500">No tasks match.</p>}
          </div>
        </>
      )}

      {tab === 'followups' && (
        <div className="space-y-2">
          {followUps.map((lead) => (
            <div key={lead.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-3 items-center">
              <div className="flex-1 min-w-52">
                <p className="font-bold">{lead.name}</p>
                <p className="text-xs text-slate-500">{lead.stage} · {lead.email || lead.phone} · Follow-up {lead.nextFollowUp}{String(lead.nextFollowUp) < today ? ' · OVERDUE' : String(lead.nextFollowUp) === today ? ' · TODAY' : ''}</p>
              </div>
              {canWrite && !lead.id.startsWith('inquiry:') && (
                <button className={btnCls} onClick={() => { setTaskForm({ title: `Follow up ${lead.name}`, leadId: lead.id, leadName: lead.name, priority: 'High', status: 'Open', dueDate: today }); setTab('tasks'); }}>Create Task</button>
              )}
            </div>
          ))}
          {followUps.length === 0 && <p className="text-sm text-slate-500">No follow-ups scheduled. Set a follow-up date on a lead.</p>}
        </div>
      )}

      {tab === 'reports' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="font-extrabold">Reports (live)</h2>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {LEAD_STAGES.map((s) => card(s, allLeads.filter((l) => l.stage === s).length,
              `₹${allLeads.filter((l) => l.stage === s).reduce((sum, l) => sum + l.value, 0).toLocaleString('en-IN')}`))}
          </div>
          <p className="text-sm text-slate-500">
            Conversion: {allLeads.length ? Math.round((allLeads.filter((l) => l.stage === 'Won').length / allLeads.length) * 100) : 0}% won ·
            Students {counts.students} · Enrollments {counts.enrollments} · Applications {counts.applications} ·
            Verified revenue ₹{counts.revenue.toLocaleString('en-IN')} from {counts.payments} payments ·
            Open tasks {tasks.filter((t) => t.status === 'Open').length} ({overdueTasks.length} overdue)
          </p>
          <div className="flex flex-wrap gap-2">
            <button className={ghostCls} onClick={() => exportCsv('kaizenq-leads.csv', allLeads as unknown as Record<string, unknown>[])}>Export Leads</button>
            <button className={ghostCls} onClick={() => exportCsv('kaizenq-tasks.csv', tasks as unknown as Record<string, unknown>[])}>Export Tasks</button>
            <button className={ghostCls} onClick={() => exportCsv('kaizenq-crm-report.csv', [{
              leads: allLeads.length, won: allLeads.filter((l) => l.stage === 'Won').length,
              pipelineValue, wonValue, students: counts.students, enrollments: counts.enrollments,
              applications: counts.applications, verifiedRevenue: counts.revenue, verifiedPayments: counts.payments,
              openTasks: tasks.filter((t) => t.status === 'Open').length, overdueTasks: overdueTasks.length,
            }])}>Export Report</button>
          </div>
        </section>
      )}

      {tab === 'audit' && (
        <div className="space-y-2">
          {audit.slice(0, 200).map((entry) => (
            <div key={entry.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="font-bold text-sm">{entry.action} · {entry.summary}</p>
              <p className="text-xs text-slate-500">{entry.actor} · {entry.createdAt ? new Date(entry.createdAt).toLocaleString('en-IN') : ''} · {entry.entity} {entry.entityId}</p>
            </div>
          ))}
          {audit.length === 0 && <p className="text-sm text-slate-500">No CRM actions recorded yet. Lead/task changes will appear here.</p>}
          {audit.length > 0 && (
            <button className={ghostCls} onClick={() => exportCsv('kaizenq-crm-audit.csv', audit as unknown as Record<string, unknown>[])}>Export Audit CSV</button>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminCrmErp;
