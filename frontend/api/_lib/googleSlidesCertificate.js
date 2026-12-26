/**
 * KaizenQ certificate generation from Manoj's Google Slides template.
 *
 * Flow (server-side only, Vercel) — NO Drive copy, NO service-account-owned
 * file creation. Service accounts have no Drive storage quota, so the old
 * files.copy flow failed with HTTP 403 "Service Accounts do not have
 * storage quota" (Manoj, 26 Dec 2026) even with the template/folder shared.
 *   1. Slides API presentations.get on the template (Viewer access is
 *      enough) to read placeholder geometry/style for {{Full_Name}},
 *      {{Course_Name}}, {{Date}}, {{QR_Code}}, {{Cert_ID}}.
 *   2. Drive files.export the template itself to PDF (Viewer access).
 *   3. pdf-lib overlay: cover each placeholder box with its shape fill
 *      (white fallback) and draw the filled value centred/fitted; draw a
 *      real QR (verify URL) at the {{QR_Code}} box.
 *   4. Return PDF bytes for preview/download/email. Saving to the Drive
 *      folder is OPTIONAL and non-blocking: attempted only when
 *      GOOGLE_CERTIFICATE_DRIVE_UPLOAD=true (needs a Shared Drive or OAuth
 *      delegation, otherwise the same quota 403 applies); any failure is
 *      logged and returned as driveError, never failing the certificate.
 *
 * Credentials come only from environment variables (never hardcode):
 *   GOOGLE_SERVICE_ACCOUNT_JSON   - preferred full service-account JSON
 *   GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY - alternative split form
 *   FIREBASE_SERVICE_ACCOUNT_JSON / FIREBASE_CLIENT_EMAIL +
 *   FIREBASE_PRIVATE_KEY          - fallback (works if that account can
 *                                   VIEW the template; folder Editor is no
 *                                   longer required)
 * Optional overrides (defaults are Manoj's template/folder):
 *   GOOGLE_CERTIFICATE_TEMPLATE_ID, GOOGLE_CERTIFICATE_FOLDER_ID,
 *   GOOGLE_CERTIFICATE_DRIVE_UPLOAD=true
 * Drive API + Slides API must be enabled in the credential's Google Cloud
 * project. Any generation failure throws with the credential source named;
 * callers must surface it — never silently substitute another design.
 */
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { verifyUrl } from './certificate.js';

const DEFAULT_TEMPLATE_ID = '13QVF7EDqdi3ehUFOSH6PlBfk-sBKq_DUyD_y5-2P4_0';
const DEFAULT_FOLDER_ID = '1bK7uEUjME739PrOkGw5vrfm6yOfkyDuU';
function scopes() {
  // Read-only is enough to read + export the template. Full Drive scope is
  // requested only when the optional Drive save is explicitly enabled.
  return process.env.GOOGLE_CERTIFICATE_DRIVE_UPLOAD === 'true'
    ? 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/presentations.readonly'
    : 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/presentations.readonly';
}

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
    '(a service account that can VIEW the Slides template; no Drive storage/folder Editor needed).'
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
    scope: scopes(),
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


const PLACEHOLDERS = ['{{Full_Name}}', '{{Course_Name}}', '{{Date}}', '{{QR_Code}}', '{{Cert_ID}}'];

function elementText(el) {
  return ((el.shape && el.shape.text && el.shape.text.textElements) || [])
    .map((t) => (t.textRun && t.textRun.content) || '')
    .join('');
}

function placeholderStyle(el, placeholder) {
  const runs = ((el.shape && el.shape.text && el.shape.text.textElements) || [])
    .filter((t) => t.textRun);
  const run = runs.find((t) => (t.textRun.content || '').includes(placeholder)) || runs[0];
  const style = (run && run.textRun.style) || {};
  const fg = style.foregroundColor && style.foregroundColor.opaqueColor && style.foregroundColor.opaqueColor.rgbColor;
  const fill = el.shape && el.shape.shapeProperties && el.shape.shapeProperties.shapeBackgroundFill;
  const bg = fill && fill.solidFill && fill.solidFill.color && fill.solidFill.color.rgbColor;
  let alignment = null;
  for (const t of (el.shape && el.shape.text && el.shape.text.textElements) || []) {
    if (t.paragraphMarker && t.paragraphMarker.style && t.paragraphMarker.style.alignment) {
      alignment = t.paragraphMarker.style.alignment;
    }
  }
  return {
    fontSizePt: style.fontSize && style.fontSize.magnitude ? style.fontSize.magnitude : null,
    bold: !!style.bold,
    color: fg ? rgb(fg.red || 0, fg.green || 0, fg.blue || 0) : rgb(0.04, 0.16, 0.42),
    // Cover with the shape's own fill (e.g. the light-blue course bar);
    // transparent/absent fill on Manoj's template sits on white.
    cover: bg ? rgb(bg.red || 0, bg.green || 0, bg.blue || 0) : rgb(1, 1, 1),
    alignment,
  };
}

/** Locate every placeholder box (EMU) + style on the first slide. */
function findPlaceholders(presentation) {
  const slide = (presentation.slides || [])[0];
  if (!slide) throw new Error('Slides template has no slides');
  const found = {};
  const walk = (elements, parent) => {
    for (const el of elements || []) {
      const t = el.transform || {};
      const box = {
        x: parent.x + (t.translateX || 0) * parent.scaleX,
        y: parent.y + (t.translateY || 0) * parent.scaleY,
        scaleX: parent.scaleX * (t.scaleX || 1),
        scaleY: parent.scaleY * (t.scaleY || 1),
      };
      if (el.elementGroup) walk(el.elementGroup.children, box);
      if (!el.size) continue;
      const text = elementText(el);
      for (const ph of PLACEHOLDERS) {
        if (found[ph] || !text.includes(ph)) continue;
        const width = (el.size.width?.magnitude || 0) * box.scaleX;
        const height = (el.size.height?.magnitude || 0) * box.scaleY;
        // If the placeholder shares its box with other text, cover/draw
        // only its proportional span so neighbouring text survives.
        const trimmed = text.trim();
        let spanX = box.x, spanW = width;
        if (trimmed !== ph && trimmed.length > ph.length) {
          const start = trimmed.indexOf(ph);
          spanX = box.x + width * (start / trimmed.length);
          spanW = width * (ph.length / trimmed.length);
        }
        found[ph] = {
          x: spanX, y: box.y, width: spanW, height,
          fullWidth: width, ...placeholderStyle(el, ph),
        };
      }
    }
  };
  walk(slide.pageElements, { x: 0, y: 0, scaleX: 1, scaleY: 1 });
  const missing = PLACEHOLDERS.filter((ph) => !found[ph]);
  if (missing.length) {
    throw new Error(`Template placeholder(s) not found on the first slide: ${missing.join(', ')}`);
  }
  return found;
}

function wrapText(font, text, size, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/** Cover one placeholder and draw its value fitted inside the box. */
function drawValue(page, fonts, box, value, scale) {
  const x = box.x * scale.sx;
  const w = box.width * scale.sx;
  const h = box.height * scale.sy;
  const yTop = page.getHeight() - box.y * scale.sy;
  const y = yTop - h;
  page.drawRectangle({ x: x - 2, y: y - 2, width: w + 4, height: h + 4, color: box.cover });

  const text = String(value ?? '').trim();
  if (!text) return;
  const font = box.bold ? fonts.bold : fonts.regular;
  // Slides fontSize is in pt; the exported PDF page may scale the slide.
  let size = box.fontSizePt ? box.fontSizePt * scale.sy * 12700 : h * 0.55; // 12700 EMU = 1pt
  size = Math.max(7, Math.min(size, h * 0.95 || size));
  const maxW = Math.max(10, w - 6);
  let lines = wrapText(font, text, size, maxW);
  // Shrink until it fits the box width and (max 2 lines) box height.
  while (size > 7 && (lines.length > 2 || lines.some((l) => font.widthOfTextAtSize(l, size) > maxW) || lines.length * size * 1.15 > h + size * 0.6)) {
    size -= 1;
    lines = wrapText(font, text, size, maxW);
  }
  if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
  const lineH = size * 1.15;
  let cursorY = y + h / 2 + (lines.length * lineH) / 2 - size * 0.85;
  for (const line of lines) {
    const tw = font.widthOfTextAtSize(line, size);
    let tx = x + (w - tw) / 2; // centred (certificate default)
    if (box.alignment === 'START') tx = x + 3;
    if (box.alignment === 'END') tx = x + w - tw - 3;
    page.drawText(line, { x: tx, y: cursorY, size, font, color: box.color });
    cursorY -= lineH;
  }
}

async function overlayCertificate(pdfBytes, presentation, boxes, values, certificateId) {
  const pdf = await PDFDocument.load(pdfBytes);
  const page = pdf.getPage(0);
  const slideW = presentation.pageSize?.width?.magnitude;
  const slideH = presentation.pageSize?.height?.magnitude;
  if (!slideW || !slideH) throw new Error('Slides presentation has no pageSize; cannot place certificate values');
  const scale = { sx: page.getWidth() / slideW, sy: page.getHeight() / slideH };
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  drawValue(page, fonts, boxes['{{Full_Name}}'], values.studentName, scale);
  drawValue(page, fonts, boxes['{{Course_Name}}'], values.courseTitle, scale);
  drawValue(page, fonts, boxes['{{Date}}'], values.date, scale);
  drawValue(page, fonts, boxes['{{Cert_ID}}'], certificateId, scale);

  // QR at the {{QR_Code}} box: cover the placeholder text, draw a
  // scannable QR centred on the box.
  const qrBox = boxes['{{QR_Code}}'];
  const bx = qrBox.x * scale.sx, bw = qrBox.width * scale.sx;
  const bh = qrBox.height * scale.sy;
  const by = page.getHeight() - qrBox.y * scale.sy - bh;
  page.drawRectangle({ x: bx - 2, y: by - 2, width: bw + 4, height: bh + 4, color: qrBox.cover });
  const qrPng = await QRCode.toBuffer(verifyUrl(certificateId), {
    type: 'png', width: 480, margin: 1, color: { dark: '#0a1a3f', light: '#ffffff' },
  });
  const size = Math.max(54, Math.min(88, bh * 2.4, bw * 1.6));
  const cx = bx + bw / 2, cy = by + bh / 2;
  const x = Math.min(Math.max(cx - size / 2, 8), page.getWidth() - size - 8);
  const y = Math.min(Math.max(cy - size / 2, 8), page.getHeight() - size - 8);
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
 * Generate one certificate from the Slides template WITHOUT copying it:
 * read placeholder geometry, export the template to PDF, overlay values.
 * Returns { pdfBytes, driveFileId, driveLink, driveError, credentialSource }.
 * Throws on template read/export failure so callers surface a clear error;
 * the optional Drive save never fails the certificate.
 */
async function generateSlidesCertificate({ studentName, courseTitle, date, certificateId }) {
  const templateId = process.env.GOOGLE_CERTIFICATE_TEMPLATE_ID || DEFAULT_TEMPLATE_ID;
  const folderId = process.env.GOOGLE_CERTIFICATE_FOLDER_ID || DEFAULT_FOLDER_ID;

  const presentation = await googleJson(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(templateId)}`
  );
  const boxes = findPlaceholders(presentation);

  const exportRes = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(templateId)}/export?mimeType=application%2Fpdf`
  );
  const exported = new Uint8Array(await exportRes.arrayBuffer());
  const pdfBytes = await overlayCertificate(
    exported, presentation, boxes, { studentName, courseTitle, date }, certificateId
  );

  let drive = { driveFileId: null, driveLink: null, driveError: null };
  if (process.env.GOOGLE_CERTIFICATE_DRIVE_UPLOAD === 'true') {
    try {
      drive = { ...(await uploadPdfToDrive(pdfBytes, certificateId, folderId)), driveError: null };
    } catch (e) {
      // Expected with a plain service account (no storage quota) unless the
      // folder is on a Shared Drive / OAuth delegation is used. Non-blocking.
      console.error(`[certificates] Optional Drive save failed for ${certificateId}:`, e.message);
      drive.driveError = e.message;
    }
  }
  return { pdfBytes, credentialSource: credentialSource(), ...drive };
}

/** Download a previously saved certificate PDF from Drive. */
async function downloadDrivePdf(driveFileId) {
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`
  );
  return new Uint8Array(await res.arrayBuffer());
}

export { generateSlidesCertificate, downloadDrivePdf, credentialSource };
