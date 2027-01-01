/** Shared rules for issuing and listing certificates. */

const GENERIC_NAMES = new Set([
  'student', 'student user', 'student learner', 'scholar student', 'learner', 'user', 'undefined', 'null',
]);

/** The first real name that can be printed (the template fonts are Latin only). */
export function pickStudentName(...candidates) {
  for (const raw of candidates) {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!name || GENERIC_NAMES.has(name.toLowerCase())) continue;
    const letters = name.match(/\p{L}/gu) || [];
    if (!letters.length) continue;
    // NFKD turns é into e + accent; Telugu, Hindi, ... keep non-Latin letters.
    if (letters.every((ch) => /^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(ch.normalize('NFKD')))) return name.slice(0, 80);
  }
  return '';
}

/** DD-MM-YYYY in India: the server clock is UTC. */
export const indiaDate = (date) => date
  .toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' })
  .replace(/\//g, '-');

/** Every certificate of one student, newest first. */
export async function certificatesOf(db, { uid, emails = [] }) {
  const col = db.collection('certificates');
  const queries = [];
  if (uid) queries.push(col.where('user_id', '==', uid).get(), col.where('studentId', '==', uid).get());
  for (const email of new Set(emails.filter(Boolean))) queries.push(col.where('studentEmail', '==', email).get());
  const byId = new Map();
  for (const snap of await Promise.all(queries)) {
    for (const d of snap.docs) {
      const row = d.data();
      // An address can move to another account: the uid decides when present.
      if (uid && row.user_id && row.user_id !== uid) continue;
      if (row.certificateId) byId.set(d.id, { docId: d.id, ...row });
    }
  }
  return [...byId.values()].sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')));
}
