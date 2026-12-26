/**
 * KaizenQ certificate generation from Manoj's Google Slides template.
 *
 * Flow (server-side only, Vercel):
 *   1. Copy the Slides template with the Drive API.
 *   2. Replace {{Full_Name}}, {{Course_Name}}, {{Date}} and {{Cert_ID}}
 *      with the Slides API (replaceAllText).
 *   3. Clear {{QR_Code}}, export the copy as PDF, and draw a real QR image
 *      (pointing at the verify URL) over the placeholder's position with
 *      pdf-lib. Drawing locally avoids depending on a public image URL,
 *      which Slides createImage would require.
 *   4. Upload the finished PDF to the certificates Drive folder, delete the
 *      temporary Slides copy, and return the PDF bytes + Drive file id/link.
 *
 * Credentials come only from environment variables (never hardcode):
 *   GOOGLE_SERVICE_ACCOUNT_JSON   - preferred: full JSON for the Google
 *                                   service account that is Editor on the
 *                                   template + folder
 *                                   (kaizenq-google-drive@...iam.gserviceaccount.com)
 *   GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY
 *                                 - alternative split form
 *   FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_CLIENT_EMAIL +
 *   FIREBASE_PRIVATE_KEY          - fallback, used only if that same account
 *                                   also has access to the template/folder
 * Optional overrides (defaults are Manoj's template/folder):
 *   GOOGLE_CERTIFICATE_TEMPLATE_ID, GOOGLE_CERTIFICATE_FOLDER_ID
 *
 * The template itself must be shared with the service account (Viewer is
 * enough to copy it); the folder needs Editor so PDFs can be saved there.
 * Any failure throws with the credential source named; callers must surface
 * it — never silently substitute a different certificate design.
 */
import crypto from 'node:crypto';
import { PDFDocument, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { verifyUrl } from './certificate.js';

const DEFAULT_TEMPLATE_ID = '13QVF7EDqdi3ehUFOSH6PlBfk-sBKq_DUyD_y5-2P4_0';
const DEFAULT_FOLDER_ID = '1bK7uEUjME739PrOkGw5vrfm6yOfkyDuU';
const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/presentations',
].join(' ');

// Reports WHICH env credential is used (name only, never the secret) so a
// template/folder permission failure is diagnosable: the Firebase Admin
// account usually has NO access to Manoj's Slides template / Drive folder,
// while GOOGLE_SERVICE_ACCOUNT_JSON (kaizenq-google-drive@...) does.
function serviceAccount() {
  for (const source of ['GOOGLE_SERVICE_ACCOUNT_JSON', 'FIREBASE_SERVICE_ACCOUNT_JSON']) {
    const json = process.env[source];
    if (!json) continue;
    let parsed;
    try { parsed = JSON.parse(json); } catch {
      throw new Error(`[credential: ${source}] is not valid JSON. Re-paste the full service-account file in Vercel.`);
    }
    if (parsed.client_email && parsed.private_key) {
      return { clientEmail: parsed.client_email, privateKey: parsed.private_key, source };
    }
    throw new Error(`[credential: ${source}] JSON is missing client_email/private_key`);
  }
  for (const [source, emailVar, keyVar] of [
    ['GOOGLE_CLIENT_EMAIL+GOOGLE_PRIVATE_KEY', 'GOOGLE_CLIENT_EMAIL', 'GOOGLE_PRIVATE_KEY'],
    ['FIREBASE_CLIENT_EMAIL+FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'],
  ]) {
    const clientEmail = process.env[emailVar];
    const privateKey = process.env[keyVar];
    if (clientEmail && privateKey) {
      return { clientEmail, privateKey: privateKey.replace(/\\n/g, '\n'), source };
    }
  }
  throw new Error(
    '[credential: none] Google service-account credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_JSON in Vercel ' +
    '(the kaizenq-google-drive service account that is Editor on the certificates folder and can view the Slides template).'
  );
}

function credentialSource() {
  try { return serviceAccount().source; } catch { return 'none'; }
}

let tokenCache = { token: null, expiresAt: 0, clientEmail: null };
async function accessToken() {
  const { clientEmail, privateKey, source } = serviceAccount();
  if (tokenCache.token && tokenCache.clientEmail === clientEmail && Date.now() < tokenCache.expiresAt - 60_000) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: clientEmail,
    scope: SCOPES,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`[credential: ${source}] Google OAuth token failed (HTTP ${res.status}): ${data.error_description || data.error || 'unknown error'}`);
  }
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000, clientEmail };
  return tokenCache.token;
}

async function googleFetch(url, options = {}) {
  const token = await accessToken();
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`[credential: ${credentialSource()}] Google API HTTP ${res.status} for ${new URL(url).pathname}: ${detail}`);
  }
  return res;
}

async function googleJson(url, options = {}) {
  const res = await googleFetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  return res.json();
}

/** Find the {{QR_Code}} text box (position/size in EMU) on the first slide. */
function findQrPlaceholder(presentation) {
  const slide = (presentation.slides || [])[0];
  if (!slide) return null;
  const walk = (elements) => {
    for (const el of elements || []) {
      if (el.elementGroup) {
        const hit = walk(el.elementGroup.children);
        if (hit) return hit;
      }
      const text = ((el.shape && el.shape.text && el.shape.text.textElements) || [])
        .map((t) => (t.textRun && t.textRun.content) || '')
        .join('');
      if (text.includes('{{QR_Code}}') && el.transform && el.size) {
        const t = el.transform;
        return {
          x: t.translateX || 0,
          y: t.translateY || 0,
          width: (el.size.width?.magnitude || 0) * (t.scaleX || 1),
          height: (el.size.height?.magnitude || 0) * (t.scaleY || 1),
        };
      }
    }
    return null;
  };
  return walk(slide.pageElements);
}

async function overlayQr(pdfBytes, presentation, qrBox, certificateId) {
  const qrPng = await QRCode.toBuffer(verifyUrl(certificateId), {
    type: 'png', width: 480, margin: 1, color: { dark: '#0a1a3f', light: '#ffffff' },
  });
  const pdf = await PDFDocument.load(pdfBytes);
  const page = pdf.getPage(0);
  const slideW = presentation.pageSize?.width?.magnitude;
  const slideH = presentation.pageSize?.height?.magnitude;
  if (!slideW || !slideH) throw new Error('Slides presentation has no pageSize; cannot place QR code');
  const sx = page.getWidth() / slideW;
  const sy = page.getHeight() / slideH;
  const boxW = qrBox.width * sx;
  const boxH = qrBox.height * sy;
  // The placeholder is a small text box; draw a scannable QR centred on it.
  const size = Math.max(54, Math.min(88, boxH * 2.4, boxW * 1.6));
  const cx = (qrBox.x + qrBox.width / 2) * sx;
  const cyFromTop = (qrBox.y + qrBox.height / 2) * sy;
  const x = Math.min(Math.max(cx - size / 2, 8), page.getWidth() - size - 8);
  const y = Math.min(Math.max(page.getHeight() - cyFromTop - size / 2, 8), page.getHeight() - size - 8);
  page.drawRectangle({ x: x - 3, y: y - 3, width: size + 6, height: size + 6, color: rgb(1, 1, 1) });
  const image = await pdf.embedPng(qrPng);
  page.drawImage(image, { x, y, width: size, height: size });
  return pdf.save();
}

async function uploadPdfToDrive(pdfBytes, certificateId, folderId) {
  const boundary = `kaizenq-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({
    name: `KaizenQ-Certificate-${certificateId}.pdf`,
    parents: [folderId],
    mimeType: 'application/pdf',
  });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
    Buffer.from(pdfBytes),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const file = await googleJson(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }
  );
  return {
    driveFileId: file.id,
    driveLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
  };
}

/**
 * Generate one certificate from the Slides template.
 * Returns { pdfBytes, driveFileId, driveLink, driveError }.
 * Throws on template/copy/replace/export failure so the caller can fall
 * back; a Drive-upload failure alone still returns the PDF with driveError.
 */
async function generateSlidesCertificate({ studentName, courseTitle, date, certificateId }) {
  const templateId = process.env.GOOGLE_CERTIFICATE_TEMPLATE_ID || DEFAULT_TEMPLATE_ID;
  const folderId = process.env.GOOGLE_CERTIFICATE_FOLDER_ID || DEFAULT_FOLDER_ID;
  let copyId = null;
  try {
    const copy = await googleJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(templateId)}/copy?fields=id`,
      { method: 'POST', body: JSON.stringify({ name: `KaizenQ-Certificate-${certificateId} (temp)`, parents: [folderId] }) }
    );
    copyId = copy.id;

    const presentation = await googleJson(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(copyId)}`
    );
    const qrBox = findQrPlaceholder(presentation);
    if (!qrBox) throw new Error('Template placeholder {{QR_Code}} not found on the first slide');

    const replacements = [
      ['{{Full_Name}}', studentName],
      ['{{Course_Name}}', courseTitle],
      ['{{Date}}', date],
      ['{{Cert_ID}}', certificateId],
      ['{{QR_Code}}', ''],
    ];
    const result = await googleJson(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(copyId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: replacements.map(([find, replace]) => ({
            replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: String(replace ?? '') },
          })),
        }),
      }
    );
    (result.replies || []).forEach((reply, i) => {
      const changed = reply.replaceAllText?.occurrencesChanged || 0;
      if (!changed) throw new Error(`Template placeholder ${replacements[i][0]} was not replaced (0 occurrences)`);
    });

    const exportRes = await googleFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copyId)}/export?mimeType=application%2Fpdf`
    );
    const exported = new Uint8Array(await exportRes.arrayBuffer());
    const pdfBytes = await overlayQr(exported, presentation, qrBox, certificateId);

    let drive = { driveFileId: null, driveLink: null, driveError: null };
    try {
      drive = { ...(await uploadPdfToDrive(pdfBytes, certificateId, folderId)), driveError: null };
    } catch (e) {
      console.error(`[certificates] Drive upload failed for ${certificateId}:`, e.message);
      drive.driveError = e.message;
    }
    return { pdfBytes, credentialSource: credentialSource(), ...drive };
  } finally {
    if (copyId) {
      // Best-effort cleanup of the temporary Slides copy.
      googleFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(copyId)}`, { method: 'DELETE' })
        .catch((e) => console.error('[certificates] Temp Slides copy cleanup failed:', e.message));
    }
  }
}

/** Download a previously saved certificate PDF from Drive. */
async function downloadDrivePdf(driveFileId) {
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`
  );
  return new Uint8Array(await res.arrayBuffer());
}

export { generateSlidesCertificate, downloadDrivePdf, credentialSource };
