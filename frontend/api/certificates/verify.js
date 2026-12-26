/**
 * GET /api/certificates/verify?certificateId=KQ-2026-0001
 * Public credential verification (QR target). No auth: returns only the
 * public registry fields (name, course, dates, status) — never email/uid.
 *
 * Registry docs are keyed `${uid}_${courseId}` with the public ID stored in
 * the `certificateId` / `verificationId` FIELDS, so lookup must query those
 * fields (the old client code fetched doc('certificates', 'KQ-2026-0001'),
 * which never exists — every QR scan showed "not found").
 * Admin SDK is used so verification works regardless of Firestore rules.
 */
import { getAdmin } from '../_lib/certificate.js';

export default async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  try {
    const raw = String((req.query && (req.query.certificateId || req.query.id)) || '').trim();
    if (!raw) return res.status(400).json({ success: false, error: 'certificateId is required' });
    // IDs are issued uppercase (KQ-YYYY-XXXX); accept typed lowercase too.
    const candidates = [...new Set([raw, raw.toUpperCase()])];

    const db = getAdmin().firestore();
    // All lookups in parallel (was up to 5 sequential round-trips — QR
    // verification took seconds). Priority order preserved when picking.
    const lookups = [];
    for (const field of ['certificateId', 'verificationId']) {
      for (const value of candidates) {
        lookups.push(db.collection('certificates').where(field, '==', value).limit(1).get()
          .then((snap) => (snap.empty ? null : snap.docs[0].data())));
      }
    }
    // Legacy docs whose document id IS the certificate id.
    lookups.push(db.collection('certificates').doc(raw).get()
      .then((direct) => (direct.exists ? direct.data() : null)));
    const results = await Promise.all(lookups);
    const cert = results.find(Boolean) || null;
    if (!cert) {
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30');
      return res.status(404).json({ success: false, error: 'Certificate not found' });
    }

    const certificateId = cert.certificateId || cert.verificationId || raw.toUpperCase();
    const revoked = String(cert.status || '').toLowerCase() === 'revoked';
    // Public registry data changes rarely; short shared cache so repeat
    // QR scans are instant (revocation visible within ~2 minutes).
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({
      success: true,
      certificate: {
        certificateId,
        verificationId: certificateId,
        studentName: cert.studentName || cert.student_name || '',
        courseTitle: cert.courseTitle || cert.courseName || cert.course_title || '',
        courseName: cert.courseName || cert.courseTitle || '',
        completionDate: cert.completionDate || '',
        issueDate: cert.issueDate || cert.issuedAt || '',
        instructorName: cert.instructorName || 'KaizenQ Academic Board',
        status: revoked ? 'REVOKED' : 'VALID',
      },
    });
  } catch (err) {
    console.error('[certificates] verify failed:', err.message);
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Verification failed' });
  }
};
