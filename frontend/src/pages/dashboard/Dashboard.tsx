import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { CourseCover } from '@/components/courses/CourseCover';
import { useSearchParams, Link, Navigate } from 'react-router-dom';
import {
  BookOpen,
  Clock,
  Award,
  FileCheck,
  CheckCircle2,
  PlayCircle,
  ChevronRight,
  Download,
  ExternalLink,
  Users,
  Link2,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { openTutor } from '@/components/tutor/openTutor';
import { useAuth } from '@/contexts/AuthContext';
import { useCourses } from '@/contexts/CourseContext';
import { API_BASE_URL } from '@/config/api';
import { AchievementService } from '@/services/achievementService';
import type { Certificate } from '@/services/achievementService';
import { downloadCertificatePdf } from '@/services/certificateApi';
import { useMyCertificates } from '@/hooks/useMyCertificates';
import { courseService, clampProgressPercent, resolveCourseSlug } from '@/services/courseService';
import { assignmentService, type AssignmentSubmission } from '@/services/assignmentService';
import { StudentAssignmentList, collectAssignments } from '@/components/dashboard/StudentAssignmentList';
import { getCourseResume } from '@/utils/courseResume';
import { DashboardHero } from '@/components/dashboard/DashboardHero';
import { QuantumLabCard } from '@/components/dashboard/QuantumLabCard';
import { EnrolledCourseCard } from '@/components/dashboard/EnrolledCourseCard';
import { recommendCourses } from '@/utils/courseRecommendations';
import { isChunkLoadError, claimChunkReload, clearChunkReload } from '@/utils/chunkRecovery';
import type { ICourse } from '../../../../shared/types/course';
import { courseTimeService } from '@/services/courseTimeService';
import { useCourseTimeTracker } from '@/hooks/useCourseTimeTracker';
import { studentService, type StudentUser } from '@/services/studentService';
import { PageSkeleton } from '@/components/common/PageSkeleton';

// Lazy loader helper for heavy tab modules
const lazyComponent = <T extends Record<string, any>, K extends keyof T>(
  importFn: () => Promise<T>,
  name: K
) => {

  const LazyComp = lazy(async () => {
    try {
      const mod = await importFn();
      clearChunkReload(`chunk_failed_${String(name)}`);
      return { default: mod[name] };
    } catch (error: any) {
      // Stale lazy chunk after a deploy: reload once per interval to get
      // the new bundle instead of crashing the dashboard into the
      // "Learning Experience Notice" boundary.
      if (isChunkLoadError(error) && claimChunkReload(`chunk_failed_${String(name)}`)) {
        window.location.reload();
        return { default: (() => null) as any };
      }
      throw error;
    }
  });
  const ComponentWithSuspense = (props: any) => (
    <Suspense
      fallback={<PageSkeleton shape="page" />}
    >
      <LazyComp {...props} />
    </Suspense>
  );
  return ComponentWithSuspense;
};

const CoursePlayerModal = lazyComponent(() => import('../../components/courses/CoursePlayerModal'), 'CoursePlayerModal');
const AssignmentPortal = lazyComponent(() => import('@/components/courses/AssignmentPortal'), 'AssignmentPortal');
const CertificatePreviewModal = lazyComponent(() => import('../../components/courses/CertificatePreviewModal'), 'CertificatePreviewModal');
const ResumeBuilder = lazyComponent(() => import('../../components/courses/ResumeBuilder'), 'ResumeBuilder');
const PortfolioBuilder = lazyComponent(() => import('../../components/portfolio/PortfolioBuilder'), 'PortfolioBuilder');
const PracticeHub = lazyComponent(() => import('../../components/courses/PracticeHub'), 'PracticeHub');
const InterviewPrep = lazyComponent(() => import('../../components/courses/InterviewPrep'), 'InterviewPrep');
const StudentInternshipsTab = lazyComponent(() => import('@/components/internship/StudentInternshipsTab'), 'StudentInternshipsTab');
const QuantumLabTab = lazyComponent(() => import('@/components/dashboard/QuantumLabTab'), 'QuantumLabTab');

export const Dashboard: React.FC = () => {
  const { user, userProfile } = useAuth();
  const { courses } = useCourses();
  const [searchParams] = useSearchParams();
  const currentTab = searchParams.get('tab') || 'overview';

  // Dynamic Courses State
  const [enrolledCourses, setEnrolledCourses] = useState<ICourse[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const enrolledRef = useRef<ICourse[]>([]);
  const loadingRef = useRef(false);
  // Stable setter: identical realtime payloads must not re-render (blink),
  // and a transient empty fetch must never make Continue Learning vanish.
  const applyEnrolledCourses = useCallback((next: ICourse[]) => {
    const prev = enrolledRef.current;
    if ((!next || next.length === 0) && prev.length > 0) return;
    const sig = (list: ICourse[]) => list.map((c) =>
      `${c.slug || c.id}|${c.title}|${clampProgressPercent((c as any).progress)}`).join(';;');
    if (sig(prev) === sig(next)) return;
    enrolledRef.current = next;
    setEnrolledCourses(next);
  }, []);

  // Instructor Student Roster State
  const [allStudents, setAllStudents] = useState<StudentUser[]>([]);

  useEffect(() => {
    if (userProfile?.role === 'instructor') {
      const unsub = studentService.subscribeToStudents((data) => {
        setAllStudents(data);
      });
      return () => unsub();
    }
  }, [userProfile?.role]);

  // VIP unlock on successful payment redirect
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get('payment_success');
    if (success === 'true') {
      localStorage.setItem('shaivika_vip_unlocked', 'true');
      localStorage.setItem('shaivika_portfolio_pro_unlocked', 'true');
      toast.success('👑 Congratulations! Your VIP All-Access Pro Pass is now active!');
    }
  }, []);
  // Completed courses check (only 100% completed courses unlock certificates)
  const completedCourses = enrolledCourses.filter((course) => {
    const uid = user?.uid || 'default_student';
    const checkpoint = courseService.getCourseCheckpoint(String((course as any).slug || course.id), uid)
      || courseService.getCourseCheckpoint(String(course.id), uid);
    return (checkpoint && checkpoint.progressPercent >= 100)
      || clampProgressPercent((course as any).progress) >= 100;
  });
  const completedCoursesCount = completedCourses.length;

  // Certificate Modal State
  const [activePreviewCert, setActivePreviewCert] = useState<Certificate | null>(null);
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);

  const activeUserId = user?.uid || 'default_student';

  // Daily streak: opening the dashboard (login activity) counts for today
  // (Asia/Kolkata). Previously only claiming a completed unit updated the
  // streak, so it stayed 0/stale for most learners.
  const [streakDays, setStreakDays] = useState(0);
  useEffect(() => {
    try {
      const svc = new AchievementService();
      setStreakDays(
        activeUserId !== 'default_student'
          ? svc.checkAndUpdateStreak(activeUserId).dailyStreak
          : svc.getStreaks(activeUserId).dailyStreak,
      );
    } catch {}
  }, [activeUserId]);

  // Real-time Course & Platform Active Time Tracker
  useCourseTimeTracker();
  const [realtimeSec, setRealtimeSec] = useState<number>(() => courseTimeService.getTotalActiveSeconds(activeUserId));

  useEffect(() => {
    const handleTimeUpdate = () => {
      setRealtimeSec(courseTimeService.getTotalActiveSeconds(activeUserId));
    };
    window.addEventListener('shaivika_time_updated', handleTimeUpdate);
    window.addEventListener('shaivika_ai_prompt_logged', handleTimeUpdate);
    return () => {
      window.removeEventListener('shaivika_time_updated', handleTimeUpdate);
      window.removeEventListener('shaivika_ai_prompt_logged', handleTimeUpdate);
    };
  }, [activeUserId]);

  const loadDashboardData = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    // Skeleton only on first load; background refreshes keep the section
    // mounted and visible (no blink / disappear).
    if (enrolledRef.current.length === 0) setLoadingCourses(true);
    try {
      const enrolled = await courseService.getEnrolledCourses(activeUserId, user?.email || userProfile?.email);
      applyEnrolledCourses(enrolled);
    } catch (err) {
      console.warn('Error loading dynamic dashboard courses:', err);
    } finally {
      loadingRef.current = false;
      setLoadingCourses(false);
    }
  }, [activeUserId, user?.email, userProfile?.email, applyEnrolledCourses]);

  useEffect(() => {
    loadDashboardData();
    // Real-time: progress/enrollment/certificate changes in Firestore
    // refresh the dashboard without a manual reload.
    const unsub = courseService.subscribeEnrolledCourses(
      activeUserId, user?.email || userProfile?.email,
      (enrolled) => applyEnrolledCourses(enrolled));
    return unsub;
  }, [loadDashboardData, activeUserId, user?.email, userProfile?.email, applyEnrolledCourses]);

  useEffect(() => {
    const handleCourseSync = () => {
      loadDashboardData();
    };
    window.addEventListener('shaivika_courses_updated', handleCourseSync);
    window.addEventListener('storage', handleCourseSync);
    return () => {
      window.removeEventListener('shaivika_courses_updated', handleCourseSync);
      window.removeEventListener('storage', handleCourseSync);
    };
  }, [loadDashboardData]);

  // Certificate filter tab ('completed' | 'in-progress')
  const [certTab, setCertTab] = useState<'completed' | 'in-progress'>('completed');

  // Active learning player state
  const [activePlayerCourse, setActivePlayerCourse] = useState<any | null>(null);
  const [playerInitialSubtopicId, setPlayerInitialSubtopicId] = useState<string | undefined>(undefined);
  const [playerInitialNotesOpen, setPlayerInitialNotesOpen] = useState<boolean>(false);
  const [playerInitialTab, setPlayerInitialTab] = useState<'notes' | 'bookmarks' | undefined>(undefined);

  const [selectedAssignmentForPortal, setSelectedAssignmentForPortal] = useState<{
    id: string;
    title: string;
    courseId: string;
    courseTitle?: string;
    dueDate?: string;
    instructions?: string;
    maxMarks?: number;
  } | null>(null);
  const [mySubmissions, setMySubmissions] = useState<AssignmentSubmission[]>([]);

  // Also refreshes when the assignment window closes, to show the new status.
  useEffect(() => {
    if (currentTab !== 'assignments' || !user?.uid || selectedAssignmentForPortal) return;
    let active = true;
    assignmentService
      .getSubmissionsForStudent(user.uid)
      .then((list) => active && setMySubmissions(list))
      .catch((err) => console.warn('[Dashboard] Could not load assignments', err));
    return () => {
      active = false;
    };
  }, [currentTab, user?.uid, selectedAssignmentForPortal]);

  const [showAllCourses, setShowAllCourses] = useState(false);

  const [selectedCourseId, setSelectedCourseId] = useState<string>('');

  useEffect(() => {
    if (courses.length > 0 && !selectedCourseId) {
      setSelectedCourseId(String(courses[0].id));
    }
  }, [courses, activePlayerCourse, userProfile, user]);

  // Helper to parse duration string (e.g. "15 mins", "2 hours") to decimal hours
  const parseDurationToHours = (durationStr: string): number => {
    if (!durationStr) return 0;
    const clean = durationStr.toLowerCase().trim();
    const numMatch = clean.match(/([\d.]+)/);
    if (!numMatch) return 0;
    
    const val = parseFloat(numMatch[1]);
    if (clean.includes('min')) {
      return val / 60;
    }
    return val;
  };

  // ================= CALCULATE LIVE USER LEARNING PROGRESS =================
  // Same flattening as the course player (topics win over lessons, drafts
  // excluded, ids deduped) and same slug/id alias keys, so dashboard %
  // always matches player %. Previously both lessons+topics were counted
  // (double denominator) and slug-keyed progress was invisible here.
  const coursesProgress = courses.map((course) => {
    const aliasKeys = [...new Set([String((course as any).slug || ''), String(course.id)].filter(Boolean))];
    const completedSet = new Set<string>();
    try {
      const legacy = localStorage.getItem(`lms_completed_units_${course.id}`);
      if (legacy) Object.entries(JSON.parse(legacy)).forEach(([k, v]) => { if (v) completedSet.add(String(k)); });
      for (const k of aliasKeys) {
        for (const key of [`shaivika_completed_${activeUserId}_${k}`, `shaivika_completed_${k}`]) {
          const saved = localStorage.getItem(key);
          if (saved) (JSON.parse(saved) as any[]).forEach((id) => completedSet.add(String(id)));
        }
      }
    } catch {}
    let checkpoint: any = null;
    for (const k of aliasKeys) {
      const cp = courseService.getCourseCheckpoint(k, activeUserId);
      if (cp && (!checkpoint || cp.progressPercent > checkpoint.progressPercent)) checkpoint = cp;
    }
    (checkpoint?.completedSubtopics || []).forEach((id: any) => completedSet.add(String(id)));

    const units: any[] = []; const seen = new Set<string>();
    const addUnit = (u: any) => { if (!u || u.isDraft) return; const id = String(u.id ?? '');
      if (!id || seen.has(id)) return; seen.add(id); units.push(u); };
    (course.modules || []).forEach((m: any) => {
      const topics = Array.isArray(m?.topics) ? m.topics.filter(Boolean) : [];
      if (topics.length) topics.forEach((tp: any) =>
        (tp.learningUnits || tp.units || tp.lessons || []).forEach(addUnit));
      else (m?.lessons || []).forEach(addUnit);
    });

    let totalDurationHours = 0, completedDurationHours = 0;
    const counts = { Video: [0,0], Reading: [0,0], Quiz: [0,0], Assignment: [0,0] } as Record<string, number[]>;
    let completedUnits = 0;
    units.forEach((u) => {
      const hours = parseDurationToHours(u.duration || '30 mins');
      totalDurationHours += hours;
      const type = String(u.type || 'Video');
      const bucket = counts[type] || counts.Video; bucket[0]++;
      if (completedSet.has(String(u.id)) || checkpoint?.progressPercent >= 100) {
        completedUnits++; completedDurationHours += hours; bucket[1]++;
      }
    });
    const totalUnits = units.length;
    let percentage = totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0;
    // Server/checkpoint progress (new device, no local lessons) must show too.
    percentage = Math.max(percentage, clampProgressPercent(checkpoint?.progressPercent),
      clampProgressPercent((course as any).progress));
    if (percentage >= 100) { percentage = 100; completedUnits = totalUnits;
      completedDurationHours = totalDurationHours;
      Object.values(counts).forEach((b) => { b[1] = b[0]; }); }
    return { course, totalUnits, completedUnits, totalDurationHours, completedDurationHours,
      totalVideos: counts.Video[0], completedVideos: counts.Video[1],
      totalReadings: counts.Reading[0], completedReadings: counts.Reading[1],
      totalQuizzes: counts.Quiz[0], completedQuizzes: counts.Quiz[1],
      totalAssignments: counts.Assignment[0], completedAssignments: counts.Assignment[1],
      percentage };
  });

  // Analytics Metrics
  const liveHoursCompleted = coursesProgress.reduce((acc, c) => acc + c.completedDurationHours, 0);
  


  // Certificates come from the server; finishing a course issues one here.
  const studentName = userProfile?.name || user?.displayName || '';
  const finishedCourses = coursesProgress.filter((c) => c.percentage === 100).map((c) => c.course as any);
  const {
    certificates: earnedCerts, pending: pendingCerts, loading: certsLoading, listError: certListError,
    retry: retryCertificate, refresh: refreshCertificates,
  } = useMyCertificates(user, finishedCourses, studentName);

  const handleDownloadCertificate = async (cert: Certificate) => {
    setDownloadingCertId(cert.verificationId);
    try {
      await downloadCertificatePdf(user, cert.verificationId);
    } catch (err: any) {
      toast.error(err?.message || 'Certificate PDF download failed. Please try again.');
    } finally {
      setDownloadingCertId(null);
    }
  };

  const handleShareToLinkedIn = (cert: Certificate) => {
    let issueYear = new Date().getFullYear();
    let issueMonth = new Date().getMonth() + 1;
    if (cert.completionDate) {
      try {
        const parsedDate = new Date(cert.completionDate);
        if (!isNaN(parsedDate.getTime())) {
          issueYear = parsedDate.getFullYear();
          issueMonth = parsedDate.getMonth() + 1;
        }
      } catch {}
    }
    const certUrl = `${window.location.origin}/verify-certificate/${cert.verificationId}`;
    const linkedinUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION&name=${encodeURIComponent(cert.courseTitle)}&organizationName=KaizenQ&issueYear=${issueYear}&issueMonth=${issueMonth}&certId=${cert.verificationId}&certUrl=${encodeURIComponent(certUrl)}`;
    window.open(linkedinUrl, '_blank');
  };

  const handleShareToTwitter = (cert: Certificate) => {
    const certUrl = `${window.location.origin}/verify-certificate/${cert.verificationId}`;
    const text = `🏆 I am thrilled to share that I have successfully completed the "${cert.courseTitle}" course on KaizenQ LMS! Check out my verified digital certificate here:`;
    const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(certUrl)}`;
    window.open(twitterUrl, '_blank');
  };

  const handleShareToGitHub = (cert: Certificate) => {
    const certUrl = `${window.location.origin}/verify-certificate/${cert.verificationId}`;
    const badgeMarkdown = `[![KaizenQ Certification](https://img.shields.io/badge/KaizenQ-Certified-${encodeURIComponent(cert.courseTitle.includes('Git') ? 'Git_Mastery' : 'Mastery')}-blue?logo=github)](${certUrl})`;
    navigator.clipboard.writeText(badgeMarkdown);
    toast.success("✨ GitHub README Markdown badge copied to clipboard! Paste it into your profile README.md.");
  };

  const handleCopyVerificationLink = (cert: Certificate) => {
    const certUrl = `${window.location.origin}/verify-certificate/${cert.verificationId}`;
    navigator.clipboard.writeText(certUrl);
    toast.success("📋 Verification link copied to clipboard!");
  };

  // Active courses (progress > 0 and < 100)
  let activeLearningCourses = coursesProgress.filter((c) => c.percentage > 0 && c.percentage < 100);
  if (activeLearningCourses.length === 0 && coursesProgress.length > 0) {
    // suggest first 2 courses as suggestions
    activeLearningCourses = coursesProgress.slice(0, 2);
  }

  const enrolledKeys = new Set(enrolledCourses.map((c: any) => resolveCourseSlug(String(c.slug || c.id))));
  const enrolledAssignments = collectAssignments(
    courses.filter((c: any) => enrolledKeys.has(resolveCourseSlug(String(c.slug || c.id))))
  );

  // Collect Quiz Grades
  const gradedQuizzes: {
    unit: any;
    courseTitle: string;
    scoreData: { score: number; total: number; percentage: number; date: string };
  }[] = [];
  courses.forEach((c) => {
    (c.modules || []).forEach((m: any) => {
      // Direct lessons
      if (m.lessons && Array.isArray(m.lessons)) {
        m.lessons.forEach((u: any) => {
          if (!u) return;
          if (u.type === 'Quiz') {
            try {
              const stored = localStorage.getItem(`lms_quiz_score_${u.id}`);
              if (stored) {
                gradedQuizzes.push({
                  unit: u,
                  courseTitle: c.title,
                  scoreData: JSON.parse(stored)
                });
              }
            } catch {}
          }
        });
      }
      // Nested topics
      if (m.topics && Array.isArray(m.topics)) {
        m.topics.forEach((t: any) => {
          const rawUnits = t.learningUnits || t.units || t.lessons;
          if (rawUnits && Array.isArray(rawUnits)) {
            rawUnits.forEach((u: any) => {
              if (!u) return;
              if (u.type === 'Quiz') {
                try {
                  const stored = localStorage.getItem(`lms_quiz_score_${u.id}`);
                  if (stored) {
                    gradedQuizzes.push({
                      unit: u,
                      courseTitle: c.title,
                      scoreData: JSON.parse(stored)
                    });
                  }
                } catch {}
              }
            });
          }
        });
      }
    });
  });



  // Overall = average over enrolled courses, counting server/enrollment
  // progress too (coursesProgress alone is 0 on a fresh device).
  const overallProgress = enrolledCourses.length
    ? Math.round(enrolledCourses.reduce((sum, e) => {
        const cp = coursesProgress.find((c) => String(c.course.id) === String(e.id)
          || String((c.course as any).slug || '') === String((e as any).slug || e.id));
        return sum + Math.max(cp?.percentage || 0, clampProgressPercent((e as any).progress));
      }, 0) / enrolledCourses.length)
    : 0;
  // Pattern-based ML recommendations: TF-IDF/cosine over course metadata
  // vs the student's enrolled/completed profile, with a reason per course.
  const recommendedCourses = recommendCourses<any>(courses, enrolledCourses, 3);
  // Most recently opened unfinished course leads the dashboard.
  const courseResumes = enrolledCourses
    .map((course: any) => {
      // Enrolment records can carry only a slug; the catalogue has the real name.
      const slug = String(course.slug || course.id);
      const listed: any = courses.find((c: any) => String(c.slug || c.id) === slug || String(c.id) === String(course.id));
      const merged = listed
        ? { ...course, title: listed.title, category: listed.category, duration: listed.duration || course.duration }
        : course;
      return { course: merged, resume: getCourseResume(merged, activeUserId) };
    })
    .sort((a, b) => b.resume.lastOpened - a.resume.lastOpened);
  const currentCourse = courseResumes.find(({ resume }) => resume.progress < 100) ?? null;
  const otherCourses = courseResumes.filter((entry) => entry !== currentCourse);
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  const firstName =
    (userProfile?.name && userProfile.name !== 'Student User' ? userProfile.name.split(' ')[0] : '') ||
    user?.displayName?.split(' ')[0] ||
    'Student';

  return (
    <div className="space-y-6 text-slate-900 dark:text-zinc-100 max-w-6xl mx-auto pt-1 pb-12">
      {/* ------------------- 1. OVERVIEW TAB ------------------- */}
      {currentTab === 'overview' && (
        <div className="space-y-6">
          <DashboardHero
            greeting={greeting}
            firstName={firstName}
            loading={loadingCourses && enrolledCourses.length === 0}
            current={currentCourse}
            hasCourses={enrolledCourses.length > 0}
            streakDays={streakDays}
            overallProgress={overallProgress}
            onAskTutor={openTutor}
          />

          {/* Remaining enrolled courses. Capped so Recommended stays within
              reach on phones; the rest open on request. */}
          {otherCourses.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-heading font-bold text-lg text-slate-900 dark:text-white">Your courses</h2>
                {otherCourses.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCourses((v) => !v)}
                    aria-expanded={showAllCourses}
                    className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {showAllCourses ? 'Show fewer' : `Show all ${otherCourses.length}`}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(showAllCourses ? otherCourses : otherCourses.slice(0, 2)).map(({ course, resume }) => (
                  <EnrolledCourseCard key={String(course.slug || course.id)} course={course} resume={resume} />
                ))}
              </div>
            </section>
          )}

          <QuantumLabCard />

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-heading font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2"><Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />Recommended for you</h2>
              <Link to="/dashboard/courses" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0">View catalog</Link>
            </div>
            {recommendedCourses.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {recommendedCourses.map(({ course, reason }: any) => (
                  <Link key={course.id} to={`/course/${course.slug || course.id}`} className="group rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-sm hover:shadow-lg hover:-translate-y-0.5 transition-all">
                    <CourseCover course={course} compact className="aspect-video w-full" />
                    <div className="p-4 space-y-2">
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 rounded-full">{course.category || 'Course'}</span>
                      <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white leading-snug line-clamp-2">{course.title}</h3>
                      <p className="text-xs text-indigo-600 dark:text-indigo-400 leading-snug line-clamp-2">{reason}</p>
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                        <span>{course.level || 'All levels'}</span>
                        {typeof course.price === 'number' && <span className="font-bold text-slate-900 dark:text-white">{course.price === 0 ? 'Free' : `₹${course.price}`}</span>}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-live="polite">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
                    <div className={`h-24 rounded-xl bg-slate-100 dark:bg-zinc-800 ${courses.length === 0 ? 'animate-pulse' : ''}`} />
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      {courses.length === 0
                        ? 'Loading recommendations for you…'
                        : 'No new recommendations yet — explore the catalog to find your next course.'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span>Enrolled Courses</span>
                <BookOpen className="w-4 h-4 text-slate-400" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-heading font-bold text-2xl text-slate-900 dark:text-white">
                  {enrolledCourses.length}
                </span>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  {enrolledCourses.length > 0 ? 'Active' : 'Ready'}
                </span>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span>Completed Tracks</span>
                <CheckCircle2 className="w-4 h-4 text-slate-400" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-heading font-bold text-2xl text-slate-900 dark:text-white">
                  {completedCoursesCount}
                </span>
                <span className="text-[11px] font-medium text-slate-500">
                  of {enrolledCourses.length || courses.length}
                </span>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span>Certificates</span>
                <Award className="w-4 h-4 text-slate-400" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-heading font-bold text-2xl text-slate-900 dark:text-white">
                  {earnedCerts.length}
                </span>
                <Link
                  to="/dashboard?tab=certificates"
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  {earnedCerts.length > 0 ? 'View all' : 'Unlock at 100%'}
                </Link>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span>Learning Time</span>
                <Clock className="w-4 h-4 text-slate-400" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-heading font-bold text-2xl text-slate-900 dark:text-white">
                  {courseTimeService.formatSecondsToReadable(realtimeSec || Math.round(liveHoursCompleted * 3600))}
                </span>
                <span className="text-[11px] font-medium text-slate-500">Logged</span>
              </div>
            </div>
          </div>

          {/* OVERVIEW MAIN CONTENT */}
          {/* Instructor Mode: Student Roster & Profile Cards Widget */}
          {userProfile?.role === 'instructor' && (
            <div className="bg-white dark:bg-zinc-900 border border-sky-200 dark:border-zinc-800 rounded-3xl p-6 shadow-sm space-y-5 font-['Sora']">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
                <div>
                  <h3 className="font-heading font-extrabold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                    <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    <span>Enrolled Students & Learner Profiles</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 font-medium">
                    Real-time student roster, profile pictures, academic progress, and learning telemetry.
                  </p>
                </div>
                <Link
                  to="/admin/students"
                  className="px-4 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold text-xs flex items-center gap-1.5 transition-all w-fit cursor-pointer"
                >
                  <span>View Full Roster ({allStudents.length})</span>
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>

              {allStudents.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-6 text-center">Loading enrolled students telemetry...</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {allStudents.slice(0, 6).map((student) => {
                    const isGithub = student.provider === 'github.com' || Boolean(student.photoURL?.includes('github')) || student.githubUsername;
                    return (
                      <div
                        key={student.id || student.uid}
                        className="p-4 rounded-2xl border border-sky-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-800/50 space-y-3 hover:border-blue-300 dark:hover:border-blue-600 transition-all group"
                      >
                        <div className="flex items-center gap-3">
                          {/* Student Profile Image */}
                          <div className="relative shrink-0">
                            {student.photoURL ? (
                              <img loading="lazy" decoding="async"
                                src={student.photoURL}
                                alt={student.name}
                                className="w-12 h-12 rounded-full object-cover border-2 border-blue-400 shadow-md shadow-blue-500/10 group-hover:scale-105 transition-transform"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-full bg-linear-to-r from-blue-500 to-indigo-600 text-white flex items-center justify-center font-extrabold text-base shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
                                {student.name ? student.name.charAt(0).toUpperCase() : 'S'}
                              </div>
                            )}
                            {isGithub ? (
                              <span className="absolute -bottom-1 -right-1 text-xs" title="GitHub Account">🐱</span>
                            ) : (
                              <span className="absolute -bottom-1 -right-1 text-xs" title="Email Verified Student">✉️</span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-1">
                              <h4 className="font-bold text-xs text-slate-900 dark:text-zinc-100 truncate group-hover:text-blue-600">
                                {student.name}
                              </h4>
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                                {student.hasLearningScore ? `${student.learningScore}%` : 'New'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{student.email}</p>
                            <p className="text-[10px] text-slate-400 dark:text-zinc-500 font-medium">
                              {student.branch || 'AI Foundations'} • {student.year || '1st Year'}
                            </p>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div className="space-y-1 pt-1 border-t border-slate-200/60 dark:border-zinc-700/60">
                          <div className="flex justify-between text-[10px] font-semibold text-slate-600 dark:text-zinc-400">
                            <span>Learning Telemetry</span>
                            <span className="text-blue-600 dark:text-blue-400 font-mono font-bold">{student.hasLearningScore ? `${student.learningScore}% score` : 'No score yet'}</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 dark:bg-zinc-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-linear-to-r from-blue-500 to-indigo-600 rounded-full"
                              style={{ width: `${student.hasLearningScore ? student.learningScore : 0}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ------------------- 2. QUIZZES & GRADEBOOK TAB ------------------- */}
      {currentTab === 'assignments' && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <StudentAssignmentList
            assignments={enrolledAssignments}
            submissions={mySubmissions}
            onOpen={(a) => setSelectedAssignmentForPortal({
              id: String(a.unit.id),
              title: a.unit.title,
              courseId: String(a.courseId),
              courseTitle: a.courseTitle,
              dueDate: a.unit.assignmentDeadline || undefined,
              instructions: a.unit.assignmentInstructions || undefined,
              maxMarks: a.unit.assignmentMaxMarks || undefined,
            })}
          />

          {/* Graded Quizzes Log */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900/90 space-y-4 shadow-3xs transition-colors">
            <h3 className="font-heading font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              <span>Interactive Quiz Scores Gradebook</span>
            </h3>

            {gradedQuizzes.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1">
                <FileCheck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 italic">No quiz grades recorded yet</h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-normal font-medium max-w-xs mx-auto">
                  Take a simulation quiz in student preview mode inside any course syllabus to record scores here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200/60 dark:border-slate-800 rounded-2xl shadow-3xs">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-400 font-bold uppercase tracking-wider bg-slate-50/50 dark:bg-slate-950/50">
                      <th className="py-3.5 px-4">Quiz Name</th>
                      <th className="py-3.5 px-4">Course Track</th>
                      <th className="py-3.5 px-4">Attempt Date</th>
                      <th className="py-3.5 px-4">Scored Marks</th>
                      <th className="py-3.5 px-4">Grade Percentage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                    {gradedQuizzes.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-slate-100">{item.unit.title}</td>
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">{item.courseTitle}</td>
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 font-mono">{item.scoreData.date}</td>
                        <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 font-mono">{item.scoreData.score} / {item.scoreData.total}</td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 rounded font-mono font-bold ${
                            item.scoreData.percentage >= 70
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
                          }`}>
                            {item.scoreData.percentage}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------- 4. CERTIFICATES TAB ------------------- */}
      {currentTab === 'certificates' && (() => {
        const inProgressCerts = coursesProgress.filter((c) => c.percentage > 0 && c.percentage < 100);

        return (
          <div className="space-y-6 text-slate-800 dark:text-slate-100">
            <h1 className="font-heading font-bold text-2xl text-slate-900 dark:text-white tracking-tight">
              Certificates
            </h1>

            {/* Two Simple Click Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 sm:inline-flex sm:p-1 sm:rounded-full sm:bg-slate-100 sm:dark:bg-zinc-900 sm:border sm:border-slate-200 sm:dark:border-zinc-800 max-w-full">
              <button
                type="button"
                onClick={() => setCertTab('completed')}
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer border sm:border-0 ${
                  certTab === 'completed'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 sm:bg-transparent border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Completed Certificates ({earnedCerts.length})
              </button>
              <button
                type="button"
                onClick={() => setCertTab('in-progress')}
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer border sm:border-0 ${
                  certTab === 'in-progress'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 sm:bg-transparent border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                In Progress Certificates ({inProgressCerts.length})
              </button>
            </div>

            {certTab === 'completed' && certListError && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <span>{certListError}</span>
                <button type="button" onClick={refreshCertificates} className="font-semibold underline cursor-pointer">
                  Try again
                </button>
              </div>
            )}

            {certTab === 'completed' ? (
              earnedCerts.length + pendingCerts.length === 0 ? (
                <div className="p-10 text-center border border-slate-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-900 space-y-2">
                  <Award className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {certsLoading ? 'Loading your certificates…' : 'No completed certificates yet'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-sm mx-auto">
                    Complete 100% of a course to unlock your verified certificate.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {pendingCerts.map((item) => (
                    <div
                      key={item.courseId}
                      className="p-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white line-clamp-2" title={item.courseTitle}>
                          {item.courseTitle}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-zinc-400" role="status">
                          {item.error || 'Preparing your certificate…'}
                        </p>
                      </div>
                      {item.error && (
                        <button
                          type="button"
                          onClick={() => retryCertificate(item.courseId)}
                          className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
                        >
                          Try again
                        </button>
                      )}
                    </div>
                  ))}
                  {earnedCerts.map((cert) => (
                    <div
                      key={cert.id}
                      className="p-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full inline-block">
                          Completed
                        </span>
                        <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white line-clamp-2" title={cert.courseTitle}>
                          {cert.courseTitle}
                        </h3>
                        <div className="space-y-1 text-xs text-slate-500 dark:text-zinc-400 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <span>Certificate ID</span>
                            <span className="font-mono text-slate-800 dark:text-zinc-200 font-semibold">
                              {cert.verificationId}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Issued</span>
                            <span className="font-medium text-slate-800 dark:text-zinc-200">
                              {cert.completionDate}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => setActivePreviewCert(cert)}
                          className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>View Certificate</span>
                        </button>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleDownloadCertificate(cert)}
                            disabled={downloadingCertId === cert.verificationId}
                            className="py-2 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{downloadingCertId === cert.verificationId ? 'Downloading…' : 'PDF'}</span>
                          </button>
                          <a
                            href={`/verify-certificate/${cert.verificationId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="py-2 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Verify</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : inProgressCerts.length === 0 ? (
              <div className="p-10 text-center border border-slate-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-900 space-y-2">
                <Clock className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  No certificates in progress
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-sm mx-auto">
                  Start learning any course to track certificate progress here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {inProgressCerts.map((item) => (
                  <div
                    key={item.course.id}
                    className="p-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 rounded-full inline-block">
                        In Progress
                      </span>
                      <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white line-clamp-2">
                        {item.course.title}
                      </h3>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                          <span>Completion</span>
                          <span className="font-semibold text-slate-900 dark:text-white">{item.percentage}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${item.percentage}%` }} />
                        </div>
                      </div>

                      <Link
                        to={`/course/${item.course.slug || item.course.id}`}
                        className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Continue Course</span>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* ------------------- 12. RESUME BUILDER TAB ------------------- */}
      {currentTab === 'resume-builder' && (
        <ResumeBuilder mode="preview" />
      )}

      {/* ------------------- 12B. DEVELOPER PORTFOLIO BUILDER TAB ------------------- */}
      {(currentTab === 'portfolio-builder' || currentTab === 'portfolio') && (
        <PortfolioBuilder mode="preview" />
      )}

      {/* ------------------- 14. PRACTICE HUB TAB ------------------- */}
      {currentTab === 'practice-hub' && (
        <PracticeHub />
      )}

      {/* ------------------- 15. INTERVIEW PREP TAB ------------------- */}
      {currentTab === 'interview-prep' && (
        <InterviewPrep />
      )}

      {/* ------------------- 16. INTERNSHIPS & APPLICATIONS TAB ------------------- */}
      {(currentTab === 'internships' || currentTab === 'applications') && (
        <StudentInternshipsTab />
      )}

      {/* ------------------- 17. QUANTUM LAB TAB ------------------- */}
      {currentTab === 'quantum-lab' && (
        <QuantumLabTab />
      )}

      {/* ------------------- SETTINGS REDIRECT ------------------- */}
      {currentTab === 'settings' && (
        <Navigate to="/settings" replace />
      )}

      {/* ----------------- CERTIFICATE PREVIEW MODAL ----------------- */}
      {activePreviewCert && (
        <CertificatePreviewModal
          certificate={activePreviewCert}
          onClose={() => setActivePreviewCert(null)}
        />
      )}

      {activePlayerCourse && (
        <CoursePlayerModal
          course={activePlayerCourse}
          initialSubtopicId={playerInitialSubtopicId}
          initialNotesOpen={playerInitialNotesOpen}
          initialTab={playerInitialTab}
          onClose={() => {
            setActivePlayerCourse(null);
            setPlayerInitialSubtopicId(undefined);
            setPlayerInitialNotesOpen(false);
            setPlayerInitialTab(undefined);
          }}
        />
      )}

      {selectedAssignmentForPortal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl overflow-hidden shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col">
            <div className="overflow-y-auto">
              <AssignmentPortal
                assignmentId={selectedAssignmentForPortal.id}
                assignmentTitle={selectedAssignmentForPortal.title}
                courseId={selectedAssignmentForPortal.courseId}
                courseTitle={selectedAssignmentForPortal.courseTitle}
                dueDate={selectedAssignmentForPortal.dueDate}
                instructions={selectedAssignmentForPortal.instructions}
                maxMarks={selectedAssignmentForPortal.maxMarks}
                passingMarks={Math.round((selectedAssignmentForPortal.maxMarks || 100) * 0.7)}
                onClose={() => setSelectedAssignmentForPortal(null)}
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
