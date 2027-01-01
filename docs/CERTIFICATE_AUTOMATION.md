# KaizenQ Certificate Automation

One master template for every course. When a student's enrollment progress
reaches 100% in Firestore, the server issues a certificate automatically:
unique ID `KQ-YYYY-XXXX`, PDF with KaizenQ + Shaivika Groups logos and
Bhanu's signature, QR verification at
`https://kaizenq.in/verify-certificate/<id>`, dashboard download, and email
delivery when Resend is configured. Issuance is idempotent — one certificate
per student + course, repeat calls return the same ID.

## How it works

1. `courseService.saveCourseCheckpoint` mirrors progress to the student's
   Firestore `enrollments` doc (`progress`, `completed`, subtopics).
   localStorage remains the offline cache/fallback.
2. Dashboard calls `POST /api/certificates/complete-and-deliver`
   (same-origin Vercel serverless function) with the Firebase ID token.
3. Server verifies the token (Firebase Admin), confirms the enrollment is
   100% complete in Firestore, then creates `certificates/{uid}_{courseId}`
   with the next ID from `counters/certificates_{year}` in one transaction.
4. `GET /api/certificates/download?certificateId=...` (owner/admin token)
   regenerates the PDF from the master template — no storage cost.
5. `GET /api/certificates/student/:email` lists the student's certificates.
6. Email via Resend free tier when `RESEND_API_KEY` is set; skipped otherwise.

## Environment variables (Vercel → Project → Settings → Environment Variables)

Required for issuance:
- `FIREBASE_SERVICE_ACCOUNT_JSON` — full service-account JSON for the
  Kaizen Q Firebase project (kaizenq-9f2a1), from Firebase Console →
  Project settings → Service accounts → Generate new private key.
  Paste the whole JSON as the value. Never commit it to GitHub.
  (Alternative split vars: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  `FIREBASE_PRIVATE_KEY`.)

Optional for email delivery:
- `RESEND_API_KEY` — free tier key from resend.com.
- `CERTIFICATE_FROM_EMAIL` — e.g. `KaizenQ <certificates@kaizenq.in>`
  (domain must be verified in Resend; without it the Resend onboarding
  sender is used and only delivers to the Resend account owner).

## Firestore rules

Deploy the updated `firestore.rules` (adds `counters` admin/server-only).
Certificates stay publicly readable for QR verification; creation remains
admin/server-only (Admin SDK bypasses rules). Students can update only their
own enrollment progress fields.

## Template and dashboard

- The PDF is made from the Google Slides template: the text of
  `{{Full_Name}}`, `{{Course_Name}}`, `{{Date}}`, `{{Cert_ID}}` and
  `{{QR_Code}}` is removed from the export and the values are written in the
  same place. Keep each placeholder alone in its own text box.
- The name must be in English letters (the PDF fonts are Latin only). Other
  names get a message asking the student to change the profile name; no
  certificate ID is used up.
- The dashboard reads certificates from the server and issues one for every
  finished course that has none. The browser never makes up an ID.

## Test

`node --test tests/certificates.test.mjs` and `node tests/certificate.test.js` — ID format, verify URL, PDF generation
(sample + long names). Requires `pdf-lib` and `qrcode` installed.
