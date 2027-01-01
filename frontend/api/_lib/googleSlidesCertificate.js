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
 *   3. pdf-lib: take the placeholder text out of the exported PDF and write
 *      the values in its place, so the artwork is never painted over. Only
 *      when that text cannot be isolated (e.g. a label in the same box) are
 *      the placeholders covered instead. A real QR (verify URL) goes into
 *      the {{QR_Code}} box.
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
import { removeTextInAreas } from './pdfPlaceholders.js';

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

function themeColors(presentation) {
  const colors = {};
  const collect = (page) => {
    for (const c of (page && page.pageProperties && page.pageProperties.colorScheme && page.pageProperties.colorScheme.colors) || []) {
      if (c.type && c.color) colors[c.type] = c.color;
    }
  };
  (presentation.masters || []).forEach(collect);
  (presentation.layouts || []).forEach(collect);
  (presentation.slides || []).forEach(collect);
  return colors;
}

function rgbFromOpaque(opaque, theme) {
  if (!opaque) return null;
  const c = opaque.rgbColor || (opaque.themeColor && theme[opaque.themeColor]);
  return c ? rgb(c.red || 0, c.green || 0, c.blue || 0) : null;
}

/** Solid or gradient shape fill as an rgb() colour, or null if transparent. */
function shapeFill(el, theme) {
  const fill = el.shape && el.shape.shapeProperties && el.shape.shapeProperties.shapeBackgroundFill;
  if (!fill || fill.propertyState === 'NOT_RENDERED') return null;
  if (fill.solidFill) return rgbFromOpaque(fill.solidFill.color, theme);
  const stops = (fill.gradientFill && fill.gradientFill.stops) || [];
  const cols = stops.map((st) => rgbFromOpaque(st.color, theme)).filter(Boolean);
  if (!cols.length) return null;
  const avg = (k) => cols.reduce((sum, c) => sum + c[k], 0) / cols.length;
  return rgb(avg('red'), avg('green'), avg('blue'));
}

function placeholderStyle(el, placeholder, theme, underlyingFill) {
  const runs = ((el.shape && el.shape.text && el.shape.text.textElements) || [])
    .filter((t) => t.textRun);
  const run = runs.find((t) => (t.textRun.content || '').includes(placeholder)) || runs[0];
  const style = (run && run.textRun.style) || {};
  let alignment = null;
  let currentAlignment = null;
  for (const t of (el.shape && el.shape.text && el.shape.text.textElements) || []) {
    if (t.paragraphMarker && t.paragraphMarker.style && t.paragraphMarker.style.alignment) {
      currentAlignment = t.paragraphMarker.style.alignment;
    }
    if (t.textRun && (t.textRun.content || '').includes(placeholder)) alignment = currentAlignment;
  }
  if (!alignment) alignment = currentAlignment;
  const ownFill = shapeFill(el, theme);
  return {
    fontSizePt: style.fontSize && style.fontSize.magnitude ? style.fontSize.magnitude : null,
    bold: !!style.bold,
    color: rgbFromOpaque(style.foregroundColor && style.foregroundColor.opaqueColor, theme)
      || rgb(0.04, 0.16, 0.42),
    // Cover with the shape's own fill, else the filled shape underneath it
    // (e.g. the light-blue course bar, which is a separate element behind a
    // transparent text box — white-covering it broke the bar, Manoj 26 Dec).
    // Manoj's course bar is light blue even if it is part of a background
    // image with no detectable shape fill, so never white-cover that one.
    cover: ownFill || underlyingFill
      || (placeholder === '{{Course_Name}}' ? rgb(0.84, 0.91, 0.99) : rgb(1, 1, 1)),
    alignment,
    contentAlignment: (el.shape && el.shape.shapeProperties && el.shape.shapeProperties.contentAlignment) || null,
  };
}

// Slides transforms are affine matrices [scaleX shearX translateX;
// shearY scaleY translateY]. Imported (Canva/PPT) templates nest
// placeholders in scaled/sheared groups; ignoring shear or composing the
// group transform wrongly offset every cover box (name remnants, date over
// its label, QR over the MSME logo — Manoj screenshot 26 Dec).
const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
function elementMatrix(el) {
  const t = el.transform || {};
  return {
    a: t.scaleX ?? 1, b: t.shearY || 0,
    c: t.shearX || 0, d: t.scaleY ?? 1,
    e: t.translateX || 0, f: t.translateY || 0,
  };
}
function compose(parent, child) {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    e: parent.a * child.e + parent.c * child.f + parent.e,
    f: parent.b * child.e + parent.d * child.f + parent.f,
  };
}
function elementBounds(el, matrix) {
  const w = el.size?.width?.magnitude || 0;
  const h = el.size?.height?.magnitude || 0;
  const pts = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => ({
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Locate every placeholder box (EMU) + style on the first slide. */
function findPlaceholders(presentation) {
  const slide = (presentation.slides || [])[0];
  if (!slide) throw new Error('Slides template has no slides');
  const theme = themeColors(presentation);
  const entries = [];
  const walk = (elements, parent) => {
    for (const el of elements || []) {
      const matrix = compose(parent, elementMatrix(el));
      if (el.elementGroup) walk(el.elementGroup.children, matrix);
      if (!el.size) continue;
      entries.push({
        el, bounds: elementBounds(el, matrix),
        text: elementText(el), fill: shapeFill(el, theme),
        order: entries.length,
      });
    }
  };
  walk(slide.pageElements, IDENTITY);

  const found = {};
  for (const ph of PLACEHOLDERS) {
    const entry = entries.find((e) => e.text.includes(ph));
    if (!entry) continue;
    const { bounds } = entry;
    const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
    // Smallest filled shape drawn before the placeholder that contains its
    // centre is the surface it sits on (course bar, cert-id box, ...).
    const underlying = entries
      .filter((e) => e.order < entry.order && e.fill
        && cx >= e.bounds.x && cx <= e.bounds.x + e.bounds.width
        && cy >= e.bounds.y && cy <= e.bounds.y + e.bounds.height)
      .sort((p, q) => (p.bounds.width * p.bounds.height) - (q.bounds.width * q.bounds.height))[0];
    const trimmed = entry.text.trim();
    const at = trimmed.indexOf(ph);
    // Manoj's template (screenshot 26 Dec) puts a label and the placeholder
    // on separate lines of one small box ("DATE OF COMPLETION\n{{Date}}",
    // "CERTIFICATE ID\n{{Cert_ID}}"). Record which line the placeholder is
    // on so only that line's slice is covered/drawn — covering the whole
    // box cut the label down to "DA".
    const lines = trimmed.split('\n').map((l) => l.trim());
    const lineIndex = Math.max(0, lines.findIndex((l) => l.includes(ph)));
    const line = lines[lineIndex] || ph;
    const lineAt = line.indexOf(ph);
    found[ph] = {
      ...bounds,
      prefix: at > 0 ? trimmed.slice(0, at) : '',
      suffix: trimmed.slice(at + ph.length),
      lineIndex,
      lineCount: Math.max(1, lines.length),
      linePrefix: lineAt > 0 ? line.slice(0, lineAt) : '',
      lineSuffix: line.slice(lineAt + ph.length),
      placeholder: ph,
      ...placeholderStyle(entry.el, ph, theme, underlying && underlying.fill),
    };
  }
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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Cover ONLY the placeholder glyph area and draw the value centred
 * horizontally + vertically in the placeholder box (round 2, Manoj
 * screenshots 26 Dec):
 *  - Name box is wide/right-shifted and the course placeholder sits
 *    left-aligned inside the light-blue bar (part of the background
 *    image): covering the full box painted a visible rectangle over the
 *    bar and centring in the shifted box pushed the name right. So the
 *    glyph cover is just the placeholder text span, and name/course
 *    values are centred on the page (certificate centre), vertically in
 *    their box.
 *  - Date / Cert_ID boxes hold a label line + value line: only the value
 *    line's slice is covered (white) and drawn in; the label is untouched.
 */
function drawValue(page, fonts, box, value, scale, { centerOnPage = false } = {}) {
  const x = box.x * scale.sx;
  const w = box.width * scale.sx;
  const h = box.height * scale.sy;
  const yTop = page.getHeight() - box.y * scale.sy;
  const y = yTop - h;
  const font = box.bold ? fonts.bold : fonts.regular;
  const ptScale = scale.sy * 12700; // 12700 EMU = 1pt; PDF page may scale slide
  const lineCount = box.lineCount || 1;
  const lineIndex = box.lineIndex || 0;
  // Region = placeholder's own line slice of the box.
  const rh = h / lineCount;
  const ry = y + h - rh * (lineIndex + 1); // PDF origin bottom; line 0 is top
  let size = box.fontSizePt ? box.fontSizePt * ptScale : rh * 0.55;
  size = clamp(size, 7, Math.max(9, rh * 1.05));

  const text = String(value ?? '').trim();
  const inset = 7.2 * ptScale; // Slides default text inset 0.1in
  const phW = font.widthOfTextAtSize(box.placeholder, size);
  // Where the placeholder glyphs actually sit inside their line.
  let glyphX;
  if (box.linePrefix) {
    const lineW = font.widthOfTextAtSize(`${box.linePrefix}${box.placeholder}${box.lineSuffix || ''}`, size);
    const startX = box.alignment === 'END' ? x + w - inset - lineW
      : box.alignment === 'START' ? x + inset : x + (w - lineW) / 2;
    glyphX = startX + font.widthOfTextAtSize(box.linePrefix, size);
  } else if (box.alignment === 'END') glyphX = x + w - inset - phW;
  else if (box.alignment === 'CENTER') glyphX = x + (w - phW) / 2;
  else glyphX = x + inset;

  const isCourse = box.placeholder === '{{Course_Name}}';
  const isName = box.placeholder === '{{Full_Name}}';
  const isCertId = box.placeholder === '{{Cert_ID}}';
  const isDate = box.placeholder === '{{Date}}';
  const centerX = centerOnPage ? page.getWidth() / 2 : x + w / 2;
  let yBoost = 0;
  if (isCertId) {
    // Round 5 (Manoj 19:18 screenshot): label missing entirely, only the
    // ID and a small mark top-left — the placeholder box overlaps the
    // label, so any partial cover eats it. Cover the full cert-box
    // interior (white) and redraw BOTH lines centred: "CERTIFICATE ID"
    // once above the ID. Interior only, so the box border survives.
    const coverW = clamp(phW * 2.5, 88, 128);
    const coverH = clamp(size * 2.6, 24, 31);
    const coverX = clamp(centerX - coverW / 2, 4, page.getWidth() - coverW - 4);
    const coverY = ry + rh / 2 - coverH / 2 + size * 0.15;
    page.drawRectangle({ x: coverX, y: coverY, width: coverW, height: coverH, color: rgb(1, 1, 1) });
    const label = 'CERTIFICATE ID';
    const labelSize = 7;
    const idSize = clamp(size, 9, 11.5);
    page.drawText(label, {
      x: centerX - fonts.bold.widthOfTextAtSize(label, labelSize) / 2,
      y: coverY + coverH - 10, size: labelSize, font: fonts.bold, color: rgb(0.25, 0.3, 0.38),
    });
    if (text) {
      page.drawText(text, {
        x: centerX - fonts.bold.widthOfTextAtSize(text, idSize) / 2,
        y: coverY + 6, size: idSize, font: fonts.bold, color: box.color,
      });
    }
    return;
  } else if (isDate) {
    // Round 6 (Manoj 19:29 screenshot): everything else good, but the
    // round-5 cover reached up into "DATE OF COMPLETION" (label half
    // covered) and the date sat left-of-centre on its line, because the
    // placeholder box centre is left of the label/line centre. Redraw
    // the WHOLE date block clean, like Cert_ID: cover the date area
    // only (label + placeholder + old line; the calendar icon to the
    // left and the divider to the right stay untouched), then redraw
    // label, date and line all centred on one axis, date above the
    // continuous line.
    const blockCx = centerX + 6; // box centre -> label/line centre
    const label = 'DATE OF COMPLETION';
    const labelSize = 8.5;
    const dateSize = clamp(size * 1.3, 10.5, 12);
    // Narrow enough to clear the calendar icon on the left.
    const coverW = clamp(Math.max(w * 1.2, 124), 124, 132);
    // Top of the block: if label+placeholder share one box, the box top
    // is the label top; if {{Date}} is its own box under the label, the
    // label sits roughly one line above the box.
    const blockTop = y + h + (lineCount > 1 ? 3 : rh * 1.45);
    const blockBottom = ry - 10; // below the old line
    page.drawRectangle({
      x: clamp(blockCx - coverW / 2, 4, page.getWidth() - coverW - 4),
      y: blockBottom, width: coverW, height: blockTop - blockBottom,
      color: rgb(1, 1, 1),
    });
    const labelY = blockTop - 11;
    const dateY = labelY - 17;
    const lineY = dateY - 5;
    page.drawText(label, {
      x: blockCx - fonts.bold.widthOfTextAtSize(label, labelSize) / 2,
      y: labelY, size: labelSize, font: fonts.bold, color: rgb(0.16, 0.2, 0.28),
    });
    if (text) {
      page.drawText(text, {
        x: blockCx - fonts.bold.widthOfTextAtSize(text, dateSize) / 2,
        y: dateY, size: dateSize, font: fonts.bold, color: box.color,
      });
    }
    const lineW = coverW * 0.92;
    page.drawLine({
      start: { x: blockCx - lineW / 2, y: lineY },
      end: { x: blockCx + lineW / 2, y: lineY },
      thickness: 1, color: rgb(0.35, 0.4, 0.48),
    });
    return;
  } else if (lineCount > 1) {
    // White cover of the value line only — never the label line above it.
    page.drawRectangle({ x: x + 1, y: ry + 0.5, width: w - 2, height: rh - 1, color: box.cover });
  } else if (isCourse) {
    // Round 5 (Manoj 19:18 screenshot): even the glyph-span gradient
    // cover showed as a lighter rectangle behind the course text.
    // Repaint the FULL bar interior width (inset from the slanted ends)
    // as a 2D gradient grid matching the bar: very light at the centre,
    // deeper blue toward both ends, slightly darker at the bottom.
    // With no cover edge inside the bar, no rectangle can show.
    const coverW = page.getWidth() * 0.6;
    const coverH = rh + size * 0.35;
    const coverY = ry - size * 0.18;
    const coverX = centerX - coverW / 2;
    const cols = 48;
    const rows = 10;
    for (let i = 0; i < cols; i += 1) {
      const u = Math.abs((i + 0.5) / cols - 0.5) * 2; // 0 centre, 1 ends
      for (let j = 0; j < rows; j += 1) {
        const t = j / (rows - 1); // 0 bottom, 1 top
        page.drawRectangle({
          x: coverX + (coverW * i) / cols, y: coverY + (coverH * j) / rows,
          width: coverW / cols + 0.6, height: coverH / rows + 0.6,
          color: rgb(
            0.88 - 0.2 * u * u - 0.015 * (1 - t),
            0.94 - 0.11 * u * u - 0.01 * (1 - t),
            0.99 - 0.03 * u * u
          ),
        });
      }
    }
  } else if (isName) {
    // Round 3: placeholder glyphs sit LOWER than the line slice — the
    // "{{...}}" braces spilled below the old cover, crossing the name
    // line. Cover taller and wider, extending well below the box
    // (white); the name underline segment is redrawn afterwards.
    const coverW = Math.min(page.getWidth() * 0.72, phW * 1.65 + 18);
    const coverH = rh + size * 1.3;
    const coverY = ry - size * 0.95;
    page.drawRectangle({
      x: clamp(centerX - coverW / 2, 4, page.getWidth() - coverW - 4),
      y: coverY, width: coverW, height: coverH, color: box.cover,
    });
    box._coverW = coverW;
  } else {
    const coverW = Math.min(w, phW * 1.25 + 8);
    page.drawRectangle({
      x: clamp(glyphX - 4, x, x + w - coverW), y: ry,
      width: coverW, height: rh, color: box.cover,
    });
  }
  if (!text) return;

  const maxW = centerOnPage
    ? Math.min(page.getWidth() * 0.66, Math.max(w, page.getWidth() * 0.5))
    : Math.max(10, w - 8);
  let lines = wrapText(font, text, size, maxW);
  while (size > 7 && (lines.length > 2
    || lines.some((l) => font.widthOfTextAtSize(l, size) > maxW)
    || lines.length * size * 1.15 > rh + size * 0.5)) {
    size -= 1;
    lines = wrapText(font, text, size, maxW);
  }
  if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
  const lineH = size * 1.15;
  const cap = size * 0.72;
  // Vertically centred in the placeholder line slice.
  let cursorY = ry + rh / 2 - cap / 2 + ((lines.length - 1) * lineH) / 2 + yBoost;
  for (const line of lines) {
    const tw = font.widthOfTextAtSize(line, size);
    page.drawText(line, { x: centerX - tw / 2, y: cursorY, size, font, color: box.color });
    cursorY -= lineH;
  }
  if (isName) {
    // Round 5 (Manoj 19:18 screenshot): gap in the middle of the name
    // line — the segment redrawn only across the cover width did not
    // join up. Redraw the line across its FULL original width
    // (~47% of page, centred) so it is continuous end to end, with
    // the name centred above it.
    const lineW = page.getWidth() * 0.47;
    const lineY = ry - size * 0.38;
    page.drawLine({
      start: { x: centerX - lineW / 2, y: lineY },
      end: { x: centerX + lineW / 2, y: lineY },
      thickness: 1.2, color: rgb(0.1, 0.25, 0.55),
    });
  }
}

/** Keep only what the PDF's built-in fonts can draw (Latin letters). */
function printable(font, value) {
  const known = new Set(font.getCharacterSet());
  return [...String(value ?? '').normalize('NFC')]
    .map((ch) => (known.has(ch.codePointAt(0)) ? ch
      : [...ch.normalize('NFKD')].filter((c) => known.has(c.codePointAt(0))).join('') || ' '))
    .join('').replace(/\s+/g, ' ').trim();
}

/** Write a value where its placeholder was: same centre, baseline, colour. */
function writeValue(page, font, box, value, scale, baseline, opts) {
  const { size: wanted, maxWidth, lines: maxLines = 1, lift = 0, shift = 0 } = opts;
  const centerX = (box.x + box.width / 2) * scale.sx + shift;
  let size = wanted;
  let lines = [value];
  const tooWide = () => lines.some((l) => font.widthOfTextAtSize(l, size) > maxWidth);
  while (tooWide() && size > 6) {
    // Shrink on one line first; use a second line once it gets small.
    size -= 0.5;
    lines = maxLines > 1 && size <= wanted * 0.75 ? wrapText(font, value, size, maxWidth) : [value];
    if (lines.length > maxLines) lines = [value];
  }
  const lineHeight = size * 1.15;
  const middle = baseline + lift + wanted * 0.36; // optical middle of the placeholder
  let y = lines.length > 1
    ? middle - size * 0.36 + ((lines.length - 1) * lineHeight) / 2
    : baseline + lift;
  for (const line of lines) {
    page.drawText(line, { x: centerX - font.widthOfTextAtSize(line, size) / 2, y, size, font, color: box.color });
    y -= lineHeight;
  }
}

/** Fill the template without covering anything. False = not possible. */
function fillCleanly(pdf, page, fonts, boxes, values, scale) {
  const names = ['{{Full_Name}}', '{{Course_Name}}', '{{Date}}', '{{Cert_ID}}', '{{QR_Code}}'];
  if (names.some((n) => boxes[n].prefix.trim() || boxes[n].suffix.trim())) return false;
  const areas = names.map((n) => ({
    x: boxes[n].x * scale.sx,
    y: page.getHeight() - (boxes[n].y + boxes[n].height) * scale.sy,
    width: boxes[n].width * scale.sx,
    height: boxes[n].height * scale.sy,
  }));
  let baselines;
  try {
    baselines = removeTextInAreas(pdf, page, areas);
  } catch (e) {
    console.warn('[certificates] Placeholder text could not be removed, covering it instead:', e.message);
  }
  if (!baselines) return false;
  const pt = scale.sy * 12700;
  const size = (n, fallback) => (boxes[n].fontSizePt || fallback) * pt;
  const pick = (n) => (boxes[n].bold ? fonts.bold : fonts.regular);
  const wide = (i) => Math.max(areas[i].width, page.getWidth() * 0.5);
  writeValue(page, pick(names[0]), boxes[names[0]], values.studentName, scale, baselines[0],
    { size: size(names[0], 16) * 1.25, maxWidth: wide(0), lift: pt });
  writeValue(page, pick(names[1]), boxes[names[1]], values.courseTitle, scale, baselines[1],
    { size: size(names[1], 17), maxWidth: wide(1) - 20, lines: 2 });
  // The template's date sits on its underline: lift it clear of the line.
  writeValue(page, fonts.bold, boxes[names[2]], values.date, scale, baselines[2],
    { size: size(names[2], 8) * 1.2, maxWidth: areas[2].width, lift: 2.5 * pt, shift: 7 * pt });
  writeValue(page, fonts.bold, boxes[names[3]], values.certificateId, scale, baselines[3],
    { size: size(names[3], 7) * 1.2, maxWidth: areas[3].width, lift: -2 * pt });
  return true;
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
  const text = {
    studentName: printable(fonts.regular, values.studentName),
    courseTitle: printable(fonts.regular, values.courseTitle),
    date: printable(fonts.regular, values.date),
    certificateId,
  };
  if (!text.studentName) throw new Error('The name on this certificate is not in English letters. Please change the name in your profile to English letters and claim the certificate again.');
  const clean = fillCleanly(pdf, page, fonts, boxes, text, scale);
  if (!clean) {
    drawValue(page, fonts, boxes['{{Full_Name}}'], text.studentName, scale, { centerOnPage: true });
    drawValue(page, fonts, boxes['{{Course_Name}}'], text.courseTitle, scale, { centerOnPage: true });
    drawValue(page, fonts, boxes['{{Date}}'], text.date, scale);
    drawValue(page, fonts, boxes['{{Cert_ID}}'], certificateId, scale);
  }

  // {{QR_Code}} box in Manoj's template is wide but short, so fitting
  // inside it made a tiny unscannable QR. Anchor the square at the box
  // bottom and extend UPWARD into the empty space below the MSME logo,
  // capped so it cannot reach the logos/text above.
  const qrBox = boxes['{{QR_Code}}'];
  const bx = qrBox.x * scale.sx, bw = qrBox.width * scale.sx;
  const bh = qrBox.height * scale.sy;
  const by = page.getHeight() - qrBox.y * scale.sy - bh;
  // Cover only the placeholder glyphs (white background there).
  if (!clean) page.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: rgb(1, 1, 1) });
  const qrPng = await QRCode.toBuffer(verifyUrl(certificateId), {
    type: 'png', width: 480, margin: 1, color: { dark: '#0a1a3f', light: '#ffffff' },
  });
  const size = Math.min(bw, bh + page.getHeight() * 0.065, 76);
  const x = bx + (bw - size) / 2, y = by; // bottom-anchored, grows upward
  page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
  const inset = size * 0.04;
  const image = await pdf.embedPng(qrPng);
  page.drawImage(image, { x: x + inset, y: y + inset, width: size - inset * 2, height: size - inset * 2 });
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
// In-memory template cache (per warm serverless instance): Manoj reported
// certificate loading takes a few seconds — most of it is the Slides
// presentations.get + Drive export round-trips, repeated on every claim/
// preview. Cache geometry source + exported template PDF for 10 minutes
// (template edits show up within the TTL) and dedupe concurrent loads.
const TEMPLATE_CACHE_TTL_MS = 10 * 60 * 1000;
let templateCache = null; // { templateId, expiresAt, presentation, exported }
let templateLoad = null; // in-flight promise for the same templateId

async function loadTemplate(templateId) {
  if (templateCache && templateCache.templateId === templateId
    && Date.now() < templateCache.expiresAt) {
    return templateCache;
  }
  if (templateLoad && templateLoad.templateId === templateId) return templateLoad.promise;
  const promise = (async () => {
    // Presentation geometry and PDF export are independent: fetch in parallel.
    const [presentation, exported] = await Promise.all([
      googleJson(`https://slides.googleapis.com/v1/presentations/${encodeURIComponent(templateId)}`),
      googleFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(templateId)}/export?mimeType=application%2Fpdf`
      ).then(async (res) => new Uint8Array(await res.arrayBuffer())),
    ]);
    templateCache = {
      templateId, presentation, exported,
      expiresAt: Date.now() + TEMPLATE_CACHE_TTL_MS,
    };
    return templateCache;
  })();
  templateLoad = { templateId, promise };
  try {
    return await promise;
  } finally {
    if (templateLoad && templateLoad.promise === promise) templateLoad = null;
  }
}

// Generated-PDF cache: repeat claim/preview/download of the same
// certificate returns the same bytes instead of re-running overlay+QR.
const pdfCache = new Map(); // key -> { expiresAt, result }
const PDF_CACHE_MAX = 20;

async function generateSlidesCertificate({ studentName, courseTitle, date, certificateId }) {
  const templateId = process.env.GOOGLE_CERTIFICATE_TEMPLATE_ID || DEFAULT_TEMPLATE_ID;
  const folderId = process.env.GOOGLE_CERTIFICATE_FOLDER_ID || DEFAULT_FOLDER_ID;
  const cacheKey = [templateId, certificateId, studentName, courseTitle, date].join('|');
  const hit = pdfCache.get(cacheKey);
  if (hit && Date.now() < hit.expiresAt) return hit.result;

  const { presentation, exported } = await loadTemplate(templateId);
  const boxes = findPlaceholders(presentation);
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
  const result = { pdfBytes, credentialSource: credentialSource(), ...drive };
  // Cache only when no Drive save is pending retry (upload disabled or ok).
  if (!drive.driveError) {
    if (pdfCache.size >= PDF_CACHE_MAX) pdfCache.delete(pdfCache.keys().next().value);
    pdfCache.set(cacheKey, { expiresAt: Date.now() + TEMPLATE_CACHE_TTL_MS, result });
  }
  return result;
}

/** Download a previously saved certificate PDF from Drive. */
async function downloadDrivePdf(driveFileId) {
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`
  );
  return new Uint8Array(await res.arrayBuffer());
}

export { generateSlidesCertificate, downloadDrivePdf, credentialSource, findPlaceholders, overlayCertificate };
