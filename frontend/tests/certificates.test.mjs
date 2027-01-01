import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { certificatesOf, indiaDate, pickStudentName } from '../api/_lib/certificateRecords.js';
import { removeTextInAreas } from '../api/_lib/pdfPlaceholders.js';
import { overlayCertificate } from '../api/_lib/googleSlidesCertificate.js';
import { createHandler } from '../api/certificates/complete-and-deliver.js';
import { coursesWithoutCertificate, toCertificate } from '../src/utils/certificates.ts';

function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed));
  const snap = (path) => ({ id: path.slice(path.indexOf('/') + 1), exists: data.has(path), data: () => structuredClone(data.get(path)) });
  const ref = (path) => ({
    get: async () => snap(path),
    set: async (v, o) => { data.set(path, o?.merge ? { ...data.get(path), ...v } : v); },
  });
  return {
    data,
    collection: (name) => ({
      doc: (id) => ref(`${name}/${id}`),
      where: (f, _op, v) => ({
        get: async () => ({ docs: [...data.keys()].filter((k) => k.startsWith(`${name}/`) && data.get(k)[f] === v).map(snap) }),
      }),
    }),
    runTransaction: (fn) => fn({ get: (r) => r.get(), set: (r, v, o) => r.set(v, o) }),
  };
}

const PROFILE = { 'profiles/u1': { name: 'Asha Rao', role: 'student' } };
const ENROLLED = { 'enrollments/u1_vlsi-design': { user_id: 'u1', course_id: 'vlsi-design', course_slug: 'vlsi-design', course_title: 'VLSI Design', progress: 100 } };

async function claim(db, courseId, { token = { uid: 'u1', email: 'a@x.test' }, body = {}, generate } = {}) {
  const made = [];
  const handler = createHandler({
    getAdmin: () => ({ firestore: () => db }),
    verifyBearerToken: async () => token,
    sendCertificateEmail: async () => ({ sent: false }),
    generateSlidesCertificate: generate || (async (v) => { made.push(v); return { pdfBytes: new Uint8Array([1]) }; }),
  });
  const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
  await handler({ method: 'POST', headers: {}, body: { courseId, ...body } }, res);
  return { ...res, made };
}
const certs = (db) => [...db.data.keys()].filter((k) => k.startsWith('certificates/'));

test('a finished course puts the student, course, date and ID on the certificate', async () => {
  const db = fakeDb({ ...PROFILE, ...ENROLLED });
  const res = await claim(db, 'vlsi-design', { body: { studentName: 'Somebody Else' } });
  assert.equal(res.code, 200);
  assert.deepEqual(res.made, [{
    studentName: 'Asha Rao', courseTitle: 'VLSI Design', date: indiaDate(new Date()), certificateId: res.body.certificateId,
  }]);
  assert.match(res.body.certificateId, /^KQ-\d{4}-0001$/);
  const again = await claim(db, 'vlsi-design');
  assert.equal(again.body.certificateId, res.body.certificateId);
  assert.equal(certs(db).length, 1);
});

test('the same course under its id and its slug gets one certificate', async () => {
  const db = fakeDb({ ...PROFILE, 'enrollments/u1_abc123': { user_id: 'u1', course_id: 'abc123', course_slug: 'my-course', course_title: 'My course', progress: 100 } });
  const a = await claim(db, 'abc123');
  const b = await claim(db, 'my-course');
  assert.equal(a.code, 200);
  assert.equal(b.body.certificateId, a.body.certificateId);
  assert.equal(certs(db).length, 1);
});

test('an unfinished course gets no certificate; one finished progress row is enough', async () => {
  const enrolled = { 'enrollments/u1_abc': { user_id: 'u1', course_id: 'abc', course_slug: 'abc-slug', progress: 40 } };
  const db = fakeDb({ ...PROFILE, ...enrolled, 'learning_progress/u1_abc': { user_id: 'u1', course_id: 'abc', progress: 40 } });
  const no = await claim(db, 'abc', { body: { completionPercentage: 100 } });
  assert.equal(no.code, 403);
  assert.equal(no.body.code, 'not_complete');
  assert.equal(certs(db).length, 0);
  db.data.set('learning_progress/u1_abc-slug', { user_id: 'u1', course_slug: 'abc-slug', progress: 100 });
  assert.equal((await claim(db, 'abc')).code, 200);
});

test('a name the template cannot print is asked for before an ID is used', async () => {
  const db = fakeDb({ 'profiles/u1': { name: 'బాను' }, ...ENROLLED });
  const res = await claim(db, 'vlsi-design');
  assert.equal(res.code, 422);
  assert.equal(res.body.code, 'name_required');
  assert.equal(certs(db).length, 0);
  assert.ok(!db.data.has(`counters/certificates_${new Date().getFullYear()}`));
  db.data.set('profiles/u1', { name: 'Banu' });
  assert.equal((await claim(db, 'vlsi-design')).body.studentName, 'Banu');
});

test('a template failure keeps the ID and is reported', async () => {
  const db = fakeDb({ ...PROFILE, ...ENROLLED });
  const res = await claim(db, 'vlsi-design', { generate: async () => { throw new Error('template down'); } });
  assert.equal(res.code, 200);
  assert.equal(res.body.templateError, 'template down');
  assert.equal(certs(db).length, 1);
});

test('names, dates and listing', async () => {
  assert.equal(pickStudentName('Student User', ' ', 'తెలుగు', 'José  Díaz'), 'José Díaz');
  assert.equal(pickStudentName('Learner', '123'), '');
  assert.equal(indiaDate(new Date('2026-12-31T20:00:00Z')), '01-01-2027');
  const db = fakeDb({
    'certificates/a': { certificateId: 'KQ-2026-0001', user_id: 'u1', studentEmail: 'Old@x.test', issueDate: '2026-01-01' },
    'certificates/b': { certificateId: 'KQ-2026-0002', studentEmail: 'a@x.test', issueDate: '2026-02-01' },
    'certificates/c': { certificateId: 'KQ-2026-0003', user_id: 'u2', studentEmail: 'a@x.test', issueDate: '2026-03-01' },
  });
  const rows = await certificatesOf(db, { uid: 'u1', emails: ['a@x.test'] });
  assert.deepEqual(rows.map((r) => r.certificateId), ['KQ-2026-0002', 'KQ-2026-0001']);
});

test('the dashboard asks only for certificates that are missing', () => {
  const canonical = (v) => ({ dbms: 'database-management-system' }[v] || v);
  const have = [toCertificate({ certificateId: 'KQ-2026-0001', courseId: 'dbms', courseTitle: 'DBMS' })];
  const done = [{ id: 'x1', slug: 'database-management-system', title: 'Databases' }, { id: 'x2', slug: 'aws', title: 'AWS' }];
  assert.deepEqual(coursesWithoutCertificate(done, have, canonical).map((c) => c.id), ['x2']);
  assert.equal(toCertificate({ certificateId: 'SAI-12AB' }), null);
});

/** A 720x405 page like the Slides export, with one text per placeholder. */
async function template({ label = '' } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([720, 405]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const places = { '{{Full_Name}}': [230, 250], '{{Course_Name}}': [150, 180], '{{Date}}': [200, 30], '{{Cert_ID}}': [580, 345], '{{QR_Code}}': [400, 15] };
  const pageElements = Object.entries(places).map(([ph, [x, y]]) => {
    page.drawText(ph, { x: x + 5, y: y + 8, size: 10, font });
    return {
      size: { width: { magnitude: 100 * 12700 }, height: { magnitude: 30 * 12700 } },
      transform: { scaleX: 1, scaleY: 1, translateX: x * 12700, translateY: (405 - y - 30) * 12700 },
      shape: { text: { textElements: [{ textRun: { content: `${ph === '{{Date}}' ? label : ''}${ph}\n`, style: { fontSize: { magnitude: 10 } } } }] } },
    };
  });
  page.drawText('Keep me (really)', { x: 20, y: 200, size: 10, font });
  const bytes = await pdf.save();
  return { bytes, presentation: { pageSize: { width: { magnitude: 720 * 12700 }, height: { magnitude: 405 * 12700 } }, slides: [{ pageElements }] } };
}
const hex = (s) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();
async function pageProgram(bytes) {
  const pdf = await PDFDocument.load(bytes);
  const c = pdf.getPage(0).node.Contents();
  const list = c instanceof PDFRawStream ? [c] : c.asArray().map((r) => pdf.context.lookup(r));
  return list.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join('\n');
}

test('placeholder text is removed, other text stays, nothing is painted over', async () => {
  const { findPlaceholders } = await import('../api/_lib/googleSlidesCertificate.js');
  const { bytes, presentation } = await template();
  const values = { studentName: 'Asha Rao', courseTitle: 'AI → Basics', date: '01-01-2027' };
  const program = await pageProgram(await overlayCertificate(bytes, presentation, findPlaceholders(presentation), values, 'KQ-2026-0001'));
  for (const gone of ['{{Full_Name}}', '{{Course_Name}}', '{{Date}}', '{{Cert_ID}}', '{{QR_Code}}']) assert.ok(!program.includes(hex(gone)), gone);
  for (const kept of ['Keep me (really)', 'Asha Rao', 'AI Basics', '01-01-2027', 'KQ-2026-0001']) assert.ok(program.includes(hex(kept)), kept);
});

test('a placeholder that shares its box with a label still works', async () => {
  const { findPlaceholders } = await import('../api/_lib/googleSlidesCertificate.js');
  const { bytes, presentation } = await template({ label: 'DATE\n' });
  const out = await overlayCertificate(bytes, presentation, findPlaceholders(presentation), { studentName: 'A', courseTitle: 'B', date: 'C' }, 'KQ-2026-0001');
  assert.ok((await pageProgram(out)).includes(hex('KQ-2026-0001')));
});

test('the page is left alone when a placeholder is not found in the PDF', async () => {
  const pdf = await PDFDocument.load((await template()).bytes);
  assert.equal(removeTextInAreas(pdf, pdf.getPage(0), [{ x: 0, y: 380, width: 5, height: 5 }]), null);
});
