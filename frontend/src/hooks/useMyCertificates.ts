import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { certificateApi } from '@/services/certificateApi';
import { CertificateService, type Certificate } from '@/services/achievementService';
import { resolveCourseSlug } from '@/services/courseService';
import { coursesWithoutCertificate } from '@/utils/certificates';

interface CompletedCourse { id: string | number; slug?: string; title: string; modules?: unknown[]; duration?: string }

export interface PendingCertificate {
  courseId: string;
  courseTitle: string;
  /** Empty while the certificate is being prepared. */
  error: string;
}

const store = new CertificateService();

/**
 * The signed-in student's certificates, read from the server. A completed
 * course that has none yet gets it issued here, so finishing a course is
 * enough for the certificate to show up on the dashboard.
 */
export function useMyCertificates(user: any, completedCourses: CompletedCourse[], studentName: string) {
  const uid: string = user?.uid || '';
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [listError, setListError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const tried = useRef(new Set<string>());
  const currentUid = useRef(uid);
  currentUid.current = uid;

  useEffect(() => {
    let active = true;
    tried.current = new Set();
    setFailures({});
    setListError('');
    setLoaded(false);
    // Show what this browser already knows while the server answers.
    setCertificates(uid ? store.getCertificates(uid) : []);
    if (!uid) return;
    certificateApi.list(user).then((list) => {
      if (!active) return;
      list.forEach((c) => store.saveExternalCertificate(uid, c));
      setCertificates(list);
      setLoaded(true);
    }).catch((e) => {
      if (active) setListError(e?.message || 'Certificates could not be loaded.');
    });
    return () => { active = false; };
    // The user object is replaced on every profile sync; its uid is what counts.
  }, [uid, reload]);

  const missing = useMemo(
    () => (loaded ? coursesWithoutCertificate(completedCourses, certificates, resolveCourseSlug) : []),
    [loaded, completedCourses, certificates],
  );
  const missingKey = missing.map((c) => String(c.id)).join('|');

  useEffect(() => {
    let active = true;
    const todo = missing.filter((c) => !tried.current.has(String(c.id)));
    (async () => {
      for (const course of todo) {
        const courseId = String(course.id);
        if (!active || tried.current.has(courseId)) continue;
        tried.current.add(courseId);
        try {
          const cert = await certificateApi.issue(user, {
            courseId,
            courseTitle: course.title,
            studentName,
            modulesCount: course.modules?.length || undefined,
            courseDuration: course.duration || undefined,
          });
          store.saveExternalCertificate(uid, cert);
          if (currentUid.current !== uid) return;
          setCertificates((prev) => [cert, ...prev.filter((c) => c.id !== cert.id)]);
        } catch (e: any) {
          if (currentUid.current !== uid) return;
          setFailures((prev) => ({ ...prev, [courseId]: e?.message || 'Certificate could not be generated.' }));
        }
      }
    })();
    return () => { active = false; };
  }, [missingKey, uid, failures]);

  const retry = useCallback((courseId: string) => {
    tried.current.delete(courseId);
    setFailures((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== courseId)));
  }, []);

  const pending: PendingCertificate[] = missing.map((c) => ({
    courseId: String(c.id), courseTitle: c.title, error: failures[String(c.id)] || '',
  }));
  const loading = Boolean(uid) && !loaded && !listError;
  return { certificates, pending, loading, listError, retry, refresh: () => setReload((n) => n + 1) };
}
