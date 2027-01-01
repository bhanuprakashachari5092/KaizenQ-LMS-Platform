/**
 * GET /api/certificates/student/:email
 * Frontend contract (Dashboard.tsx): returns { success, data: [...] }.
 * Token owner can only list their own certificates (admins any).
 */
import { getAdmin, verifyBearerToken } from '../../_lib/certificate.js';
import { certificatesOf } from '../../_lib/certificateRecords.js';

export default async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  try {
    const decoded = await verifyBearerToken(req);
    const email = decodeURIComponent(String((req.query && req.query.email) || ''));
    const db = getAdmin().firestore();
    const isSelf = String(decoded.email || '').toLowerCase() === email.toLowerCase();
    if (!isSelf) {
      const profile = await db.collection('profiles').doc(decoded.uid).get();
      if (!(profile.exists && profile.data().role === 'admin')) {
        return res.status(403).json({ success: false, error: 'You can only view your own certificates' });
      }
    }
    const rows = await certificatesOf(db, {
      uid: isSelf ? decoded.uid : null,
      emails: [email, email.toLowerCase(), isSelf ? decoded.email : ''],
    });
    const data = rows.map(({ docId, ...c }) => {
      const link = `/api/certificates/download?certificateId=${encodeURIComponent(c.certificateId)}`;
      return { ...c, pdfUrl: link, googleDriveLink: link };
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Failed to list certificates' });
  }
};
