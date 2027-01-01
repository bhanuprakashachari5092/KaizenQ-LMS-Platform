/**
 * Takes the {{Placeholder}} text out of the PDF that Google Slides exports,
 * so the real values can be written onto the untouched template artwork.
 * Painting boxes over the placeholders damaged the course bar, the name and
 * date lines and the certificate-ID frame.
 */
import { PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

/** Split a content stream into tokens with their byte range. */
function* tokens(b) {
  let i = 0;
  while (i < b.length) {
    if (WS.has(b[i])) { i += 1; continue; }
    const start = i;
    const c = b[i];
    if (c === 0x25) { // % comment
      while (i < b.length && b[i] !== 10 && b[i] !== 13) i += 1;
      continue;
    }
    if (c === 0x28) { // ( string )
      let depth = 0;
      do {
        if (b[i] === 0x5c) i += 1;
        else if (b[i] === 0x28) depth += 1;
        else if (b[i] === 0x29) depth -= 1;
        i += 1;
      } while (depth > 0 && i < b.length);
      yield { start, end: i, text: '', string: i - start > 2 };
      continue;
    }
    if (c === 0x3c && b[i + 1] !== 0x3c) { // <hex string>
      while (i < b.length && b[i] !== 0x3e) i += 1;
      i += 1;
      yield { start, end: i, text: '', string: i - start > 2 };
      continue;
    }
    i += 1;
    if (c === 0x2f || !DELIM.has(c)) while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i += 1;
    yield { start, end: i, text: String.fromCharCode(...b.subarray(start, i)) };
  }
}

/** Every text block (BT..ET) with the page position where it starts. */
function textBlocks(bytes) {
  const blocks = [];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let args = [];
  let block = null;
  for (const t of tokens(bytes)) {
    if (t.text === '' || /^[-+.\d/[\]<>]/.test(t.text)) {
      if (t.string && block) block.hasText = true;
      args.push(t.text);
      continue;
    }
    const n = args.map(Number);
    if (t.text === 'BI') throw new Error('inline images are not supported');
    if (t.text === 'q') stack.push(ctm);
    else if (t.text === 'Q') ctm = stack.pop() || ctm;
    else if (t.text === 'cm') ctm = multiply(n.slice(-6), ctm);
    else if (t.text === 'BT') block = { start: t.start, tm: [1, 0, 0, 1, 0, 0], hasText: false };
    else if (t.text === 'Tm' && block && !block.hasText) block.tm = n.slice(-6);
    else if (t.text === 'Td' && block && !block.hasText) block.tm = multiply([1, 0, 0, 1, ...n.slice(-2)], block.tm);
    else if (t.text === 'ET' && block) {
      const m = multiply(block.tm, ctm);
      blocks.push({ start: block.start, end: t.end, hasText: block.hasText, x: m[4], y: m[5] });
      block = null;
    }
    args = [];
  }
  return blocks;
}

/**
 * Remove the text that starts inside each area ({ x, y, width, height } in
 * page points, origin bottom-left). Returns one baseline per area, or null,
 * with the page unchanged, when any area holds no text to remove.
 */
export function removeTextInAreas(pdf, page, areas) {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray
    ? contents.asArray().map((ref) => pdf.context.lookup(ref))
    : [contents];
  if (!streams.length || !streams.every((s) => s instanceof PDFRawStream)) return null;
  // Streams of one page are one program: join them with a line break.
  const bytes = Uint8Array.from(Buffer.concat(
    streams.flatMap((s) => [Buffer.from(decodePDFRawStream(s).decode()), Buffer.from('\n')])
  ));

  const blocks = textBlocks(bytes).filter((b) => b.hasText);
  const slack = 2;
  const baselines = [];
  for (const a of areas) {
    const hits = blocks.filter((b) => b.x >= a.x - slack && b.x <= a.x + a.width + slack
      && b.y >= a.y - slack && b.y <= a.y + a.height + slack);
    if (!hits.length) return null;
    baselines.push(hits[0].y);
    hits.forEach((b) => bytes.fill(32, b.start, b.end));
  }
  const ref = pdf.context.register(pdf.context.flateStream(bytes));
  page.node.set(pdf.context.obj('Contents'), ref);
  return baselines;
}
