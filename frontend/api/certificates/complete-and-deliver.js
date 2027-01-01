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
import { formatCertificateId, getAdmin, verifyBearerToken, sendCertificateEmail } from '../_lib/certificate.js';
import { certificatesOf, indiaDate, pickStudentName } from '../_lib/certificateRecords.js';
import { credentialSource, generateSlidesCertificate } from '../_lib/googleSlidesCertificate.js';

export const createHandler = ({ getAdmin, verifyBearerToken, sendCertificateEmail, generateSlidesCertificate }) => async (req, res) => {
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
    let profileNames = [];
    try {
      const profile = await db.collection('profiles').doc(uid).get();
      if (profile.exists) {
        const p = profile.data();
        profileNames = [p.name, p.fullName, p.full_name, p.displayName];
      }
    } catch { /* profile is best-effort */ }
    const studentName = pickStudentName(...profileNames, decoded.name, body.studentName);

    // --- Confirm enrollment + completion from Firestore (source of truth) ---
    // Identifiers drifted over time: checkout stores the enrollment doc as
    // `${uid}_${courseDocId}` with course_id=<doc id> and course_slug=<slug>,
    // while the player claims with the URL slug (e.g.
    // aws-cloud-practitioner-to-developer). Legacy rows may use camelCase
    // fields or be keyed by email, and admins/instructors bypass the player
    // enrollment gate, so they can reach 100% with no enrollment doc at all
    // (only a learning_progress record). Match all of those shapes, but
    // never trust the client-sent percentage: completion must come from a
    // server-side enrollment or learning_progress record for this uid/email.
    const COURSE_ALIAS_GROUPS = [
      ['c-programming', 'c-programming-course-id'],
      ['linux-systems-administration-mastery', 'course_linux_101', '1'],
      ['kubernetes-complete-course', 'kubernetes-complete-course-beginner-to-advanced'],
      ['git-github-mastery', 'git-github-mastery-course-id'],
      ['generative-ai', 'generative-ai-agentic-ai', 'generative-ai-from-fundamentals-to-real-world-applications', 'course_my1o0opi', 'course_my1or8sg', 'course_my1orhz5'],
      ['database-management-system', 'dbms', 'dbms-beginner-to-advanced'],
      ['aws', 'aws-cloud-practitioner-to-developer'],
    ];
    const normId = (v) => String(v == null ? '' : v).trim().toLowerCase();
    const courseAliases = new Set();
    const addAliases = (...ids) => ids.map(normId).filter(Boolean).forEach((id) => {
      courseAliases.add(id);
      COURSE_ALIAS_GROUPS.filter((g) => g.includes(id)).forEach((g) => g.forEach((a) => courseAliases.add(a)));
    });
    addAliases(courseId);
    const rowMatchesCourse = (row, docId) => {
      const values = [row && row.course_id, row && row.course_slug, row && row.courseId, row && row.courseSlug];
      if (values.some((v) => v != null && courseAliases.has(normId(v)))) return true;
      // Doc-id shape `${uid}_${courseIdOrSlug}` (uid itself has no underscore
      // separator guarantee, so compare the suffix after `${uid}_`).
      const prefix = `${uid}_`;
      return Boolean(docId && docId.startsWith(prefix) && courseAliases.has(normId(docId.slice(prefix.length))));
    };
    const progressOf = (row) => Number(
      (row && (row.progress ?? row.progressPercentage ?? row.progress_percent ?? row.progress_percentage)) || 0
    );
    const isCancelled = (row) => ['cancelled', 'canceled', 'refunded', 'revoked']
      .includes(String((row && row.status) || '').toLowerCase());

    let enrollment = null;
    for (const alias of courseAliases) {
      const direct = await db.collection('enrollments').doc(`${uid}_${alias}`).get();
      if (direct.exists) { enrollment = direct.data(); break; }
    }
    if (!enrollment) {
      const snap = await db.collection('enrollments').where('user_id', '==', uid).get();
      const hit = snap.docs.find((d) => rowMatchesCourse(d.data(), d.id));
      enrollment = hit ? hit.data() : null;
    }
    if (!enrollment && studentEmail) {
      // Legacy/admin-created rows keyed by email. Only accept a row whose
      // user_id is absent or already this uid, so one student can never
      // claim against another student's enrollment.
      const emails = [...new Set([studentEmail, studentEmail.toLowerCase()])];
      for (const field of ['user_email', 'student_email']) {
        for (const email of emails) {
          if (enrollment) break;
          try {
            const snap = await db.collection('enrollments').where(field, '==', email).get();
            const hit = snap.docs.find((d) => {
              const r = d.data();
              return rowMatchesCourse(r, d.id) && (!r.user_id || r.user_id === uid);
            });
            if (hit) enrollment = hit.data();
          } catch { /* email lookup is best-effort */ }
        }
        if (enrollment) break;
      }
    }
    // The enrollment names the course by both its id and its slug.
    if (enrollment) addAliases(enrollment.course_id, enrollment.course_slug, enrollment.courseId, enrollment.courseSlug);
    if (enrollment && isCancelled(enrollment)) {
      return res.status(403).json({ success: false, error: 'Enrollment for this course was cancelled' });
    }

    // The lesson player writes learning_progress directly (awaited) while the
    // enrollments mirror is async; accept either server record at 100% so a
    // student who just finished the last lesson is not blocked by sync lag,
    // and so a 100% record still proves completion when the enrollment doc
    // is missing entirely (admin/instructor bypass, legacy slug mismatch).
    let learningProgress = 0;
    let learningCompleted = false;
    try {
      // The same course can have several rows (old id, new slug): any one of
      // them at 100% proves completion, a stale one must not hide it.
      const rows = [];
      for (const alias of courseAliases) {
        const lp = await db.collection('learning_progress').doc(`${uid}_${alias}`).get();
        if (lp.exists) rows.push(lp.data());
      }
      const snap = await db.collection('learning_progress').where('user_id', '==', uid).get();
      snap.docs.filter((d) => rowMatchesCourse(d.data(), d.id)).forEach((d) => rows.push(d.data()));
      for (const learning of rows) {
        learningProgress = Math.max(learningProgress, progressOf(learning));
        learningCompleted ||= learning.completed === true
          || String(learning.status || '').toLowerCase() === 'completed';
      }
    } catch { /* best-effort */ }

    if (!enrollment) {
      if (!learningCompleted && learningProgress < 100) {
        return res.status(403).json({ success: false, error: 'No enrollment found for this course' });
      }
      // Proven 100% in learning_progress but no enrollment doc: repair the
      // missing enrollment (deterministic id, merge) so admin/my-courses
      // see the student, then issue. Source is recorded for audit.
      enrollment = {
        user_id: uid,
        user_email: studentEmail ? studentEmail.toLowerCase() : null,
        course_id: courseId,
        course_slug: courseId,
        course_title: body.courseTitle || '',
        status: 'completed',
        lifetime_access: true,
        access_expires_at: null,
        progress: 100,
        progressPercentage: 100,
        progress_percentage: 100,
        completed: true,
        source: 'certificate-claim-learning-progress-backfill',
        enrolled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      try {
        await db.collection('enrollments').doc(`${uid}_${courseId}`).set(enrollment, { merge: true });
      } catch (e) {
        console.error('[certificates] enrollment backfill failed:', e && e.message || e);
      }
    }
    const progress = progressOf(enrollment);
    const completedFlag = enrollment.completed === true || String(enrollment.status || '').toLowerCase() === 'completed';
    if (!completedFlag && progress < 100 && !learningCompleted && learningProgress < 100) {
      return res.status(403).json({
        success: false,
        code: 'not_complete',
        error: `Course is not 100% complete yet (server progress: ${Math.max(progress, learningProgress)}%)`,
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
    const dateStr = indiaDate(now);

    // --- Idempotent issuance: deterministic doc id per student+course ---
    // A certificate already issued under another id/slug of this course is
    // reused, so one course never gets two certificate numbers.
    const earlier = (await certificatesOf(db, { uid })).find((c) => courseAliases.has(normId(c.courseId)));
    const certDocRef = db.collection('certificates')
      .doc(earlier ? earlier.docId : `${uid}_${courseId.replace(/\//g, '_')}`);
    if (!studentName && !(earlier && pickStudentName(earlier.studentName))) {
      return res.status(422).json({
        success: false,
        code: 'name_required',
        error: 'Please write your full name in English letters in your profile, then claim your certificate again.',
      });
    }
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
        // Replace a stored name only when it cannot be printed at all.
        issuedName = pickStudentName(prev.studentName) || studentName;
        if (issuedName !== prev.studentName) tx.set(certDocRef, { studentName: issuedName }, { merge: true });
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

    // Certificate PDF from Manoj's Google Slides template (export+overlay,
    // no Drive copy — service accounts have no storage quota). Generated
    // bytes serve preview/download/email; a Drive save is optional only.
    // A template failure is reported in templateError and NO substitute
    // design is emailed or previewed — the registry ID stays valid.
    let pdfBytes = null;
    let driveFileId = prevDriveFileId;
    let driveLink = prevDriveLink;
    let certificateSource = driveFileId ? 'google-slides' : 'google-slides-failed';
    let usedCredentialSource = credentialSource();
    let templateError = null;
    let driveError = null;
    if (!driveFileId || body.forceRegenerate) {
      try {
        const slides = await generateSlidesCertificate({
          studentName: issuedName, courseTitle: issuedTitle, date: issuedDate, certificateId,
        });
        pdfBytes = slides.pdfBytes;
        certificateSource = 'google-slides';
        usedCredentialSource = slides.credentialSource || usedCredentialSource;
        if (slides.driveFileId) {
          driveFileId = slides.driveFileId;
          driveLink = slides.driveLink;
          await certDocRef.set({
            googleDriveFileId: driveFileId,
            googleDriveLink: driveLink,
            certificateTemplate: 'google-slides',
            certificatePdfUpdatedAt: new Date().toISOString(),
            lastTemplateError: null,
          }, { merge: true });
        } else if (slides.driveError) {
          // Optional Drive save failed (e.g. service-account quota); the
          // certificate PDF itself is fine — do not surface as an error.
          driveError = slides.driveError;
          console.error(`[certificates] Optional Drive save failed for ${certificateId}:`, driveError);
        }
        if (pdfBytes) {
          await certDocRef.set({ certificateTemplate: 'google-slides', lastTemplateError: null }, { merge: true }).catch(() => {});
        }
      } catch (e) {
        templateError = e.message || String(e);
        console.error(`[certificates] Google Slides generation failed for ${certificateId}:`, templateError);
        await certDocRef.set({ lastTemplateError: templateError, lastTemplateErrorAt: new Date().toISOString() }, { merge: true }).catch(() => {});
      }
    }

    // Email only on first issuance (or explicit forceRegenerate), and only
    // when RESEND_API_KEY is configured; never block issuance on email.
    let email = { sent: false, reason: pdfBytes ? 'already issued' : 'template generation failed' };
    if (pdfBytes && (!alreadyIssued || body.forceRegenerate) && studentEmail) {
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
      driveError,
      credentialSource: usedCredentialSource,
      previewUrl: `${downloadUrl}&preview=1`,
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

export default createHandler({ getAdmin, verifyBearerToken, sendCertificateEmail, generateSlidesCertificate });
