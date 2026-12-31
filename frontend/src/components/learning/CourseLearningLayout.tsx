import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { isAdminUserEmail } from '@/utils/adminAuth';
import { isChunkLoadError, claimChunkReload, clearChunkReload } from '@/utils/chunkRecovery';
import { courseService, clampProgressPercent, resolveCourseSlug } from '@/services/courseService';
import { AchievementService } from '@/services/achievementService';
import { enrollmentService } from '@/services/enrollmentService';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { toast } from 'sonner';

import { LearningTopBar } from './LearningTopBar';
import { CourseSidebarOutline } from './CourseSidebarOutline';
import { StudentLessonRenderer } from './StudentLessonRenderer';
import { LessonToc } from './LessonToc';
import { AskAboutSelection } from './AskAboutSelection';
import { TutorLauncher } from '@/components/tutor/TutorLauncher';
import type { TutorRequest } from '@/components/tutor/TutorChat';
import { getLessonTutorContext, type TutorMode } from '@/services/tutorSuggestions';
import { newId } from '@/services/tutorChatStore';
import { Check, ChevronLeft, ChevronRight, ClipboardCheck } from 'lucide-react';

import type { ModuleData } from './ModuleAccordion';

import { CertificatePreviewModal } from '../courses/CertificatePreviewModal';
import { CertificateService } from '@/services/achievementService';
import { CourseActionConfirmModal } from '../courses/CourseActionConfirmModal';
import { ExitCourseConfirmationDialog } from './ExitCourseConfirmationDialog';
import { useCourseExitGuard } from '@/hooks/useCourseExitGuard';
import { useCourseTimeTracker } from '@/hooks/useCourseTimeTracker';
import { recordActivity } from '@/services/studentActivityService';
import { AssessmentQuiz } from './AssessmentQuiz';
import { buildModuleAssessment } from '@/services/assessmentQuestions';

const AssignmentPortal = lazy(() =>
  import('../courses/AssignmentPortal').then((m) => ({ default: m.AssignmentPortal }))
);

const TutorChat = lazy(async () => {
  try {
    const m = await import('@/components/tutor/TutorChat');
    clearChunkReload('chunk_failed_TutorChat');
    return { default: m.TutorChat };
  } catch (error: any) {
    if (isChunkLoadError(error) && claimChunkReload('chunk_failed_TutorChat')) {
      window.location.reload();
      return { default: () => null };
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
  courseDuration?: string;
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
  courseDuration,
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

  // ── Sync progress from Firestore on load (no backend call) ───────────
  useEffect(() => {
    let isMounted = true;

    async function loadProgress() {
      if (!courseId) return;
      // Union every source (local + Firestore): progress only
      // moves forward, a stale source must never erase completed lessons.
      const merged = new Map<string, string | number>();
      const addAll = (ids: unknown) => {
        if (Array.isArray(ids)) ids.forEach((id) => merged.set(String(id), id as any));
      };
      addAll(readCompletedLocal());
      let resumeLessonId: string | null = null;

      // No backend progress call: frontend + Firestore direct only, so
      // progress adds zero load to Render/backend servers.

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
  const [isSidebarOpen, setIsSidebarOpen] = useState(false); // drawer on small screens
  const [isOutlineShown, setIsOutlineShown] = useState(() => {
    try { return localStorage.getItem('kq_outline_hidden') !== '1'; } catch { return true; }
  });
  const toggleOutline = () => {
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      setIsSidebarOpen((prev) => !prev);
      return;
    }
    setIsOutlineShown(!isOutlineShown);
    try { localStorage.setItem('kq_outline_hidden', isOutlineShown ? '1' : '0'); } catch { /* not remembered */ }
  };

  // ── Assessment / Quiz Mode ─────────────────────────────────────────────
  const [activeViewMode, setActiveViewMode] = useState<'content' | 'quiz'>('content');

  useEffect(() => {
    const current = allLessons.find((l) => String(l.id) === String(selectedLessonId)) as any;
    const targetMode = (current?.type === 'Quiz' || current?.type === 'quiz' || current?.isQuiz) ? 'quiz' : 'content';
    setActiveViewMode((prev) => (prev === targetMode ? prev : targetMode));
  }, [selectedLessonId, allLessons]);

  const currentUnit = allLessons.find((l) => String(l.id) === String(selectedLessonId)) as any;

  // Tell the admin's activity view which lessons the student opens.
  useEffect(() => {
    if (!isProgressLoaded || !selectedLessonId || isAdmin) return;
    const lesson = allLessons.find((l) => String(l.id) === String(selectedLessonId));
    if (!lesson) return;
    recordActivity({
      type: 'lesson_opened', ref: `${progressCourseKey}_${selectedLessonId}`,
      title: lesson.title, course: courseTitle,
    });
    // Once per lesson change; the lesson list itself may refresh in between.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProgressLoaded, selectedLessonId]);

  // ── AI Tutor state ─────────────────────────────────────────────────────
  const [isAITutorOpen, setIsAITutorOpen] = useState(false);
  const [isTutorLoaded, setIsTutorLoaded] = useState(false);
  const [tutorRequest, setTutorRequest] = useState<TutorRequest | null>(null);
  const openTutor = useCallback((prompt?: string, mode?: TutorMode) => {
    if (prompt) setTutorRequest({ id: newId(), prompt, mode });
    setIsTutorLoaded(true);
    setIsAITutorOpen(true);
  }, []);
  const closeTutor = useCallback(() => setIsAITutorOpen(false), []);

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

  useCourseTimeTracker(progressCourseKey);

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

    // Must complete the current lesson first
    if (!isCompleted) {
      toast.info('Mark this lesson as complete to open the next one.');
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

      try { new AchievementService().checkAndUpdateStreak(studentUid); } catch {}
      recordActivity({
        type: 'lesson_completed', ref: `${progressCourseKey}_${selectedLessonId}`,
        title: allLessons.find((l) => String(l.id) === String(selectedLessonId))?.title || 'Lesson',
        course: courseTitle,
      });
      toast.success('Lesson complete. Well done!');

      try {
        localStorage.setItem(completedKey, JSON.stringify(updated));
      } catch {}

      // No backend progress sync: one Firestore merge write below is the
      // only server write, and it happens only on lesson-complete.

      // Direct Cloud Firestore Sync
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

  const tutorContext = useMemo(
    () => getLessonTutorContext({ lessonTitle: activeLessonFull.title, courseTitle, content: activeLessonFull.content, isCompleted }),
    [activeLessonFull.title, activeLessonFull.content, courseTitle, isCompleted],
  );
  const closeDrawer = useCallback(() => setIsSidebarOpen(false), []);
  const outlineProps = { modules, allLessons, selectedLessonId, completedLessonIds, onSelectLesson: handleSelectLesson };
  const navButton =
    'inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800';
  const primaryButton =
    'inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 sm:px-5';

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
      <LearningTopBar
        courseTitle={courseTitle}
        onBackToCourseDetails={handleRequestExitCourse}
        onToggleSidebar={toggleOutline}
        isSidebarOpen={isOutlineShown || isSidebarOpen}
        completedCount={validCompletedCount}
        totalCount={allLessons.length}
        userId={studentUid}
        courseId={progressCourseKey}
        courseDuration={courseDuration}
        userAvatar={userAvatar}
        userName={userName}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isOutlineShown && (
          <aside className="hidden w-80 shrink-0 border-r border-slate-200 lg:block dark:border-slate-800">
            <CourseSidebarOutline {...outlineProps} />
          </aside>
        )}
        {isSidebarOpen && (
          <div className="lg:hidden">
            <div className="fixed inset-0 z-30 bg-slate-950/50" onClick={closeDrawer} />
            <div className="fixed inset-y-0 left-0 z-40 w-[min(20rem,88vw)] shadow-2xl">
              <CourseSidebarOutline {...outlineProps} onClose={closeDrawer} />
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
        {/* Content panel */}
        <main
          ref={mainScrollRef}
          className={`min-w-0 flex-1 overflow-y-auto overscroll-contain
            ${isNightMode ? 'bg-slate-950' : 'bg-white'}`}
        >
          {activeViewMode === 'quiz' ? (
            <div className="p-6 sm:p-8 max-w-4xl mx-auto space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h1 className="text-lg font-semibold">Module and course quiz</h1>
                <button
                  type="button"
                  onClick={() => setActiveViewMode('content')}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Back to lesson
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
                duration: activeLessonFull.duration,
                topicImageUrl: activeLessonFull.topicImageUrl,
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
              hideNavigation
            />
            {String(currentUnit?.type || '').toLowerCase() === 'assignment' && (
              <section className="px-4 sm:px-8 pb-10 max-w-5xl mx-auto" aria-label="Submit your assignment">
                <Suspense fallback={<p className="text-sm text-slate-500">Loading the assignment...</p>}>
                  <AssignmentPortal
                    key={String(selectedLessonId)}
                    assignmentId={String(selectedLessonId)}
                    assignmentTitle={currentUnit.title}
                    courseId={progressCourseKey}
                    courseTitle={courseTitle}
                    dueDate={currentUnit.assignmentDeadline || undefined}
                    maxMarks={currentUnit.assignmentMaxMarks || 100}
                    passingMarks={Math.round((currentUnit.assignmentMaxMarks || 100) * 0.7)}
                    instructions={currentUnit.assignmentInstructions || undefined}
                    allowedTypes={currentUnit.assignmentAllowedTypes
                      ? String(currentUnit.assignmentAllowedTypes).split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean)
                      : undefined}
                    onSubmitted={isCompleted ? undefined : handleMarkComplete}
                  />
                </Suspense>
              </section>
            )}
            </>
          )}

          {/* Course completion card */}
          {isCourseFullyCompleted && (
            <div className={`mx-5 sm:mx-8 lg:mx-12 mb-8 max-w-[52rem] mx-auto p-6 rounded-2xl border text-center
              ${isNightMode
                ? 'bg-emerald-950/20 border-emerald-800/50 text-emerald-300'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}>
              <h2 className="text-xl font-bold mb-2">Course complete</h2>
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
        {activeViewMode !== 'quiz' && !isAITutorOpen && (
          <div className="hidden w-60 shrink-0 xl:block">
            <LessonToc scroller={mainScrollRef} lessonKey={String(selectedLessonId)} />
          </div>
        )}
        </div>

        {/* Always within reach, so a long lesson never has to be scrolled to move on. */}
        <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5 sm:px-5 dark:border-slate-800 dark:bg-slate-950">
          <button type="button" onClick={handlePrevLesson} disabled={!hasPrevLesson} className={navButton} aria-label="Previous lesson">
            <ChevronLeft className="h-5 w-5" />
            <span className="hidden sm:inline">Previous</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveViewMode(activeViewMode === 'quiz' ? 'content' : 'quiz');
              mainScrollRef.current?.scrollTo({ top: 0 });
            }}
            aria-pressed={activeViewMode === 'quiz'}
            className={navButton}
          >
            <ClipboardCheck className="h-5 w-5" />
            {activeViewMode === 'quiz' ? 'Lesson' : 'Quiz'}
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-sm tabular-nums text-slate-500 dark:text-slate-400">
            <span className="hidden md:inline">Lesson {Math.max(activeIndex, 0) + 1} of {allLessons.length}</span>
          </span>
          {!isCompleted ? (
            <button type="button" onClick={handleMarkComplete} className={primaryButton}>
              <Check className="h-5 w-5" /> Mark complete
            </button>
          ) : hasNextLesson ? (
            <button type="button" onClick={handleNextLesson} className={primaryButton}>
              Next lesson <ChevronRight className="h-5 w-5" />
            </button>
          ) : (
            <span className="inline-flex h-11 items-center gap-2 px-3 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="h-5 w-5" /> Last lesson done
            </span>
          )}
        </div>
        </div>

        {isTutorLoaded && (
          <Suspense fallback={null}>
            <TutorChat
              docked
              isOpen={isAITutorOpen}
              onClose={closeTutor}
              context={tutorContext}
              request={tutorRequest}
              lessonTitle={activeLessonFull.title}
              courseTitle={courseTitle}
              lessonContent={activeLessonFull.content}
              courseSlug={String(courseId)}
              onOpenLesson={(lessonId) => {
                if (!allLessons.some((l) => String(l.id) === String(lessonId))) return false;
                handleSelectLesson(lessonId);
                return true;
              }}
            />
          </Suspense>
        )}
      </div>

      <AskAboutSelection scroller={mainScrollRef} onAsk={(text) => openTutor(`Explain this part of the lesson: "${text}"`, 'tutor')} />
      {!isAITutorOpen && !isSidebarOpen && (
        <TutorLauncher
          context={tutorContext}
          className="bottom-20"
          onOpen={() => openTutor()}
          onAsk={(s) => openTutor(s.prompt, s.mode)}
        />
      )}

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
