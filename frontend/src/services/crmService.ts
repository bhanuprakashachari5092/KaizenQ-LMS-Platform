import { collection, doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, firebaseAuth } from '@/lib/firebase';
import { adminWriteError, assertFirestoreReady, backupAdminRecord } from './adminDataSync';

// Advanced CRM/ERP data layer (MNC-style, real-time Firestore only).
// Leads pipeline, tasks/follow-ups and an audit trail. Every write is
// verified by read-back and recorded in crm_audit; deletes are soft
// tombstones with backup + Undo. No mock/demo rows are ever created.

export type LeadStage = 'New' | 'Contacted' | 'Qualified' | 'Demo' | 'Negotiation' | 'Won' | 'Lost';
export const LEAD_STAGES: LeadStage[] = ['New', 'Contacted', 'Qualified', 'Demo', 'Negotiation', 'Won', 'Lost'];

export interface CrmLead {
  id: string;
  name: string;
  email: string;
  phone?: string;
  company?: string;
  source: string;
  stage: LeadStage;
  value: number;
  owner: string;
  notes?: string;
  nextFollowUp?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrmTask {
  id: string;
  title: string;
  leadId?: string;
  leadName?: string;
  owner: string;
  priority: 'Low' | 'Medium' | 'High';
  dueDate: string;
  status: 'Open' | 'Done';
  createdAt: string;
  updatedAt: string;
}

export interface CrmAuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  actor: string;
  createdAt: string;
}

const actor = () => firebaseAuth?.currentUser?.email || firebaseAuth?.currentUser?.uid || 'admin';
const now = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

async function writeVerified(collectionName: string, id: string, data: Record<string, unknown>, action: string) {
  assertFirestoreReady(db, action);
  try {
    await setDoc(doc(db!, collectionName, id), data, { merge: true });
    const saved = await getDoc(doc(db!, collectionName, id));
    if (!saved.exists()) throw new Error('Saved record could not be read back from Firebase.');
    return saved.data() as Record<string, unknown>;
  } catch (err) {
    throw adminWriteError(action, err);
  }
}

async function audit(action: string, entity: string, entityId: string, summary: string) {
  if (!db) return;
  const id = newId('audit');
  try {
    await setDoc(doc(db, 'crm_audit', id), {
      action, entity, entityId, summary, actor: actor(), createdAt: now(),
    });
  } catch {
    // Audit failure must not undo a verified business write; the write
    // itself already succeeded and was read back.
  }
}

function subscribe<T>(collectionName: string, map: (id: string, row: any) => T, keep: (row: any) => boolean) {
  return (callback: (list: T[]) => void, onError?: (e: Error) => void) => {
    if (!db) { callback([]); return () => {}; }
    return onSnapshot(
      collection(db, collectionName),
      (snap) => callback(snap.docs.filter((d) => keep(d.data())).map((d) => map(d.id, d.data()))),
      (err) => onError?.(err instanceof Error ? err : new Error(String(err)))
    );
  };
}

const alive = (row: any) => row?.is_deleted !== true && String(row?.status || '').toLowerCase() !== 'deleted';

export const crmService = {
  subscribeLeads: subscribe<CrmLead>('crm_leads', (id, r) => ({
    id, name: r.name || '', email: r.email || '', phone: r.phone || '', company: r.company || '',
    source: r.source || 'Manual', stage: (LEAD_STAGES.includes(r.stage) ? r.stage : 'New') as LeadStage,
    value: Number(r.value) || 0, owner: r.owner || '', notes: r.notes || '',
    nextFollowUp: r.nextFollowUp || '', createdAt: r.createdAt || '', updatedAt: r.updatedAt || '',
  }), alive),

  subscribeTasks: subscribe<CrmTask>('crm_tasks', (id, r) => ({
    id, title: r.title || '', leadId: r.leadId || '', leadName: r.leadName || '',
    owner: r.owner || '', priority: ['Low', 'Medium', 'High'].includes(r.priority) ? r.priority : 'Medium',
    dueDate: r.dueDate || '', status: r.status === 'Done' ? 'Done' : 'Open',
    createdAt: r.createdAt || '', updatedAt: r.updatedAt || '',
  }), alive),

  subscribeAudit: subscribe<CrmAuditEntry>('crm_audit', (id, r) => ({
    id, action: r.action || '', entity: r.entity || '', entityId: r.entityId || '',
    summary: r.summary || '', actor: r.actor || '', createdAt: r.createdAt || '',
  }), () => true),

  /** Website inquiries already in Firestore, shown as New pipeline leads. */
  subscribeInquiries: subscribe<CrmLead>('inquiries', (id, r) => ({
    id: `inquiry:${id}`,
    name: r.name || r.fullName || r.full_name || 'Website inquiry',
    email: r.email || '', phone: r.phone || '', company: r.company || r.organization || '',
    source: 'Website inquiry', stage: 'New' as LeadStage, value: 0, owner: '',
    notes: r.message || r.subject || '', nextFollowUp: '',
    createdAt: r.createdAt || r.created_at || '', updatedAt: r.updatedAt || r.created_at || '',
  }), alive),

  async saveLead(input: Partial<CrmLead> & { name: string }): Promise<CrmLead> {
    const id = input.id && !input.id.startsWith('inquiry:') ? input.id : newId('lead');
    const lead: CrmLead = {
      id, name: input.name.trim(), email: (input.email || '').trim(), phone: input.phone || '',
      company: input.company || '', source: input.source || 'Manual',
      stage: input.stage || 'New', value: Number(input.value) || 0,
      owner: input.owner || actor(), notes: input.notes || '',
      nextFollowUp: input.nextFollowUp || '',
      createdAt: input.createdAt || now(), updatedAt: now(),
    };
    if (input.id && !input.id.startsWith('inquiry:')) backupAdminRecord('crm_lead', id, input);
    await writeVerified('crm_leads', id, { ...lead, is_deleted: false }, 'Saving the lead');
    await audit(input.id ? 'lead.update' : 'lead.create', 'lead', id, `${lead.name} → ${lead.stage}`);
    return lead;
  },

  async moveLeadStage(lead: CrmLead, stage: LeadStage): Promise<void> {
    backupAdminRecord('crm_lead', lead.id, lead);
    await writeVerified('crm_leads', lead.id, { stage, updatedAt: now() }, 'Moving the lead');
    await audit('lead.stage', 'lead', lead.id, `${lead.name}: ${lead.stage} → ${stage}`);
  },

  async deleteLead(lead: CrmLead): Promise<void> {
    backupAdminRecord('crm_lead', lead.id, lead);
    await writeVerified('crm_leads', lead.id,
      { status: 'Deleted', is_deleted: true, deleted_at: now(), updatedAt: now() }, 'Deleting the lead');
    await audit('lead.delete', 'lead', lead.id, lead.name);
  },

  async restoreLead(lead: CrmLead): Promise<void> {
    await writeVerified('crm_leads', lead.id,
      { ...lead, status: 'Active', is_deleted: false, updatedAt: now() }, 'Restoring the lead');
    await audit('lead.restore', 'lead', lead.id, lead.name);
  },

  async saveTask(input: Partial<CrmTask> & { title: string }): Promise<CrmTask> {
    const id = input.id || newId('task');
    const task: CrmTask = {
      id, title: input.title.trim(), leadId: input.leadId || '', leadName: input.leadName || '',
      owner: input.owner || actor(), priority: input.priority || 'Medium',
      dueDate: input.dueDate || '', status: input.status || 'Open',
      createdAt: input.createdAt || now(), updatedAt: now(),
    };
    if (input.id) backupAdminRecord('crm_task', id, input);
    await writeVerified('crm_tasks', id, { ...task, is_deleted: false }, 'Saving the task');
    await audit(input.id ? 'task.update' : 'task.create', 'task', id, task.title);
    return task;
  },

  async completeTask(task: CrmTask, done = true): Promise<void> {
    backupAdminRecord('crm_task', task.id, task);
    await writeVerified('crm_tasks', task.id,
      { status: done ? 'Done' : 'Open', updatedAt: now() }, 'Updating the task');
    await audit(done ? 'task.done' : 'task.reopen', 'task', task.id, task.title);
  },

  async deleteTask(task: CrmTask): Promise<void> {
    backupAdminRecord('crm_task', task.id, task);
    await writeVerified('crm_tasks', task.id,
      { status: 'Deleted', is_deleted: true, deleted_at: now(), updatedAt: now() }, 'Deleting the task');
    await audit('task.delete', 'task', task.id, task.title);
  },

  async restoreTask(task: CrmTask): Promise<void> {
    await writeVerified('crm_tasks', task.id,
      { ...task, status: task.status === 'Done' ? 'Done' : 'Open', is_deleted: false, updatedAt: now() },
      'Restoring the task');
    await audit('task.restore', 'task', task.id, task.title);
  },
};

export function exportCsv(filename: string, rows: Record<string, unknown>[]) {
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
