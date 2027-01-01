/** Calls the certificate functions in frontend/api/certificates. */
import type { Certificate } from './achievementService';
import { toCertificate } from '../utils/certificates';

interface SignedInUser {
  email?: string | null;
  getIdToken?: (forceRefresh?: boolean) => Promise<string>;
}

export class CertificateApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'CertificateApiError';
    this.status = status;
    this.code = code;
  }
}

async function call(user: SignedInUser, path: string, init: RequestInit = {}): Promise<any> {
  const send = async (fresh: boolean) => {
    const token = await user.getIdToken?.(fresh);
    if (!token) throw new CertificateApiError('Please sign in again to see your certificates.', 401);
    return fetch(`/api/certificates/${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
  };
  let res: Response;
  try {
    res = await send(false);
    if (res.status === 401) res = await send(true);
  } catch (e) {
    if (e instanceof CertificateApiError) throw e;
    throw new CertificateApiError('Could not reach the server. Please check your internet connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new CertificateApiError(
      data?.error || 'The certificate service is not available right now. Please try again in a minute.',
      res.ok ? 502 : res.status,
      data?.code,
    );
  }
  return data;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const certificateApi = {
  async list(user: SignedInUser): Promise<Certificate[]> {
    const data = await call(user, `student/${encodeURIComponent(user.email || '')}`);
    return (Array.isArray(data.data) ? data.data : []).map(toCertificate).filter(Boolean) as Certificate[];
  },

  /** Issue (or fetch the already issued) certificate of a completed course. */
  async issue(
    user: SignedInUser,
    course: { courseId: string; courseTitle: string; studentName?: string; modulesCount?: number; courseDuration?: string },
  ): Promise<Certificate> {
    const body = JSON.stringify(course);
    for (let attempt = 0; ; attempt += 1) {
      try {
        const data = await call(user, 'complete-and-deliver', { method: 'POST', body });
        const cert = toCertificate({ ...data, courseId: course.courseId });
        if (!cert) throw new CertificateApiError('The server did not return a certificate. Please try again.', 502);
        return cert;
      } catch (e) {
        // The last lesson may still be on its way to the server.
        if (!(e instanceof CertificateApiError) || e.code !== 'not_complete' || attempt >= 2) throw e;
        await wait(3000);
      }
    }
  },
};

/** Download the official PDF and save it on the student's device. */
export async function downloadCertificatePdf(user: SignedInUser | null, certificateId: string): Promise<void> {
  const token = await user?.getIdToken?.();
  const res = await fetch(`/api/certificates/download?certificateId=${encodeURIComponent(certificateId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Certificate PDF download failed. Please try again.');
  }
  const url = URL.createObjectURL(new Blob([await res.blob()], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `KaizenQ-Certificate-${certificateId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download on Android Chrome.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
