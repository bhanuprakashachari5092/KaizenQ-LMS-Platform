/**
 * Shared responsive email shell for KaizenQ transactional mail.
 * Table layout + inline CSS only (no external images, no web fonts), so it
 * renders correctly on phones and in Gmail/Outlook. Max width 600px,
 * fluid below that.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function emailButton(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr>`
    + `<td align="center" bgcolor="#0a1a3f" style="border-radius:10px;">`
    + `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:14px 30px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(label)}</a>`
    + `</td></tr></table>`;
}

export function emailProgressBar(percent) {
  const pct = Math.min(100, Math.max(0, Math.round(Number(percent) || 0)));
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 6px;">`
    + `<tr><td style="background-color:#e8ecf5;border-radius:999px;font-size:0;line-height:0;">`
    + `<table role="presentation" width="${pct}%" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td style="background-color:#c1912c;border-radius:999px;height:12px;font-size:0;line-height:0;">&nbsp;</td>`
    + `</tr></table></td></tr></table>`
    + `<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#4a505c;text-align:center;">`
    + `<strong style="color:#0a1a3f;">${pct}% completed</strong> &middot; ${100 - pct}% to go</p>`;
}

/** Wrap body HTML in the KaizenQ branded, phone-responsive shell. */
export function emailShell({ preheader = '', heading, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
<style>
  @media only screen and (max-width:620px){
    .kq-wrap{width:100% !important;}
    .kq-pad{padding-left:20px !important;padding-right:20px !important;}
    .kq-h1{font-size:24px !important;line-height:30px !important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef1f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef1f8;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="kq-wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td align="center" style="background-color:#0a1a3f;padding:26px 24px 20px;">
  <div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;font-weight:bold;color:#ffffff;letter-spacing:1px;">Kaizen<span style="color:#deb860;">Q</span></div>
  <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#c9d4ee;letter-spacing:2px;margin-top:4px;">BUILDING TECHNOLOGY &middot; EMPOWERING PEOPLE</div>
</td></tr>
<tr><td class="kq-pad" style="padding:30px 36px 8px;">
  <h1 class="kq-h1" style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:34px;color:#0a1a3f;text-align:center;">${escapeHtml(heading)}</h1>
  ${bodyHtml}
</td></tr>
<tr><td class="kq-pad" style="padding:22px 36px 28px;">
  <hr style="border:none;border-top:1px solid #e8ecf5;margin:0 0 14px;">
  <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#8a91a3;text-align:center;">
    KaizenQ &middot; Shaivika Groups<br>
    <a href="https://kaizenq.in" target="_blank" style="color:#0a1a3f;text-decoration:none;font-weight:bold;">kaizenq.in</a>
  </p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function emailParagraph(html, align = 'center') {
  return `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#333a4a;text-align:${align};">${html}</p>`;
}

/**
 * Resend sender resolution.
 *
 * Without a verified domain Resend only lets you send from
 * onboarding@resend.dev, and ONLY to the email address that owns the
 * Resend account — sends to students are rejected (HTTP 403). So the
 * onboarding sender is a test-only fallback, never a production sender.
 * To mail all students: verify kaizenq.in in Resend (Domains → Add
 * Domain → add the DKIM/SPF DNS records it shows → wait for Verified),
 * then set CERTIFICATE_FROM_EMAIL="KaizenQ <hello@kaizenq.in>" in Vercel
 * (Production) and redeploy.
 */
export const RESEND_ONBOARDING_FROM = 'KaizenQ <onboarding@resend.dev>';

export function resolveSender(env = process.env) {
  const raw = String(env.ENROLLMENT_FROM_EMAIL || env.CERTIFICATE_FROM_EMAIL || '')
    .trim()
    .replace(/^["']|["']$/g, '');
  if (!raw) return { from: RESEND_ONBOARDING_FROM, isOnboardingSender: true, configured: false };
  // Accept a bare address ("hello@kaizenq.in") as well as "KaizenQ <hello@kaizenq.in>".
  const from = raw.includes('<') ? raw : `KaizenQ <${raw}>`;
  return { from, isOnboardingSender: /onboarding@resend\.dev/i.test(from), configured: true };
}

/**
 * Send one mail via Resend. Never throws: returns
 * { ok, httpStatus, id, error, errorName, from, isOnboardingSender,
 *   domainNotVerified, skipped } so callers can queue/log the real reason
 * instead of losing it behind a bare HTTP status.
 */
export async function sendResendEmail({ to, subject, html, text }, env = process.env) {
  const { from, isOnboardingSender } = resolveSender(env);
  const base = { from, isOnboardingSender, domainNotVerified: false };
  if (!env.RESEND_API_KEY) {
    return { ...base, ok: false, skipped: 'RESEND_API_KEY not set', httpStatus: null, error: 'RESEND_API_KEY not set' };
  }
  let res;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
  } catch (err) {
    return { ...base, ok: false, httpStatus: null, error: `Resend request failed: ${err?.message || err}` };
  }
  const rawBody = await res.text().catch(() => '');
  let data = null;
  try { data = rawBody ? JSON.parse(rawBody) : null; } catch { /* keep rawBody */ }
  if (res.ok) return { ...base, ok: true, httpStatus: res.status, id: data?.id || null, error: null };
  const error = String(data?.message || rawBody || `Resend HTTP ${res.status}`).slice(0, 500);
  const domainNotVerified =
    (isOnboardingSender && res.status === 403)
    || /domain is not verified|verify (a|your) domain|only send.*(own|account)|testing emails/i.test(error);
  return {
    ...base,
    ok: false,
    httpStatus: res.status,
    id: null,
    error,
    errorName: data?.name || null,
    domainNotVerified,
  };
}


/**
 * Brevo transactional sender (primary). kaizenq.in is authenticated in
 * Brevo (DKIM/DMARC verified), so hello@kaizenq.in can mail students.
 * Env: BREVO_API_KEY; optional BREVO_FROM_EMAIL / ENROLLMENT_FROM_EMAIL.
 */
export function resolveBrevoSender(env = process.env) {
  const raw = String(env.BREVO_FROM_EMAIL || env.ENROLLMENT_FROM_EMAIL || 'KaizenQ <hello@kaizenq.in>')
    .trim().replace(/^["']|["']$/g, '');
  const m = raw.match(/^(.*?)\s*<([^>]+)>$/);
  return m ? { name: m[1].trim() || 'KaizenQ', email: m[2].trim() } : { name: 'KaizenQ', email: raw };
}

export async function sendBrevoEmail({ to, subject, html, text }, env = process.env) {
  const sender = resolveBrevoSender(env);
  const from = `${sender.name} <${sender.email}>`;
  const base = { from, provider: 'brevo', isOnboardingSender: false, domainNotVerified: false };
  if (!env.BREVO_API_KEY) return { ...base, ok: false, skipped: 'BREVO_API_KEY not set', httpStatus: null, error: 'BREVO_API_KEY not set' };
  let res;
  try {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender, to: [{ email: to }], subject, htmlContent: html, textContent: text }),
    });
  } catch (err) {
    return { ...base, ok: false, httpStatus: null, error: `Brevo request failed: ${err?.message || err}` };
  }
  const rawBody = await res.text().catch(() => '');
  let data = null; try { data = rawBody ? JSON.parse(rawBody) : null; } catch {}
  if (res.ok) return { ...base, ok: true, httpStatus: res.status, id: data?.messageId || null, error: null };
  return { ...base, ok: false, httpStatus: res.status, id: null,
    error: String(data?.message || rawBody || `Brevo HTTP ${res.status}`).slice(0, 500),
    errorName: data?.code || null };
}

/** Brevo first when BREVO_API_KEY set; Resend fallback otherwise/on failure. */
export async function sendTransactionalEmail(mail, env = process.env) {
  if (env.BREVO_API_KEY) {
    const r = await sendBrevoEmail(mail, env);
    if (r.ok || !env.RESEND_API_KEY) return r;
    const fallback = await sendResendEmail(mail, env);
    return fallback.ok ? { ...fallback, provider: 'resend' } : r;
  }
  const r = await sendResendEmail(mail, env);
  return { ...r, provider: 'resend' };
}
