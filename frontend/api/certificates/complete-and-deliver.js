/**
 * POST /api/certificates/complete-and-deliver
 * Frontend contract (Dashboard.tsx): Authorization: Bearer <Firebase ID token>,
 * body { studentId, studentName, studentEmail, courseId, courseTitle,
 *        completionPercentage, instructorName, courseDuration, modulesCount,
 *        verificationId, forceRegenerate }
 * Response: { success, certificateId, googleDriveLink, pdfUrl, emailSent }
 *
 * Server verifies the token, confirms the enrollment is 100% complete in
 * Firestore (client-sent percentage alone is never trusted when an enrollment
 * record exists), then issues the certificate idempotently: one certificate
 * per student+course, unique ID KQ-YYYY-XXXX from a Firestore counter.
 */
import { formatCertificateId, generateCertificatePdf, getAdmin, verifyBearerToken, sendCertificateEmail } from '../_lib/certificate.js';
import { generateSlidesCertificate } from '../_lib/googleSlidesCertificate.js';

export default async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });
  try {
    const decoded = await verifyBearerToken(req);
    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body || '{}'); }
      catch { return res.status(400).json({ success: false, error: 'Invalid JSON body' }); }
    }
    const courseId = String(body.courseId || '');
    if (!courseId) return res.status(400).json({ success: false, error: 'courseId is required' });

    const db = getAdmin().firestore();
    const uid = decoded.uid;
    // Never trust client-sent identity: email/name come from the verified
    // token and the student's Firestore profile, not the request body.
    const studentEmail = decoded.email || '';
    let studentName = decoded.name || '';
    try {
      const profile = await db.collection('profiles').doc(uid).get();
      if (profile.exists) studentName = profile.data().name || profile.data().displayName || studentName;
    } catch { /* profile is best-effort */ }
    studentName = studentName || body.studentName || 'Student';

    // --- Confirm enrollment + completion from Firestore (source of truth) ---
    let enrollment = null;
    const direct = await db.collection('enrollments').doc(`${uid}_${courseId}`).get();
    if (direct.exists) enrollment = direct.data();
    if (!enrollment) {
      const snap = await db.collection('enrollments').where('user_id', '==', uid).get();
      const hit = snap.docs.map((d) => d.data()).find((r) => String(r.course_id) === courseId || String(r.course_slug) === courseId);
      enrollment = hit || null;
    }
    if (!enrollment) {
      return res.status(403).json({ success: false, error: 'No enrollment found for this course' });
    }
    const progress = Number(
      enrollment.progress ?? enrollment.progressPercentage ?? enrollment.progress_percent ?? 0
    );
    const completedFlag = enrollment.completed === true || String(enrollment.status || '').toLowerCase() === 'completed';
    // The lesson player writes learning_progress directly (awaited) while the
    // enrollments mirror is async; accept either server record at 100% so a
    // student who just finished the last lesson is not blocked by sync lag.
    let learningProgress = 0;
    if (!completedFlag && progress < 100) {
      try {
        const lp = await db.collection('learning_progress').doc(`${uid}_${courseId}`).get();
        if (lp.exists) learningProgress = Number(lp.data().progress_percentage ?? lp.data().progressPercentage ?? lp.data().progress ?? 0);
      } catch { /* best-effort */ }
    }
    if (!completedFlag && progress < 100 && learningProgress < 100) {
      return res.status(403).json({
        success: false,
        error: `Course is not 100% complete yet (server progress: ${progress}%)`,
      });
    }

    let courseTitle = enrollment.course_title || enrollment.courseTitle || '';
    if (!courseTitle) {
      try {
        const courseDoc = await db.collection('courses').doc(courseId).get();
        if (courseDoc.exists) courseTitle = courseDoc.data().title || courseDoc.data().name || '';
      } catch { /* fall through */ }
    }
    courseTitle = courseTitle || body.courseTitle || 'Course';
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');

    // --- Idempotent issuance: deterministic doc id per student+course ---
    const certDocRef = db.collection('certificates').doc(`${uid}_${courseId.replace(/\//g, '_')}`);
    let certificateId;
    let alreadyIssued = false;
    let issuedName = studentName;
    let issuedTitle = courseTitle;
    let issuedDate = dateStr;
    let prevDriveFileId = null;
    let prevDriveLink = null;
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(certDocRef);
      if (existing.exists && existing.data().certificateId) {
        const prev = existing.data();
        certificateId = prev.certificateId;
        issuedName = prev.studentName || issuedName;
        issuedTitle = prev.courseTitle || prev.courseName || issuedTitle;
        issuedDate = prev.completionDate || issuedDate;
        prevDriveFileId = prev.googleDriveFileId || null;
        prevDriveLink = prev.googleDriveLink || null;
        alreadyIssued = true;
        return;
      }
      const counterRef = db.collection('counters').doc(`certificates_${now.getFullYear()}`);
      const counter = await tx.get(counterRef);
      const seq = (counter.exists ? Number(counter.data().seq || 0) : 0) + 1;
      certificateId = formatCertificateId(now.getFullYear(), seq);
      tx.set(counterRef, { seq, updatedAt: now.toISOString() }, { merge: true });
      tx.set(certDocRef, {
        certificateId,
        verificationId: certificateId,
        studentId: uid,
        user_id: uid,
        studentName,
        studentEmail,
        courseId,
        courseTitle,
        courseName: courseTitle,
        instructorName: body.instructorName || 'Shaivika Groups Board',
        courseDuration: body.courseDuration || '',
        modulesCount: body.modulesCount || null,
        completionDate: dateStr,
        issueDate: now.toISOString(),
        status: 'issued',
      });
    });

    // Certificate PDF from Manoj's Google Slides template, saved to Drive.
    // Reuse the saved Drive PDF on repeat claims (no duplicates); backfill
    // older certificates that have no Drive file yet. Any Slides/Drive
    // failure falls back to the built-in master PDF so a student who
    // finished a course is never blocked.
    let pdfBytes = null;
    let driveFileId = prevDriveFileId;
    let driveLink = prevDriveLink;
    let certificateSource = driveFileId ? 'google-slides' : 'fallback-pdf';
    let templateError = null;
    if (!driveFileId || body.forceRegenerate) {
      try {
        const slides = await generateSlidesCertificate({
          studentName: issuedName, courseTitle: issuedTitle, date: issuedDate, certificateId,
        });
        pdfBytes = slides.pdfBytes;
        certificateSource = 'google-slides';
        if (slides.driveFileId) {
          driveFileId = slides.driveFileId;
          driveLink = slides.driveLink;
          await certDocRef.set({
            googleDriveFileId: driveFileId,
            googleDriveLink: driveLink,
            certificateTemplate: 'google-slides',
            certificatePdfUpdatedAt: new Date().toISOString(),
          }, { merge: true });
        } else if (slides.driveError) {
          templateError = `Slides PDF generated but Drive save failed: ${slides.driveError}`;
        }
      } catch (e) {
        templateError = e.message || String(e);
        console.error(`[certificates] Google Slides generation failed for ${certificateId}, using fallback PDF:`, templateError);
      }
    }
    if (!pdfBytes && (!alreadyIssued || body.forceRegenerate)) {
      pdfBytes = await generateCertificatePdf({ studentName: issuedName, courseTitle: issuedTitle, date: issuedDate, certificateId });
      if (certificateSource !== 'google-slides') certificateSource = 'fallback-pdf';
    }

    // Email only on first issuance (or explicit forceRegenerate), and only
    // when RESEND_API_KEY is configured; never block issuance on email.
    let email = { sent: false, reason: 'already issued' };
    if ((!alreadyIssued || body.forceRegenerate) && studentEmail) {
      try {
        email = await sendCertificateEmail({ to: studentEmail, studentName: issuedName, courseTitle: issuedTitle, certificateId, pdfBytes });
      } catch (e) {
        email = { sent: false, reason: String(e && e.message || e) };
      }
    }

    const downloadUrl = `/api/certificates/download?certificateId=${encodeURIComponent(certificateId)}`;
    return res.status(200).json({
      success: true,
      certificateId,
      verificationId: certificateId,
      googleDriveLink: driveLink || downloadUrl,
      googleDriveFileId: driveFileId,
      certificateSource,
      templateError,
      pdfUrl: downloadUrl,
      emailSent: email.sent,
      alreadyIssued,
      completionDate: issuedDate,
      studentName: issuedName,
      courseTitle: issuedTitle,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, error: err.message || 'Certificate generation failed' });
  }
};
