import React, { useEffect, useState } from 'react';
import { Award, Copy, Download, Share2, X, Check, ExternalLink, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import type { Certificate } from '../../services/achievementService';
import { useAuth } from '@/contexts/AuthContext';

interface CertificatePreviewModalProps {
  certificate: Certificate;
  onClose: () => void;
}

// Official certificates are issued only by the server (complete-and-deliver)
// with IDs like KQ-2026-0001. Legacy local placeholders (SAI-..., MOCK) are
// never presented as official credentials.
const OFFICIAL_ID = /^KQ-\d{4}-\d{4,}$/;

/** Parse DD-MM-YYYY (server), ISO, or long dates. Returns null if invalid. */
function parseCertDate(value?: string): Date | null {
  if (!value) return null;
  const dmy = String(value).trim().match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const CertificatePreviewModal: React.FC<CertificatePreviewModalProps> = ({
  certificate,
  onClose,
}) => {
  const { user, userProfile } = useAuth();
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // Preview = the ACTUAL server-generated PDF (Manoj's Google Slides
  // template), fetched inline. Never a hardcoded look-alike design.
  const [previewUrl, setPreviewUrl] = useState('');
  // Rendered first-page image: Android Chrome cannot display a PDF inside
  // an <iframe> (it shows a blank placeholder whose Open button does
  // nothing for blob URLs — Manoj, 30 Dec 2026), so the preview is an
  // image rendered from the actual issued PDF bytes with pdf.js.
  const [previewImage, setPreviewImage] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);

  const studentName =
    certificate.studentName ||
    userProfile?.fullName ||
    userProfile?.name ||
    user?.displayName ||
    'Student Learner';

  const courseTitleMap: Record<string, string> = {
    course_linux_101: 'Linux Systems & Administration Mastery',
    'linux-systems-administration-mastery': 'Linux Systems & Administration Mastery',
    'git-github-mastery': 'Git & GitHub Mastery',
    'kubernetes-complete-course-beginner-to-advanced': 'Kubernetes Complete Course',
    'react-js-complete-course': 'React JS Complete Course',
    'c-programming': 'Complete C Programming Mastery',
    'python-through-oops': 'Python Through OOPs',
    'java-through-oops': 'Java Through OOPs',
  };
  const courseTitle =
    certificate.courseTitle ||
    (certificate as any).courseName ||
    courseTitleMap[String(certificate.courseId || '').toLowerCase()] ||
    'Engineering & Systems Mastery';

  const verificationId = String(certificate.verificationId || (certificate as any).certificateId || '');
  const isOfficial = OFFICIAL_ID.test(verificationId);

  // Actual issued/completion date from the server record. Never invent one:
  // an unparseable stored date falls back to today only for official certs
  // whose record predates the completionDate field.
  const parsedDate = parseCertDate(certificate.completionDate);
  const issueYear = (parsedDate || new Date()).getFullYear();
  const issueMonth = (parsedDate || new Date()).getMonth() + 1;

  const verifyPath = `/verify-certificate/${encodeURIComponent(verificationId)}`;
  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${verifyPath}` : verifyPath;

  useEffect(() => {
    if (!isOfficial) return;
    let cancelled = false;
    let objectUrl = '';
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewImage('');
    setPreviewUrl('');
    (async () => {
      try {
        let token: string | null = null;
        if (user) { try { token = await user.getIdToken(); } catch {} }
        const res = await fetch(
          `/api/certificates/download?certificateId=${encodeURIComponent(verificationId)}&preview=1`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.templateError || data.error || 'Certificate preview could not be generated.');
        }
        const blob = await res.blob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const header = String.fromCharCode(...bytes.slice(0, 5));
        if (!bytes.length || header !== '%PDF-') {
          throw new Error('Certificate preview could not be generated.');
        }
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        if (!cancelled) setPreviewUrl(objectUrl);
        try {
          const pdfjs: any = await import('pdfjs-dist');
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url
          ).toString();
          const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
          const page = await pdf.getPage(1);
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(2.5, 1600 / base.width);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('canvas unavailable');
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (!cancelled) setPreviewImage(canvas.toDataURL('image/png'));
          await pdf.destroy();
        } catch {
          // Image render failed: desktop iframe / Open PDF still available.
          if (!cancelled) setPreviewImage('');
        }
      } catch (err: any) {
        if (!cancelled) setPreviewError(err?.message || 'Certificate preview could not be generated.');
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [isOfficial, verificationId, user, previewRetry]);

  const linkedInCertUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(
    courseTitle
  )}&organizationName=${encodeURIComponent('KaizenQ')}&issueYear=${issueYear}&issueMonth=${issueMonth}&certUrl=${encodeURIComponent(
    shareUrl
  )}&certId=${encodeURIComponent(verificationId)}`;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(verificationId);
      setCopied(true);
      toast.success('Certificate ID copied.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy.');
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Verification link copied to clipboard.');
    } catch {
      toast.error('Unable to copy link.');
    }
  };

  // Download the official Google Slides template PDF from the API (owner token).
  const handleDownloadPdf = async () => {
    if (!isOfficial || downloading) return;
    setDownloading(true);
    try {
      let token: string | null = null;
      if (user) {
        try { token = await user.getIdToken(); } catch {}
      }
      const res = await fetch(
        `/api/certificates/download?certificateId=${encodeURIComponent(verificationId)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.templateError || data.error || 'Download failed. Please try again.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `KaizenQ-Certificate-${verificationId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoking immediately can cancel the download/open on Android Chrome.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success('Certificate PDF downloaded.');
    } catch (err: any) {
      toast.error(err?.message || 'Download failed. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 max-w-5xl w-full shadow-lg space-y-4">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-950 dark:text-white">Official Course Certificate</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Issued to {studentName}{isOfficial ? ` • ${verificationId}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isOfficial && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            This is not an official certificate yet. Go back to the course and tap
            <strong> Claim Certificate</strong> — your official KaizenQ certificate
            with a KQ ID, QR verification and PDF download will be generated.
          </div>
        )}

        {/* Actual issued certificate: server-generated PDF from Manoj's
            Google Slides template. On failure show the real error — never
            a substitute design presented as the official certificate. */}
        {isOfficial && (certificate as any).templateError && !previewUrl && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
            <strong>Certificate template generation failed.</strong> Your certificate ID {verificationId} is
            registered and valid, but the PDF could not be generated from the official template yet.
            <span className="block mt-1 font-mono text-[11px] break-words">{String((certificate as any).templateError)}</span>
          </div>
        )}
        {isOfficial && (
          <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950" style={{ aspectRatio: '297 / 210' }}>
            {previewImage ? (
              <img src={previewImage} alt={`KaizenQ certificate ${verificationId} for ${studentName}`} className="absolute inset-0 w-full h-full object-contain bg-white" />
            ) : previewUrl ? (
              <iframe title={`KaizenQ certificate ${verificationId}`} src={previewUrl} className="absolute inset-0 w-full h-full" />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                {previewLoading ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">Generating your official certificate…</p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Certificate preview unavailable</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md break-words">{previewError || 'Please try again in a minute.'}</p>
                    <button type="button" onClick={() => setPreviewRetry((n) => n + 1)} className="px-3.5 py-2 rounded-lg bg-[#0a1a3f] text-white text-xs font-semibold cursor-pointer">
                      Retry
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyId}
              disabled={!isOfficial}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied ID' : 'Copy ID'}</span>
            </button>
            {isOfficial && (
              <Link
                to={verifyPath}
                onClick={onClose}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Verify Page</span>
              </Link>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOfficial && (
              <>
                <a
                  href={linkedInCertUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg bg-[#0A66C2] hover:bg-[#004182] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Add to LinkedIn</span>
                </a>
                <button
                  type="button"
                  onClick={handleShare}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </button>
              </>
            )}
            {isOfficial && previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open PDF</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!isOfficial || downloading}
              className="px-4 py-2 rounded-lg bg-[#0a1a3f] hover:bg-[#102a6e] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{downloading ? 'Downloading...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
