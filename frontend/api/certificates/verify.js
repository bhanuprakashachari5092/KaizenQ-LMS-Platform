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
    let cert = null;
    for (const field of ['certificateId', 'verificationId']) {
      for (const value of candidates) {
        const snap = await db.collection('certificates').where(field, '==', value).limit(1).get();
        if (!snap.empty) { cert = snap.docs[0].data(); break; }
      }
      if (cert) break;
    }
    if (!cert) {
      // Legacy docs whose document id IS the certificate id.
      const direct = await db.collection('certificates').doc(raw).get();
      if (direct.exists) cert = direct.data();
    }
    if (!cert) return res.status(404).json({ success: false, error: 'Certificate not found' });

    const certificateId = cert.certificateId || cert.verificationId || raw.toUpperCase();
    const revoked = String(cert.status || '').toLowerCase() === 'revoked';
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
