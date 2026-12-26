/**
 * GET /api/certificates/download?certificateId=KQ-2026-0001
 * Requires Authorization: Bearer <Firebase ID token> of the certificate
 * owner (or an admin profile). Serves the PDF generated from Manoj's
 * Google Slides template (export+overlay, no Drive copy/quota); a saved
 * Drive copy is used when present, otherwise generated on each request.
 * ?preview=1 serves the
 * same PDF inline for the modal preview. If Slides/Drive generation fails
 * this returns 502 { templateError, credentialSource } — it must NEVER
 * silently substitute the old built-in design (Manoj, 26 Dec 2026).
 */
import { getAdmin, verifyBearerToken } from '../_lib/certificate.js';
import { credentialSource, downloadDrivePdf, generateSlidesCertificate } from '../_lib/googleSlidesCertificate.js';

export default async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed' });
  try {
    const decoded = await verifyBearerToken(req);
    const certificateId = String((req.query && req.query.certificateId) || '');
    if (!certificateId) return res.status(400).json({ success: false, error: 'certificateId is required' });

    const db = getAdmin().firestore();
    const snap = await db.collection('certificates').where('certificateId', '==', certificateId).limit(1).get();
    if (snap.empty) return res.status(404).json({ success: false, error: 'Certificate not found' });
    const cert = snap.docs[0].data();

    const isOwner = cert.studentId === decoded.uid || cert.user_id === decoded.uid;
    let isAdmin = false;
    if (!isOwner) {
      const profile = await db.collection('profiles').doc(decoded.uid).get();
      isAdmin = profile.exists && profile.data().role === 'admin';
    }
    if (!isOwner && !isAdmin) return res.status(403).json({ success: false, error: 'Not your certificate' });

    let pdfBytes = null;
    try {
      if (cert.googleDriveFileId) {
        try {
          pdfBytes = await downloadDrivePdf(cert.googleDriveFileId);
        } catch (driveErr) {
          // Saved copy unreadable — regenerate from the template instead
          // of failing the student.
          console.error(`[certificates] Saved Drive PDF unreadable for ${certificateId}, regenerating:`, driveErr.message);
        }
      }
      if (!pdfBytes) {
        const slides = await generateSlidesCertificate({
          studentName: cert.studentName,
          courseTitle: cert.courseTitle || cert.courseName,
          date: cert.completionDate || '',
          certificateId,
        });
        pdfBytes = slides.pdfBytes;
        await snap.docs[0].ref.set({
          ...(slides.driveFileId ? {
            googleDriveFileId: slides.driveFileId,
            googleDriveLink: slides.driveLink,
            certificatePdfUpdatedAt: new Date().toISOString(),
          } : {}),
          certificateTemplate: 'google-slides',
          lastTemplateError: null,
        }, { merge: true }).catch(() => {});
      }
    } catch (e) {
      const templateError = e.message || String(e);
      console.error(`[certificates] Google Slides/Drive download failed for ${certificateId}:`, templateError);
      await snap.docs[0].ref.set({ lastTemplateError: templateError, lastTemplateErrorAt: new Date().toISOString() }, { merge: true }).catch(() => {});
      return res.status(502).json({
        success: false,
        error: 'Certificate PDF could not be generated from the official Google Slides template. Please contact KaizenQ support.',
        templateError,
        credentialSource: credentialSource(),
        certificateSource: 'google-slides-failed',
      });
    }
    if (!pdfBytes) {
      return res.status(502).json({ success: false, error: 'Certificate PDF is not available yet.', credentialSource: credentialSource() });
    }
    const preview = String((req.query && req.query.preview) || '') === '1';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Certificate-Source', 'google-slides');
    res.setHeader('Content-Disposition', `${preview ? 'inline' : 'attachment'}; filename="KaizenQ-Certificate-${certificateId}.pdf"`);
    return res.status(200).send(Buffer.from(pdfBytes));
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Download failed' });
  }
};
