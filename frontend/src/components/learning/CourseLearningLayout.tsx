import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { isAdminUserEmail } from '@/utils/adminAuth';
import { courseService, clampProgressPercent, resolveCourseSlug } from '@/services/courseService';
import { AchievementService } from '@/services/achievementService';
import { enrollmentService } from '@/services/enrollmentService';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from 'sonner';

import { LearningTopBar } from './LearningTopBar';
import { LearningProgressBar } from './LearningProgressBar';
import { CourseSidebarOutline } from './CourseSidebarOutline';
import { StudentLessonRenderer } from './StudentLessonRenderer';

import type { ModuleData } from './ModuleAccordion';

import { CertificatePreviewModal } from '../courses/CertificatePreviewModal';
import { CertificateService } from '@/services/achievementService';
import { CourseActionConfirmModal } from '../courses/CourseActionConfirmModal';
import { ExitCourseConfirmationDialog } from './ExitCourseConfirmationDialog';
import { useCourseExitGuard } from '@/hooks/useCourseExitGuard';
import { AssessmentQuiz } from './AssessmentQuiz';
import { buildModuleAssessment } from '@/services/assessmentQuestions';

const AITutorDrawer = lazy(async () => {
  try {
    const m = await import('./AITutorDrawer');
    try { sessionStorage.removeItem('chunk_failed_AITutorDrawer'); } catch {}
    return { default: m.AITutorDrawer };
  } catch (error: any) {
    const isChunkError =
      error?.message?.includes('Failed to fetch dynamically imported module') ||
      error?.message?.includes('Importing a module script failed');
    if (isChunkError) {
      try {
        if (!sessionStorage.getItem('chunk_failed_AITutorDrawer')) {
          sessionStorage.setItem('chunk_failed_AITutorDrawer', 'true');
          window.location.reload();
          return { default: () => null };
        }
      } catch {}
    }
    throw error;
  }
});

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Calculate estimated reading duration from content */
function calculateEstimatedDuration(content: string): string {
  if (!content) return '5 mins';
  const cleaned = content
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/[#*`!\[\]()>-]/g, ' ');
  const words = cleaned.trim().split(/\s+/).filter((w) => w.length > 0).length;
  const minutes = Math.max(3, Math.ceil(words / 180));
  return `${minutes} min read`;
}

// ─── Component Props ────────────────────────────────────────────────────────

interface CourseLearningLayoutProps {
  courseId: string | number;
  courseSlug?: string;
  courseTitle: string;
  modules: ModuleData[];
  onBackToCourse?: () => void;
  onBackToCourseDetails?: () => void;
  userAvatar?: string;
  userName?: string;
  isEnrolled?: boolean;
  onEnroll?: () => void;
}

/**
 * CourseLearningLayout — Top-level distraction-free learning environment for KaizenQ.
 * Features:
 * - Hierarchical traversal across Modules -> Topics -> Learning Units
 * - Database-backed progress synchronization with offline/local caching
 * - Clean structured reading view
 */
export const CourseLearningLayout: React.FC<CourseLearningLayoutProps> = ({
  courseId,
  courseSlug,
  courseTitle,
  modules,
  onBackToCourse,
  onBackToCourseDetails,
  userAvatar: propAvatar,
  userName: propName,
}) => {
  const { user, userProfile } = useAuth();
  const { theme } = useTheme();
  const isNightMode = theme === 'dark';
  const containerRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  const isAdmin = userProfile?.role === 'admin';
  const studentUid = user?.uid || userProfile?.uid || 'default_student';
  const userAvatar = propAvatar || userProfile?.photoURL || user?.photoURL || undefined;
  const userName = propName && propName !== 'Student' && propName !== 'Student User'
    ? propName
    : ((userProfile?.name && userProfile.name !== 'Student User' ? userProfile.name : '') || userProfile?.fullName || user?.displayName || userProfile?.githubUsername || (user?.email ? user.email.split('@')[0] : 'Learner'));

  const handleBackToOverview = useCallback(() => {
    if (onBackToCourseDetails) {
      onBackToCourseDetails();
    } else if (onBackToCourse) {
      onBackToCourse();
    } else {
      window.location.href = `/courses/${courseId}`;
    }
  }, [onBackToCourseDetails, onBackToCourse, courseId]);

  const {
    isExitDialogOpen,
    isProcessing: isExitProcessing,
    requestExit: handleRequestExitCourse,
    confirmExit: handleConfirmExitCourse,
    cancelExit: handleCancelExitCourse,
  } = useCourseExitGuard({
    onExit: handleBackToOverview,
    enabled: true,
  });

  // ── Defensive Access Check ────────────────────────────────────────────────
  useEffect(() => {
    if (isAdmin || userProfile?.role === 'instructor' || isAdminUserEmail(user?.email)) {
      return;
    }

    if (!user?.uid || studentUid === 'default_student') {
      toast.error('🔒 Please sign in and enroll to access the course classroom.');
      handleBackToOverview();
      return;
    }

    enrollmentService.checkCourseEnrollment(String(courseId), studentUid)
      .then((res) => {
        // Only leave on a verified not-enrolled answer. A network/backend
        // hiccup right after checkout must not unenroll or kick the student.
        if (!res.isEnrolled && res.serverVerified) {
          toast.error('🔒 Please enroll to access the course classroom.');
          handleBackToOverview();
        }
      })
      .catch(() => { /* keep the student in the player on check failure */ });
  }, [courseId, studentUid, user?.uid, user?.email, isAdmin, userProfile?.role, handleBackToOverview]);

  // ── Flatten all units/lessons hierarchically across modules and topics ────
  const allLessons = useMemo(() => {
    const units: Array<any> = [];
    const seenUnitIds = new Set<string>();

    const addUnit = (item: any) => {
      if (!item) return;
      const uId = String(item.id || `unit-${units.length + 1}`);
      if (seenUnitIds.has(uId)) return;
      seenUnitIds.add(uId);
      units.push(item);
    };

    (modules || []).filter(Boolean).forEach((mod: any) => {
      if (mod.topics && Array.isArray(mod.topics) && mod.topics.length > 0) {
        mod.topics.filter(Boolean).forEach((top: any) => {
          const rawUnits = top.learningUnits || top.units || top.lessons;
          if (rawUnits && Array.isArray(rawUnits) && rawUnits.length > 0) {
            rawUnits.filter(Boolean).forEach((u: any) => {
              if (!u.isDraft || isAdmin) {
                addUnit({
                  ...u,
                  id: u.id,
                  title: u.title || 'Untitled Unit',
                  description: u.description || '',
                  topicTitle: top.title,
                  topicId: top.id,
                  moduleTitle: mod.title,
                  moduleId: mod.id,
                  learningObjectives: u.learningObjectives,
                  readingContent: u.readingContent || u.conceptTheory || u.content || u.description || '',
                  conceptTheory: u.readingContent || u.conceptTheory || u.content || u.description || '',
                  codeExamples: u.codeExamples,
                  keyPoints: u.keyPoints,
                  practiceQuestions: u.practiceQuestions,
                  resourceLinks: u.resourceLinks || u.resources,
                  topicImageUrl: u.topicImageUrl || top.topicImageUrl || mod.topicImageUrl || null,
                  themeColor: u.themeColor || top.themeColor || mod.themeColor || null,
                  themeIcon: u.themeIcon || top.themeIcon || mod.themeIcon || null,
                });
              }
            });
          }
        });
      } else if (mod.lessons && Array.isArray(mod.lessons) && mod.lessons.length > 0) {
        mod.lessons.filter(Boolean).forEach((l: any) => {
          if (!l.isDraft || isAdmin) {
            addUnit({
              ...l,
              id: l.id,
              title: l.title || 'Untitled Lesson',
              description: l.description || '',
              moduleTitle: mod.title,
              moduleId: mod.id,
              learningObjectives: l.learningObjectives,
              readingContent: l.readingContent || l.conceptTheory || l.content || l.description || '',
              conceptTheory: l.readingContent || l.conceptTheory || l.content || l.description || '',
              codeExamples: l.codeExamples,
              keyPoints: l.keyPoints,
              practiceQuestions: l.practiceQuestions,
              resourceLinks: l.resourceLinks || l.resources,
              topicImageUrl: l.topicImageUrl || mod.topicImageUrl || null,
              themeColor: l.themeColor || mod.themeColor || null,
              themeIcon: l.themeIcon || mod.themeIcon || null,
            });
          }
        });
      }
    });
    return units;
  }, [modules, isAdmin]);

  // ── Completion state ───────────────────────────────────────────────────
  // Completed lessons are per-student: the old unscoped key leaked one
  // student's progress to the next student on the same device. Legacy key
  // is read once as a migration fallback, writes go to the scoped key.
  // One canonical progress key (slug) everywhere; legacy id-keyed records
  // are union-read so existing students keep their progress.
  const progressCourseKey = resolveCourseSlug(String(courseSlug || courseId));
  const aliasKeys = [...new Set([progressCourseKey, String(courseId), String(courseSlug || '')].filter(Boolean))];
  const completedKey = `shaivika_completed_${studentUid}_${progressCourseKey}`;
  const lastActiveKey = `shaivika_last_active_${studentUid}_${progressCourseKey}`;
  const readCompletedLocal = (): (string | number)[] => {
    const merged = new Map<string, string | number>();
    try {
      for (const k of aliasKeys) {
        for (const key of [`shaivika_completed_${studentUid}_${k}`, `shaivika_completed_${k}`]) {
          const saved = localStorage.getItem(key);
          const parsed = saved ? JSON.parse(saved) : [];
          if (Array.isArray(parsed)) parsed.forEach((id: any) => merged.set(String(id), id));
        }
      }
    } catch {}
    return [...merged.values()];
  };
  const [completedLessonIds, setCompletedLessonIds] = useState<(string | number)[]>(readCompletedLocal);
  // Persist effects stay off until remote progress has loaded, otherwise
  // the mount-time (possibly empty, new-device) state overwrites 50% -> 0%.
  const [isProgressLoaded, setIsProgressLoaded] = useState(false);

  // ── Sync progress from backend API and Firestore on load ───────────────
  useEffect(() => {
    let isMounted = true;

    async function loadProgress() {
      if (!courseId) return;
      // Union every source (local + backend + Firestore): progress only
      // moves forward, a stale source must never erase completed lessons.
      const merged = new Map<string, string | number>();
      const addAll = (ids: unknown) => {
        if (Array.isArray(ids)) ids.forEach((id) => merged.set(String(id), id as any));
      };
      addAll(readCompletedLocal());
      let resumeLessonId: string | null = null;

      // Backend progress endpoint (best-effort; may not be deployed)
      try {
        const apiBase = import.meta.env.VITE_API_URL || '/api';
        let token: string | null = null;
        if (user) {
          try { token = await user.getIdToken(); } catch {}
        }
        if (!token) {
          try { token = localStorage.getItem('shaivika_auth_token') || localStorage.getItem('token'); } catch {}
        }
        const res = await fetch(`${apiBase}/enrollments/${courseId}/progress`, {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'x-user-id': studentUid,
          },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.completedLessons)) {
            addAll(data.completedLessons);
            if (data.lastLessonId) resumeLessonId = String(data.lastLessonId);
          }
        }
      } catch (err) {
        console.warn('[CourseLearningLayout] Backend progress fetch notice:', err);
      }

      // Firestore: learning_progress + enrollment checkpoint (new device)
      try {
        if (db && studentUid && studentUid !== 'default_student') {
          for (const k of aliasKeys) {
            const snap = await getDoc(doc(db, 'learning_progress', `${studentUid}_${k}`));
            const data = snap.exists() ? (snap.data() as any) : null;
            if (data) {
              addAll(data.completed_lessons);
              if (data.last_lesson_id) resumeLessonId = String(data.last_lesson_id);
            }
          }
        }
      } catch (err) {
        console.warn('[CourseLearningLayout] Firestore progress fetch notice:', err);
      }
      try {
        const checkpoint = await courseService.hydrateCourseCheckpointFromFirestore(
          progressCourseKey, studentUid
        );
        if (checkpoint) {
          addAll(checkpoint.completedSubtopics);
          if (!resumeLessonId && checkpoint.lastLessonId) {
            resumeLessonId = String(checkpoint.lastLessonId);
          }
        }
      } catch {}

      if (!isMounted) return;
      const mergedIds = [...merged.values()];
      setCompletedLessonIds(mergedIds);
      try { localStorage.setItem(completedKey, JSON.stringify(mergedIds)); } catch {}

      // Resume where the student left off: saved lesson first, else the
      // first uncompleted lesson (50% done -> lesson after the halfway
      // point, not lesson 1). An explicit ?lesson= link still wins.
      try {
        const lessonParam = new URLSearchParams(window.location.search).get('lesson');
        if (!lessonParam && allLessons.length > 0) {
          const savedLesson = resumeLessonId
            || localStorage.getItem(lastActiveKey)
            || localStorage.getItem(`shaivika_last_active_${courseId}`);
          const target = (savedLesson && allLessons.find((l) => String(l.id) === String(savedLesson)))
            || allLessons.find((l) => !merged.has(String(l.id)));
          if (target) setSelectedLessonId((prev) => (String(prev) === String(target.id) ? prev : target.id));
        }
      } catch {}
      setIsProgressLoaded(true);
    }

    loadProgress();
    return () => { isMounted = false; };
    // allLessons is derived from the modules prop for this mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, studentUid, user]);

  // ── Selected lesson state ──────────────────────────────────────────────
  const [selectedLessonId, setSelectedLessonId] = useState<string | number>(() => {
    try {
      const lessonParam = new URLSearchParams(window.location.search).get('lesson');
      if (lessonParam && allLessons.some((l) => String(l.id) === String(lessonParam))) {
        return lessonParam;
      }
    } catch {}
    try {
      const lastActive = localStorage.getItem(lastActiveKey)
        || localStorage.getItem(`shaivika_last_active_${courseId}`);
      if (lastActive && allLessons.some((l) => String(l.id) === String(lastActive))) {
        return lastActive;
      }
    } catch {}

    try {
      const completedIds = readCompletedLocal().map(String);
      const firstUncompleted = allLessons.find((l) => !completedIds.includes(String(l.id)));
      if (firstUncompleted) return firstUncompleted.id;
    } catch {}

    return allLessons[0]?.id || '';
  });

  // Only sync selected lesson if current selectedLessonId is invalid or not found in allLessons
  useEffect(() => {
    if (allLessons.length > 0) {
      const isValidCurrent = allLessons.some((l) => String(l.id) === String(selectedLessonId));
      if (!isValidCurrent) {
        const lastActive = localStorage.getItem(lastActiveKey)
          || localStorage.getItem(`shaivika_last_active_${courseId}`);
        if (lastActive && allLessons.some((l) => String(l.id) === String(lastActive))) {
          setSelectedLessonId((prev) => (String(prev) === String(lastActive) ? prev : lastActive));
        } else {
          const completedIds = readCompletedLocal().map(String);
          const firstUncompleted = allLessons.find((l) => !completedIds.includes(String(l.id)));
          const targetId = firstUncompleted ? firstUncompleted.id : allLessons[0]?.id;
          setSelectedLessonId((prev) => (String(prev) === String(targetId) ? prev : targetId));
        }
      }
    }
  }, [courseId, allLessons, selectedLessonId]);

  useEffect(() => {
    const lessonParam = new URLSearchParams(window.location.search).get('lesson');
    if (lessonParam && allLessons.some((l) => String(l.id) === String(lessonParam))) {
      setSelectedLessonId((prev) => (String(prev) === String(lessonParam) ? prev : lessonParam));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allLessons.length]);

  // ── Sidebar state ──────────────────────────────────────────────────────
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // ── Assessment / Quiz Mode ─────────────────────────────────────────────
  const [activeViewMode, setActiveViewMode] = useState<'content' | 'quiz'>('content');

  useEffect(() => {
    const current = allLessons.find((l) => String(l.id) === String(selectedLessonId)) as any;
    const targetMode = (current?.type === 'Quiz' || current?.type === 'quiz' || current?.isQuiz) ? 'quiz' : 'content';
    setActiveViewMode((prev) => (prev === targetMode ? prev : targetMode));
  }, [selectedLessonId, allLessons]);

  // ── AI Tutor state ─────────────────────────────────────────────────────
  const [isAITutorOpen, setIsAITutorOpen] = useState(false);

  // ── Certificate state ──────────────────────────────────────────────────
  const [showCongrats, setShowCongrats] = useState(false);
  const [generatedCert, setGeneratedCert] = useState<any>(() => {
    try {
      const certService = new CertificateService();
      const existing = certService.getCertificates(studentUid).find(
        (c) => String(c.courseId) === String(courseId)
      );
      if (existing && /^KQ-\d{4}-\d{4,}$/.test(String(existing.verificationId || ''))) {
        return {
          success: true,
          certificateId: existing.verificationId,
          googleDriveLink: existing.googleDriveLink || '',
          completionDate: existing.completionDate,
          studentId: existing.studentId,
          studentName: existing.studentName,
          courseTitle: existing.courseTitle,
          modulesCount: existing.modulesCount,
          courseDuration: existing.courseDuration,
        };
      }
    } catch {}
    return null;
  });
  const [isGeneratingCert, setIsGeneratingCert] = useState(false);

  // ── Computed values ────────────────────────────────────────────────────
  const activeIndex = useMemo(
    () => allLessons.findIndex((l) => String(l.id) === String(selectedLessonId)),
    [allLessons, selectedLessonId]
  );

  const currentLessonData = activeIndex >= 0 ? allLessons[activeIndex] : allLessons[0];
  const hasPrevLesson = activeIndex > 0;
  const hasNextLesson = activeIndex < allLessons.length - 1;
  const isCompleted = completedLessonIds.some((id) => String(id) === String(selectedLessonId));

  const validCompletedCount = new Set(
    completedLessonIds.map(String).filter((id) => allLessons.some((l) => String(l.id) === id))
  ).size;

  const progressPercent = allLessons.length > 0
    ? Math.min(100, Math.round((validCompletedCount / allLessons.length) * 100))
    : 0;

  const isCourseFullyCompleted = allLessons.length > 0 && allLessons.every((l) =>
    completedLessonIds.some((cId) => String(cId) === String(l.id))
  );

  const certService = useMemo(() => new CertificateService(), []);
  const currentCert = useMemo(() => {
    const certs = certService.getCertificates(studentUid);
    return certs.find((c) => String(c.courseId) === String(courseId) && /^KQ-\d{4}-\d{4,}$/.test(String(c.verificationId || ''))) || null;
  }, [certService, studentUid, courseId, generatedCert]);

  const normalizeResources = (data: any): any[] | undefined => {
    if (!data) return undefined;
    if (Array.isArray(data.resourceLinks) && data.resourceLinks.length > 0) {
      return data.resourceLinks;
    }
    if (Array.isArray(data.resources) && data.resources.length > 0) {
      return data.resources.map((r: any) => ({
        id: r.id || r.resourceId,
        title: r.title || r.name || 'Resource',
        url: r.url,
        type: r.type || (r.category ? String(r.category).toLowerCase() : 'link'),
        description: r.description,
      }));
    }
    return undefined;
  };

  // ── Dynamic Authoritative Lesson State from Server ───────────────────────
  const [serverLessonData, setServerLessonData] = useState<any | null>(null);

  useEffect(() => {
    let isMounted = true;
    if (!selectedLessonId || !courseId) return;

    const currentModId = currentLessonData?.moduleId;
    const minRev = currentLessonData?.revision;

    courseService.getLessonById(String(selectedLessonId), String(courseId), currentModId, false, minRev)
      .then((serverDoc) => {
        if (isMounted && serverDoc) {
          setServerLessonData(serverDoc);
        }
      })
      .catch((err) => {
        console.warn('[CourseLearningLayout] getLessonById background sync notice:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedLessonId, courseId, currentLessonData?.moduleId, currentLessonData?.revision]);

  // Real-time synchronization for lesson saves across tabs
  useEffect(() => {
    const handleLessonUpdated = (e: any) => {
      const detail = e?.detail;
      if (!detail) return;
      const matchCourse =
        String(detail.courseId) === String(courseId) ||
        (detail.courseId === 'c-programming' && courseId === 'c-programming-course-id') ||
        (detail.courseId === 'c-programming-course-id' && courseId === 'c-programming');
      if (matchCourse && String(detail.lessonId) === String(selectedLessonId)) {
        if (detail.lesson) {
          setServerLessonData(detail.lesson);
        }
      }
    };
    window.addEventListener('shaivika_lesson_updated', handleLessonUpdated);
    return () => {
      window.removeEventListener('shaivika_lesson_updated', handleLessonUpdated);
    };
  }, [courseId, selectedLessonId]);

  const effectiveLessonData = useMemo(() => {
    if (serverLessonData && String(serverLessonData.id) === String(selectedLessonId)) {
      return {
        ...currentLessonData,
        ...serverLessonData,
        readingContent: serverLessonData.readingContent || serverLessonData.conceptTheory || serverLessonData.content || currentLessonData?.readingContent || '',
        conceptTheory: serverLessonData.conceptTheory || serverLessonData.readingContent || serverLessonData.content || currentLessonData?.conceptTheory || '',
      };
    }
    return currentLessonData;
  }, [serverLessonData, currentLessonData, selectedLessonId]);

  // ── Build the active lesson's full details ─────────────────────────────
  const activeLessonFull = useMemo((): {
    title: string;
    content: string;
    shortDescription?: string;
    duration: string;
    learningObjectives?: string[];
    codeExamples?: any[];
    keyPoints?: string[];
    practiceQuestions?: any[];
    resourceLinks?: any[];
    topicImageUrl?: string | null;
    themeColor?: string | null;
    themeIcon?: string | null;
  } => {
    if (!effectiveLessonData) {
      return {
        title: allLessons[0]?.title || 'Course Introduction',
        content: (allLessons[0] as any)?.readingContent || (allLessons[0] as any)?.conceptTheory || (allLessons[0] as any)?.content || 'Welcome to the course.',
        shortDescription: allLessons[0]?.description,
        duration: '15 mins',
        learningObjectives: (allLessons[0] as any)?.learningObjectives,
        codeExamples: (allLessons[0] as any)?.codeExamples,
        keyPoints: (allLessons[0] as any)?.keyPoints,
        practiceQuestions: (allLessons[0] as any)?.practiceQuestions,
        resourceLinks: normalizeResources(allLessons[0]),
        topicImageUrl: (allLessons[0] as any)?.topicImageUrl || null,
        themeColor: (allLessons[0] as any)?.themeColor || null,
        themeIcon: (allLessons[0] as any)?.themeIcon || null,
      };
    }

    const currentAny = effectiveLessonData as any;
    const contentStr = currentAny.readingContent || currentAny.conceptTheory || currentAny.content || currentAny.description || 'Welcome to this lesson.';
    const duration = currentAny.duration || calculateEstimatedDuration(contentStr);

    return {
      title: effectiveLessonData.title || allLessons[0]?.title || 'Lesson Overview',
      content: typeof contentStr === 'string' ? contentStr : JSON.stringify(contentStr),
      shortDescription: currentAny.description,
      duration,
      learningObjectives: currentAny.learningObjectives,
      codeExamples: currentAny.codeExamples,
      keyPoints: currentAny.keyPoints,
      practiceQuestions: currentAny.practiceQuestions,
      resourceLinks: normalizeResources(currentAny),
      topicImageUrl: currentAny.topicImageUrl || null,
      themeColor: currentAny.themeColor || null,
      themeIcon: currentAny.themeIcon || null,
    };
  }, [effectiveLessonData, allLessons]);

  // ── Persist last active lesson & scroll to top ─────────────────────────
  useEffect(() => {
    if (selectedLessonId) {
      try {
        localStorage.setItem(lastActiveKey, String(selectedLessonId));
      } catch {}
    }
    // Scroll content to top immediately on lesson change
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [selectedLessonId, courseId]);

  // ── Persist completion state ───────────────────────────────────────────
  useEffect(() => {
    if (!isProgressLoaded || allLessons.length === 0) return;
    try {
      localStorage.setItem(completedKey, JSON.stringify(completedLessonIds));
      // Only lessons that still exist count; no fake "/15" denominator.
      const validCompleted = [...new Set(completedLessonIds.map(String))]
        .filter((id) => allLessons.some((l) => String(l.id) === id));
      const pct = clampProgressPercent((validCompleted.length / allLessons.length) * 100);
      const existing = courseService.getCourseCheckpoint(progressCourseKey, studentUid);
      const current = allLessons.find((l) => String(l.id) === String(selectedLessonId));
      courseService.saveCourseCheckpoint(progressCourseKey, {
        courseId: progressCourseKey,
        progressPercent: pct,
        // Preserve the player's resume position instead of resetting to 0,0,0.
        lastModuleIdx: existing?.lastModuleIdx || 0,
        lastLessonIdx: existing?.lastLessonIdx || 0,
        lastSubtopicIdx: existing?.lastSubtopicIdx || 0,
        lastSubtopicTitle: current?.title || existing?.lastSubtopicTitle || 'Course Learning View',
        lastLessonId: selectedLessonId ? String(selectedLessonId) : existing?.lastLessonId,
        completedSubtopics: validCompleted,
        completedModules: existing?.completedModules || [],
        inProgressSubtopics: existing?.inProgressSubtopics || [],
        lastUpdated: new Date().toISOString(),
      }, studentUid);
    } catch (err) {
      console.error('Failed to save completion state', err);
    }
    // selectedLessonId included so closing mid-lesson saves the resume point.
  }, [isProgressLoaded, completedLessonIds, selectedLessonId, courseId, allLessons, studentUid, completedKey]);

  // ── Lock body scroll ───────────────────────────────────────────────────
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  // ── Certificate generation (preserved from original) ───────────────────
  const triggerCertificateGeneration = useCallback(async () => {
    if (isGeneratingCert) return;
    setIsGeneratingCert(true);

    try {
      let token: string | null = null;
      if (user) {
        try { token = await user.getIdToken(); } catch {}
      }
      if (!token) {
        token = localStorage.getItem('token') || localStorage.getItem('shaivika_auth_token');
      }

      const apiBase = '/api'; // certificate automation: same-origin Vercel functions
      const response = await fetch(`${apiBase}/certificates/complete-and-deliver`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          studentId: studentUid,
          studentName: userName,
          studentEmail: user?.email || (userProfile as any)?.email || '',
          completionPercentage: 100,
          courseId: String(courseId),
          courseTitle,
          instructorName: 'Shaivika Groups Board',
          modulesCount: modules.length || 8,
          courseDuration: '24 Hours',
          completionDate: new Date().toISOString(),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success && data.certificateId) {
        const cert = {
          success: true,
          certificateId: data.certificateId,
          verificationId: data.certificateId,
          googleDriveLink: data.googleDriveLink || data.pdfUrl || '',
          certificateSource: data.certificateSource || '',
          templateError: data.templateError || null,
          completionDate: data.completionDate || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-'),
          studentId: studentUid,
          studentName: data.studentName || userName,
          courseTitle: data.courseTitle || courseTitle,
          modulesCount: modules.length || 8,
          courseDuration: '24 Hours',
        };
        try {
          const certSvc = new CertificateService();
          const studentCode = (userProfile as any)?.studentId || (user?.uid ? `STU-${user.uid.substring(0, 6).toUpperCase()}` : 'STU-9921');
          const localCert = certSvc.generateCertificate(String(courseId), courseTitle, 'Shaivika Groups Board', userName, studentUid, studentCode, '24 Hours', modules.length || 8);
          localCert.verificationId = data.certificateId;
          localCert.completionDate = cert.completionDate;
          localCert.studentName = cert.studentName;
          localCert.courseTitle = cert.courseTitle;
          (localCert as any).googleDriveLink = cert.googleDriveLink;
          (localCert as any).certificateSource = cert.certificateSource;
          (localCert as any).templateError = cert.templateError;
          certSvc.saveExternalCertificate(studentUid, localCert);
        } catch {}
        setGeneratedCert(cert);
        setShowCongrats(true);
        if (data.templateError) {
          toast.error('Certificate registered, but PDF generation failed. See details in the certificate window.');
        } else {
          toast.success('🎓 Certificate ready!');
        }
        return;
      }
      // Server refused (e.g. progress not synced yet): tell the student
      // clearly instead of silently doing nothing / faking a local cert.
      toast.error(data.error || 'Certificate could not be generated. Please try again in a minute.');
      return;

    } catch {
      toast.error('Network error. Certificate could not be generated. Please try again.');
    } finally {
      setIsGeneratingCert(false);
    }
  }, [isGeneratingCert, user, userProfile, studentUid, courseId, courseTitle, userName, modules]);

  // ── Sequential unlock check ────────────────────────────────────────────
  const isLessonUnlocked = useCallback((lessonId: string | number): boolean => {
    const targetIdx = allLessons.findIndex((l) => String(l.id) === String(lessonId));
    if (targetIdx <= 0) return true;
    const prevLesson = allLessons[targetIdx - 1];
    return completedLessonIds.some((id) => String(id) === String(prevLesson.id));
  }, [allLessons, completedLessonIds]);

  // ── Handlers ───────────────────────────────────────────────────────────
  const handlePrevLesson = useCallback(() => {
    if (hasPrevLesson) {
      setSelectedLessonId(allLessons[activeIndex - 1].id);
    }
  }, [hasPrevLesson, allLessons, activeIndex]);

  const handleNextLesson = useCallback(() => {
    if (!hasNextLesson) return;

    // Must complete and claim current lesson first
    if (!isCompleted) {
      toast.warning('🔒 XP Reward Pending! Please click "⚡ Claim +50 XP" to claim your XP before continuing to the next lesson!');
      return;
    }

    const nextLesson = allLessons[activeIndex + 1];
    if (!isLessonUnlocked(nextLesson.id)) {
      toast.info('Complete the previous lesson to unlock this one.');
      return;
    }

    // Check if next lesson crosses into a new module
    const isNextModule = currentLessonData?.moduleId !== undefined &&
      nextLesson.moduleId !== undefined &&
      String(currentLessonData.moduleId) !== String(nextLesson.moduleId);

    if (isNextModule) {
      // Find all lessons belonging to the next module and pick the initial (first) lesson
      const nextModuleLessons = allLessons.filter(l => String(l.moduleId) === String(nextLesson.moduleId));
      const firstLessonOfNextModule = nextModuleLessons[0] || nextLesson;
      setSelectedLessonId(firstLessonOfNextModule.id);
      toast.success(`🎉 ${currentLessonData.moduleTitle || 'Module'} Completed! Welcome to ${firstLessonOfNextModule.moduleTitle || nextLesson.moduleTitle || 'Next Module'}!`);
    } else {
      setSelectedLessonId(nextLesson.id);
    }

    // Scroll viewport to initial position immediately
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [hasNextLesson, isCompleted, allLessons, activeIndex, isLessonUnlocked, currentLessonData]);

  const handleMarkComplete = useCallback(async () => {
    if (!completedLessonIds.some((id) => String(id) === String(selectedLessonId))) {
      const updated = [...completedLessonIds, selectedLessonId];
      setCompletedLessonIds(updated);

      // Award XP points and log claim
      try {
        courseService.addXPPoints(50);
        courseService.addXPClaim({
          id: `claim_${Date.now()}`,
          title: `Unit ${selectedLessonId}: ${activeLessonFull.title}`,
          xp: 50,
          category: 'Lesson Completion',
          timestamp: new Date().toISOString(),
          courseId: String(courseId),
          courseTitle: courseTitle,
        });
      } catch (err) {
        console.warn('[CourseLearningLayout] Local XP award notice:', err);
      }

      try { new AchievementService().checkAndUpdateStreak(studentUid); } catch {}
      toast.success('🎉 +50 XP Claimed! Unit marked as complete!');

      try {
        localStorage.setItem(completedKey, JSON.stringify(updated));
      } catch {}

      // 1. Sync to backend API
      try {
        const apiBase = import.meta.env.VITE_API_URL || '/api';
        let token: string | null = null;
        if (user) {
          try { token = await user.getIdToken(); } catch {}
        }
        if (!token) {
          token = localStorage.getItem('token') || localStorage.getItem('shaivika_auth_token');
        }

        await fetch(`${apiBase}/enrollments/progress`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'x-user-id': studentUid,
          },
          body: JSON.stringify({
            studentId: studentUid,
            courseId: String(courseId),
            lessonId: String(selectedLessonId),
            totalLessonsInCourse: allLessons.length,
          }),
        });
      } catch (err) {
        console.warn('[CourseLearningLayout] Backend progress sync notice:', err);
      }

      // 2. Direct Cloud Firestore Sync
      try {
        if (db && studentUid) {
          const validUpdated = [...new Set(updated.map(String))]
            .filter((id) => allLessons.some((l) => String(l.id) === id));
          const progressPercentage = allLessons.length > 0
            ? clampProgressPercent((validUpdated.length / allLessons.length) * 100)
            : 0;
          await setDoc(
            doc(db, 'learning_progress', `${studentUid}_${progressCourseKey}`),
            {
              id: `${studentUid}_${progressCourseKey}`,
              user_id: studentUid,
              course_id: String(courseId),
              course_slug: progressCourseKey,
              completed_lessons: validUpdated,
              total_lessons: allLessons.length,
              // All aliases: dashboard/server read progress/progressPercentage,
              // older code read progress_percentage - keep them in sync.
              progress: progressPercentage,
              progressPercentage,
              progress_percentage: progressPercentage,
              completed: progressPercentage >= 100,
              last_lesson_id: String(selectedLessonId),
              last_accessed: new Date().toISOString(),
              progress_updated_at: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      } catch (err) {
        console.warn('[CourseLearningLayout] Firestore progress write notice:', err);
      }

      // Check if this completes the entire course
      const allDone = allLessons.length > 0 && allLessons.every((l) =>
        updated.some((cId) => String(cId) === String(l.id))
      );
      if (allDone) {
        triggerCertificateGeneration();
        toast.success('🎉 Course complete! Generating your certificate...');
      }
    }
  }, [completedLessonIds, selectedLessonId, allLessons, courseId, studentUid, user, triggerCertificateGeneration]);

  const handleSelectLesson = useCallback((id: string | number) => {
    if (!isLessonUnlocked(id)) {
      toast.info('Complete the previous lesson to unlock this one.');
      return;
    }
    setSelectedLessonId(id);
  }, [isLessonUnlocked]);

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-50 flex flex-col transition-colors duration-200
        ${isNightMode
          ? 'bg-slate-950 text-slate-100'
          : 'bg-white text-slate-900'
        }`}
    >
      {/* Top bar */}
      <LearningTopBar
        courseTitle={courseTitle}
        lessonTitle={activeLessonFull.title}
        onBackToCourseDetails={handleRequestExitCourse}
        isNightMode={isNightMode}
        userAvatar={userAvatar}
        userName={userName}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
      />

      {/* Progress row */}
      <LearningProgressBar
        completedCount={validCompletedCount}
        totalCount={allLessons.length}
        isNightMode={isNightMode}
      />

      {/* Main body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left sidebar — desktop */}
        <aside
          className={`hidden md:block w-72 lg:w-80 border-r shrink-0 overflow-hidden
            ${isNightMode ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}
        >
          <CourseSidebarOutline
            courseTitle={courseTitle}
            modules={modules}
            allLessons={allLessons}
            selectedLessonId={selectedLessonId}
            completedLessonIds={completedLessonIds}
            onSelectLesson={handleSelectLesson}
            onBackToCourseDetails={handleRequestExitCourse}
            isNightMode={isNightMode}
          />
        </aside>

        {/* Left sidebar — mobile drawer */}
        {isSidebarOpen && (
          <>
            <div
              className="fixed inset-0 z-30 bg-black/50 backdrop-blur-xs md:hidden"
              onClick={() => setIsSidebarOpen(false)}
            />
            <div
              className={`fixed inset-y-0 left-0 z-40 w-72 sm:w-80 shadow-2xl md:hidden
                transform transition-transform duration-300 ease-out
                ${isNightMode ? 'bg-slate-900' : 'bg-white'}`}
              style={{ willChange: 'transform' }}
            >
              <CourseSidebarOutline
                courseTitle={courseTitle}
                modules={modules}
                allLessons={allLessons}
                selectedLessonId={selectedLessonId}
                completedLessonIds={completedLessonIds}
                onSelectLesson={handleSelectLesson}
                onBackToCourseDetails={handleRequestExitCourse}
                isNightMode={isNightMode}
                isDrawer
                onClose={() => setIsSidebarOpen(false)}
              />
            </div>
          </>
        )}

        {/* Content panel */}
        <main
          ref={mainScrollRef}
          className={`flex-1 overflow-y-auto overscroll-contain
            ${isNightMode ? 'bg-slate-950' : 'bg-white'}`}
        >
          {activeViewMode === 'quiz' ? (
            <div className="p-6 sm:p-8 max-w-4xl mx-auto space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Course Assessment
                </span>
                <button
                  type="button"
                  onClick={() => setActiveViewMode('content')}
                  className="px-3 py-1.5 rounded-xl border text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  ← Back to Reading
                </button>
              </div>

              {/* Local assessment questions (generated from course content
                  in courseNormalizer) — always available, no backend needed. */}
              <AssessmentQuiz
                key={`module-${String(selectedLessonId)}`}
                questions={(currentLessonData as any)?.moduleAssessmentQuestions?.length
                  ? (currentLessonData as any).moduleAssessmentQuestions
                  : ((currentLessonData as any)?.quizQuestions || [])}
                moduleTitle={(currentLessonData as any)?.moduleTitle || activeLessonFull.title}
                courseSlug={String(courseId)}
                courseTitle={courseTitle}
              />
              <AssessmentQuiz
                key={`final-${String(courseId)}`}
                questions={buildModuleAssessment(allLessons as any[], 20)}
                moduleTitle={`${courseTitle} — Final Course Assessment`}
                courseSlug={String(courseId)}
                courseTitle={courseTitle}
              />
            </div>
          ) : (
            <>
            <div className="px-6 sm:px-8 pt-5 max-w-4xl mx-auto flex justify-end">
              <button
                type="button"
                onClick={() => setActiveViewMode('quiz')}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                📝 Module &amp; Course Assessment
              </button>
            </div>
            <StudentLessonRenderer
              key={String(selectedLessonId)}
              lesson={{
                id: String(selectedLessonId),
                lessonId: String(selectedLessonId),
                title: activeLessonFull.title,
                moduleTitle: currentLessonData?.moduleTitle,
                quizQuestions: (currentLessonData as any)?.quizQuestions || [],
                courseSlug: String(courseId),
                courseTitle,
                content: activeLessonFull.content,
                readingContent: activeLessonFull.content,
                conceptTheory: activeLessonFull.content,
                shortDescription: activeLessonFull.shortDescription,
                topicImageUrl: activeLessonFull.topicImageUrl,
                themeColor: activeLessonFull.themeColor,
                themeIcon: activeLessonFull.themeIcon,
                learningObjectives: activeLessonFull.learningObjectives,
                codeExamples: activeLessonFull.codeExamples,
                keyPoints: activeLessonFull.keyPoints,
                practiceQuestions: activeLessonFull.practiceQuestions,
                resourceLinks: activeLessonFull.resourceLinks,
              }}
              lessonIndex={activeIndex >= 0 ? activeIndex : 0}
              totalLessons={allLessons.length}
              isCompleted={isCompleted}
              hasPrevLesson={hasPrevLesson}
              hasNextLesson={hasNextLesson}
              onPrevLesson={handlePrevLesson}
              onNextLesson={handleNextLesson}
              onMarkComplete={handleMarkComplete}
              isNightMode={isNightMode}
              mode="student"
            />
            </>
          )}

          {/* Course completion card */}
          {isCourseFullyCompleted && (
            <div className={`mx-5 sm:mx-8 lg:mx-12 mb-8 max-w-[52rem] mx-auto p-6 rounded-2xl border text-center
              ${isNightMode
                ? 'bg-emerald-950/20 border-emerald-800/50 text-emerald-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}>
              <h2 className="text-xl font-bold mb-2">🎉 Course Complete!</h2>
              <p className={`text-sm mb-4 ${isNightMode ? 'text-emerald-400' : 'text-emerald-600'}`}>
                You've completed all {allLessons.length} lessons in {courseTitle}.
              </p>
              {currentCert ? (
                <button
                  onClick={() => { if (!generatedCert && currentCert) setGeneratedCert({ success: true, certificateId: currentCert.verificationId, verificationId: currentCert.verificationId, googleDriveLink: currentCert.googleDriveLink || '', completionDate: currentCert.completionDate, studentId: currentCert.studentId, studentName: currentCert.studentName, courseTitle: currentCert.courseTitle, modulesCount: currentCert.modulesCount, courseDuration: currentCert.courseDuration }); setShowCongrats(true); }}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-colors
                    ${isNightMode
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                >
                  View Certificate
                </button>
              ) : (
                <button
                  onClick={triggerCertificateGeneration}
                  disabled={isGeneratingCert}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer transition-colors
                    disabled:opacity-50
                    ${isNightMode
                      ? 'bg-sky-600 hover:bg-sky-500 text-white'
                      : 'bg-sky-600 hover:bg-sky-500 text-white'
                    }`}
                >
                  {isGeneratingCert ? 'Generating...' : 'Claim Certificate'}
                </button>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Floating AI Tutor Button */}
      <button
        onClick={() => setIsAITutorOpen(true)}
        className={`fixed bottom-5 right-5 z-40 p-3 rounded-full shadow-xl
          transition-all duration-200 cursor-pointer active:scale-95
          flex items-center gap-2
          ${isNightMode
            ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-600/30'
            : 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-600/20'
          }`}
        title="AI Learning Assistant"
      >
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
        </svg>
        <span className="text-xs font-medium hidden sm:inline">AI Assistant</span>
      </button>

      {/* AI Tutor Drawer */}
      <Suspense fallback={null}>
        <AITutorDrawer
          isOpen={isAITutorOpen}
          onClose={() => setIsAITutorOpen(false)}
          lessonTitle={activeLessonFull.title}
          courseTitle={courseTitle}
          lessonContent={activeLessonFull.content}
          courseSlug={String(courseId)}
          onOpenLesson={(lessonId) => {
            if (allLessons.some((l) => String(l.id) === String(lessonId))) {
              setSelectedLessonId(lessonId);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
        />
      </Suspense>

      {/* Certificate Preview Modal */}
      {showCongrats && !isGeneratingCert && generatedCert && (
        <CertificatePreviewModal
          certificate={{
            id: generatedCert.certificateId || 'KQ-CERT-MOCK-ID',
            verificationId: generatedCert.certificateId || generatedCert.verificationId || 'KQ-CERT-MOCK-ID',
            studentId: generatedCert.studentId || (userProfile as any)?.studentId || (user?.uid ? `STU-${user.uid.substring(0, 6).toUpperCase()}` : 'STU-992104'),
            studentName: generatedCert.studentName || userName,
            courseId: String(courseId),
            courseTitle: generatedCert.courseTitle || courseTitle,
            instructorName: 'R Bhanu Prakash Achari, Co-Founder, KaizenQ',
            completionDate: generatedCert.completionDate || new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
            courseDuration: generatedCert.courseDuration || '24 Hours',
            modulesCount: generatedCert.modulesCount || modules.length || 8,
            googleDriveLink: generatedCert.googleDriveLink,
            certificateSource: (generatedCert as any).certificateSource,
            templateError: (generatedCert as any).templateError || null,
          }}
          onClose={() => setShowCongrats(false)}
        />
      )}

      {/* Generating cert overlay */}
      {showCongrats && isGeneratingCert && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`rounded-2xl p-8 max-w-sm w-full text-center space-y-4
            ${isNightMode ? 'bg-slate-900 border border-slate-800' : 'bg-white border border-slate-200'}`}>
            <div className={`w-10 h-10 mx-auto rounded-full border-2 border-t-transparent animate-spin
              ${isNightMode ? 'border-sky-500' : 'border-sky-600'}`} />
            <h3 className={`font-semibold ${isNightMode ? 'text-white' : 'text-slate-900'}`}>
              Generating Certificate...
            </h3>
            <p className={`text-sm ${isNightMode ? 'text-slate-400' : 'text-slate-500'}`}>
              Preparing your verified credential.
            </p>
          </div>
        </div>
      )}

      {/* Course Exit Confirmation Dialog */}
      <ExitCourseConfirmationDialog
        isOpen={isExitDialogOpen}
        onConfirm={handleConfirmExitCourse}
        onCancel={handleCancelExitCourse}
        courseTitle={courseTitle}
        isNightMode={isNightMode}
        isProcessing={isExitProcessing}
      />
    </div>
  );
};
