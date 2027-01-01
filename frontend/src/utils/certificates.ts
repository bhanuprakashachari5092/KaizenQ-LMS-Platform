import type { Certificate } from '../services/achievementService';

/** Certificates are real only when the server issued them (KQ-2026-0001). */
export const isOfficialCertificateId = (id: unknown): boolean => /^KQ-\d{4}-\d{4,}$/.test(String(id ?? ''));

/** A certificate record from /api/certificates/* in the shape the UI uses. */
export function toCertificate(row: any): Certificate | null {
  const id = String(row?.certificateId || row?.verificationId || '');
  if (!isOfficialCertificateId(id)) return null;
  return {
    id,
    verificationId: id,
    courseId: String(row.courseId || ''),
    courseTitle: row.courseTitle || row.courseName || 'Course',
    studentName: row.studentName || '',
    studentId: row.studentId || row.user_id,
    instructorName: row.instructorName || 'KaizenQ',
    completionDate: row.completionDate || row.issueDate || '',
    courseDuration: row.courseDuration || undefined,
    modulesCount: row.modulesCount || undefined,
    googleDriveLink: row.pdfUrl || row.googleDriveLink || undefined,
    certificateSource: row.certificateSource || undefined,
    templateError: row.templateError || null,
  };
}

interface CourseRef { id: string | number; slug?: string; title?: string }

/** Completed courses that have no certificate yet, under any of their ids. */
export function coursesWithoutCertificate<T extends CourseRef>(
  completed: T[],
  certificates: Certificate[],
  canonical: (idOrSlug: string) => string,
): T[] {
  const key = (v: unknown) => canonical(String(v ?? '')).toLowerCase();
  const have = new Set(certificates.map((c) => key(c.courseId)));
  const titles = new Set(certificates.map((c) => c.courseTitle.trim().toLowerCase()));
  return completed.filter((c) => !have.has(key(c.id)) && !(c.slug && have.has(key(c.slug)))
    && !titles.has(String(c.title || '').trim().toLowerCase()));
}
