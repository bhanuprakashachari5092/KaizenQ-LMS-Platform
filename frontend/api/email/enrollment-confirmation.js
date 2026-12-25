/**
 * POST /api/email/enrollment-confirmation
 * Sends the student a one-time "meeru oka course enroll ayyaru" confirmation
 * email with lifetime-access details and the open-course link.
 *
 * Auth: Firebase ID token (Bearer). The enrollment must belong to the caller.
 * Dedupe: email_queue/enrollment_<enrollmentId>. Only status "sent" dedupes;
 * "pending"/"failed" docs are RETRIED on the next call (e.g. after the
 * Resend key/domain is fixed), so a queued mail is never blocked forever.
 * Env vars (Vercel, Production; redeploy after changing):
 *   RESEND_API_KEY            - Resend API key (required to actually send)
 *   CERTIFICATE_FROM_EMAIL    - sender on a VERIFIED domain, e.g.
 *                               KaizenQ <hello@kaizenq.in>. Required to mail
 *                               students: without it the fallback
 *                               onboarding@resend.dev only delivers to the
 *                               Resend account owner's own email (403 for
 *                               everyone else). ENROLLMENT_FROM_EMAIL, if
 *                               set, takes precedence over this.
 *   FIREBASE_SERVICE_ACCOUNT_JSON - already used by certificate/reminder APIs
 *   SUPPORT_EMAIL             - optional, shown in the email footer
 */
import { getAdmin, verifyBearerToken } from '../_lib/certificate.js';
import { emailShell, emailButton, emailParagraph, escapeHtml, sendResendEmail, resolveSender } from '../_lib/email.js';

export function buildEnrollmentEmail({ studentName, courseTitle, courseSlug }) {
  const courseUrl = courseSlug
    ? `https://kaizenq.in/dashboard/course/${encodeURIComponent(courseSlug)}?mode=learn`
    : 'https://kaizenq.in/dashboard';
  const support = process.env.SUPPORT_EMAIL || 'support@kaizenq.in';
  const bodyHtml =
    emailParagraph(`Namaste <strong>${escapeHtml(studentName)}</strong>,`)
    + emailParagraph(
        `Meeru oka course enroll ayyaru:<br><strong style="color:#0a1a3f;font-size:18px;">${escapeHtml(courseTitle)}</strong>`
      )
    + emailParagraph(
        'You have successfully enrolled on <strong>KaizenQ</strong>. '
        + 'This course is yours with <strong>lifetime access</strong> — '
        + 'no expiry, and you will never be asked to enroll or pay for this course again.'
      )
    + emailButton(courseUrl, 'Open Your Course')
    + emailParagraph(`Need help? Contact us at <a href="mailto:${escapeHtml(support)}">${escapeHtml(support)}</a>.`);
  return {
    subject: `Enrolled successfully: ${courseTitle} — Lifetime Access | KaizenQ`,
    html: emailShell({
      preheader: `Meeru ${courseTitle} enroll ayyaru. Lifetime access activated.`,
      heading: 'Course Enrolled Successfully',
      bodyHtml,
    }),
    text: [
      `Namaste ${studentName},`,
      '',
      `Meeru oka course enroll ayyaru: ${courseTitle}`,
      'You have lifetime access to this course on KaizenQ — no expiry, never pay again for this course.',
      '',
      `Open your course: ${courseUrl}`,
      `Support: ${support}`,
    ].join('\n'),
  };
}

export default async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  try {
    const decoded = await verifyBearerToken(req);
    const uid = decoded.uid;
    const email = String(decoded.email || '').toLowerCase().trim();
    if (!email) return res.status(400).json({ success: false, error: 'Account has no email' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const enrollmentId = String(body.enrollmentId || '').slice(0, 200);
    const courseTitle = String(body.courseTitle || 'KaizenQ course').slice(0, 200);
    const courseSlug = String(body.courseSlug || body.courseId || '').slice(0, 200);
    const studentName = String(body.studentName || decoded.name || email.split('@')[0]).slice(0, 120);
    if (!enrollmentId.startsWith(`${uid}_`)) {
      return res.status(403).json({ success: false, error: 'Enrollment does not belong to caller' });
    }

    const db = getAdmin().firestore();
    const enrollmentSnap = await db.collection('enrollments').doc(enrollmentId).get();
    if (!enrollmentSnap.exists || String(enrollmentSnap.data()?.user_id || '') !== uid) {
      return res.status(404).json({ success: false, error: 'Enrollment not found' });
    }

    // Dedupe ONLY once actually sent. A pending/failed doc (queued before
    // RESEND_API_KEY was added, or rejected for an unverified domain) must
    // be retried on this call, not deduped away forever. A fresh "sending"
    // doc means a concurrent call is mid-send; a stale one is retried.
    const queueRef = db.collection('email_queue').doc(`enrollment_${enrollmentId}`);
    const existing = await queueRef.get();
    const prev = existing.exists ? (existing.data() || {}) : {};
    const prevStatus = String(prev.status || '');
    if (prevStatus === 'sent') {
      return res.status(200).json({ success: true, deduped: true, status: 'sent' });
    }
    if (prevStatus === 'sending'
        && Date.now() - Date.parse(prev.last_attempt_at || 0) < 2 * 60 * 1000) {
      return res.status(200).json({ success: true, deduped: true, status: 'sending' });
    }
    const isRetry = existing.exists;
    const prevAttempts = Number(prev.attempts) || 0;

    const mail = buildEnrollmentEmail({ studentName, courseTitle, courseSlug });
    const { from, isOnboardingSender } = resolveSender();
    const now = new Date().toISOString();
    const base = {
      type: 'enrollment_confirmation',
      enrollment_id: enrollmentId,
      user_id: uid,
      to: email,
      from,
      subject: mail.subject,
      course_title: courseTitle,
      lifetime_access: true,
      created_at: prev.created_at || now,
      last_attempt_at: now,
    };
    const domainHint = 'Verify kaizenq.in in Resend (Domains → Add Domain → add the DKIM/SPF DNS records shown → wait for Verified), '
      + 'then set CERTIFICATE_FROM_EMAIL="KaizenQ <hello@kaizenq.in>" in Vercel Production and redeploy. '
      + 'Until then onboarding@resend.dev only delivers to the Resend account owner.';

    if (!process.env.RESEND_API_KEY) {
      console.warn('[enrollment-email] RESEND_API_KEY not set; queued pending', { enrollmentId, isRetry });
      await queueRef.set({
        ...base, status: 'pending', attempts: prevAttempts,
        reason: 'RESEND_API_KEY not set', last_error: 'RESEND_API_KEY not set', hint: domainHint,
      });
      return res.status(200).json({ success: true, sent: false, queued: true, status: 'pending', reason: 'RESEND_API_KEY not set' });
    }

    if (isOnboardingSender) {
      console.warn('[enrollment-email] No CERTIFICATE_FROM_EMAIL set; using onboarding@resend.dev, which only delivers to the Resend account owner', { enrollmentId });
    }
    // Claim before sending so a double-click/parallel checkout can't double-send.
    await queueRef.set({ ...base, status: 'sending', attempts: prevAttempts + 1 });
    const result = await sendResendEmail({ to: email, subject: mail.subject, html: mail.html, text: mail.text });

    if (result.ok) {
      await queueRef.set({
        ...base, status: 'sent', attempts: prevAttempts + 1, sent_at: new Date().toISOString(),
        resend_id: result.id, reason: null, last_error: null, hint: null,
      });
      return res.status(200).json({ success: true, sent: true, status: 'sent', retried: isRetry });
    }

    // Keep the real Resend error (not just the HTTP code) so the queue doc
    // itself says what to fix. 4xx config errors = failed; 429/5xx/network
    // = pending. Both are retried on the next trigger.
    const reason = result.domainNotVerified
      ? 'domain_not_verified'
      : (result.httpStatus ? `resend_http_${result.httpStatus}` : 'resend_request_failed');
    const status = result.httpStatus && result.httpStatus < 500 && result.httpStatus !== 429 ? 'failed' : 'pending';
    console.error('[enrollment-email] Resend send failed', {
      enrollmentId, status, reason, httpStatus: result.httpStatus,
      errorName: result.errorName || null, error: result.error, from: result.from,
      attempt: prevAttempts + 1,
    });
    await queueRef.set({
      ...base, status, attempts: prevAttempts + 1, reason,
      last_error: result.error, error_name: result.errorName || null,
      http_status: result.httpStatus, hint: result.domainNotVerified ? domainHint : null,
    });
    return res.status(200).json({
      success: true, sent: false, queued: true, status, reason,
      error: result.error, ...(result.domainNotVerified ? { hint: domainHint } : {}),
    });
  } catch (err) {
    console.error('[enrollment-email] handler failed', { statusCode: err.statusCode || 500, error: err.message || String(err) });
    return res.status(err.statusCode || 500).json({
      success: false,
      error: err.message || 'Enrollment confirmation email failed',
    });
  }
};
