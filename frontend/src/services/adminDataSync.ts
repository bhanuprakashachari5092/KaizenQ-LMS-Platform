// Shared safety helpers for Admin CRM/ERP writes.
//
// Rules every admin action follows:
// 1. Back up the present record before an edit/delete (browser-local,
//    capped, never uploaded) so Undo can restore the exact previous data.
// 2. Write to Firestore FIRST and read the document back. Only a verified
//    read-back may show a success toast or update local caches — a failed
//    or permission-denied write must surface as an error, never as
//    "saved" data that disappears on reload or on another device.
// 3. Deletes are soft deletes (tombstones) so a catalogue/default entry
//    cannot resurrect on other devices and Undo can restore it.

export interface AdminBackup {
  id: string;
  kind: string;
  recordId: string;
  data: unknown;
  savedAt: string;
}

const BACKUP_KEY = 'kaizenq_admin_backups_v1';
const MAX_BACKUPS = 50;

export function backupAdminRecord(kind: string, recordId: string, data: unknown): AdminBackup | null {
  if (!recordId || data == null) return null;
  const backup: AdminBackup = {
    id: `${kind}:${recordId}:${Date.now()}`,
    kind,
    recordId,
    data,
    savedAt: new Date().toISOString(),
  };
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    const list: AdminBackup[] = raw ? JSON.parse(raw) : [];
    const next = [backup, ...(Array.isArray(list) ? list : [])].slice(0, MAX_BACKUPS);
    localStorage.setItem(BACKUP_KEY, JSON.stringify(next));
  } catch {
    // Backup storage full/unavailable must not block the verified write;
    // the soft-delete tombstone in Firestore is the primary safety net.
  }
  return backup;
}

export function readAdminBackups(): AdminBackup[] {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Throw a plain, admin-readable error when Firestore is not configured. */
export function assertFirestoreReady(db: unknown, action: string): void {
  if (!db) {
    throw new Error(
      `Firebase is not configured, so ${action} cannot be saved. Check the Firebase settings and try again.`
    );
  }
}

/** Turn a Firestore failure into a message an admin can act on. */
export function adminWriteError(action: string, err: unknown): Error {
  const code = String((err as any)?.code || '');
  const message = String((err as any)?.message || err || '');
  if (code.includes('permission-denied') || /permission/i.test(message)) {
    return new Error(
      `${action} was blocked by Firebase rules. Sign in with an admin account, publish the latest Firestore rules, then try again. Nothing was changed.`
    );
  }
  if (code.includes('unavailable') || /network|offline/i.test(message)) {
    return new Error(`${action} could not reach Firebase. Check the internet connection and try again. Nothing was changed.`);
  }
  return new Error(`${action} failed${message ? `: ${message}` : ''}. Nothing was changed.`);
}
