import React, { useState, useEffect } from 'react';
import { lazyWithRecovery } from '@/lib/chunkRecovery';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  ShieldCheck,
  Sparkles,
  Star,
  Terminal,
} from 'lucide-react';
import { toast } from 'sonner';
import { courseService } from '@/services/courseService';
import type { ICourse } from '../../../shared/types/course';
import { SEOHead } from '@/components/seo/SEOHead';
import { OrganizationSchema, CoFounderSchema } from '@/components/seo/StructuredData';
import { useAuth } from '@/contexts/AuthContext';
import { getOptimizedImageUrl } from '@/utils/imageOptimizer';

const CheckoutModal = lazyWithRecovery(() =>
  import('../components/courses/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);

const getCourseImage = (course: any): string => {
  const t = (course.title || '').toLowerCase();
  const cat = (course.category || '').toLowerCase();

  if (t.includes('linux') || cat.includes('linux') || t.includes('os') || t.includes('shell'))
    return 'https://images.unsplash.com/photo-1629654297299-c8506221ca97?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('git') || t.includes('github'))
    return 'https://images.unsplash.com/photo-1556075798-4825dfaaf498?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('c programming') || t.includes('c language') || t.includes('dsa') || t.includes('data structure'))
    return 'https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('python') || t.includes('ai') || t.includes('machine learning'))
    return 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('java') || t.includes('spring') || t.includes('backend'))
    return 'https://images.unsplash.com/photo-1504639725590-34d0984388bd?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('sql') || t.includes('dbms') || t.includes('database'))
    return 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('react') || t.includes('web') || t.includes('javascript') || t.includes('frontend'))
    return 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&fm=webp&q=85';
  if (t.includes('devops') || t.includes('cloud') || t.includes('kubernetes') || t.includes('docker'))
    return 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=900&fm=webp&q=85';

  const rawThumb =
    course.thumbnail ||
    course.thumbnailUrl ||
    course.imageUrl ||
    course.image ||
    course.coverImage ||
    course.banner;
  if (
    rawThumb &&
    typeof rawThumb === 'string' &&
    rawThumb.trim() !== '' &&
    !rawThumb.includes('placeholder') &&
    !rawThumb.startsWith('/assets/images/')
  ) {
    return rawThumb;
  }

  return 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=900&fm=webp&q=85';
};

const HERO_SMASH_TITLES = [
  'Engineering Mastery',
  'Internships',
  'In-Browser Coding Labs',
  'Verified Credentials',
];

const CHAR_SPLIT_OFFSETS = [
  { sx: '-18px', sy: '-24px', rot: '-14deg' },
  { sx: '14px', sy: '-28px', rot: '12deg' },
  { sx: '-10px', sy: '22px', rot: '-10deg' },
  { sx: '20px', sy: '18px', rot: '16deg' },
  { sx: '0px', sy: '-30px', rot: '8deg' },
  { sx: '-22px', sy: '10px', rot: '-16deg' },
];

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [featuredCourses, setFeaturedCourses] = useState<ICourse[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);

  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutCourses, setCheckoutCourses] = useState<{ id: string; title: string }[]>([]);
  const [checkoutPrice, setCheckoutPrice] = useState(0);

  const [heroTitleIndex, setHeroTitleIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setHeroTitleIndex((prev) => (prev + 1) % HERO_SMASH_TITLES.length);
    }, 3600);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const fetchPreviewCourses = async () => {
      try {
        const result = await courseService.getCourses({ status: 'published', limit: 12 });
        const list = (result.courses || []).filter(
          (c) => (c.status === 'published' || !c.status) && c.visibility !== 'private'
        );
        setFeaturedCourses(list.slice(0, 6));
      } catch (err) {
        console.warn('Failed to load preview courses:', err);
      } finally {
        setLoadingCourses(false);
      }
    };
    fetchPreviewCourses();
  }, []);

  const handlePracticeClick = (e: React.MouseEvent) => {
    if (!user) {
      e.preventDefault();
      toast.info('Please sign in to open the Practice IDE.');
      navigate('/auth/login?redirect=%2Fdashboard%2Fpractice-lab');
    }
  };

  return (
    <div className="space-y-8">
      <SEOHead
        title="KaizenQ — Engineering Courses, Internships & Verified Certificates"
        description="Learn core computer science, practice in browser labs, join mentored internships, and earn verifiable credentials with KaizenQ by Shaivika IT Technologies."
      />
      <OrganizationSchema />
      <CoFounderSchema />

      {/* 1. Hero Section — Next-Gen 3D Orbital Stage & Aurora Mesh */}
      <section className="relative py-8 sm:py-12 lg:py-16 flex items-center overflow-hidden rounded-3xl">
        {/* Subtle dot grid pattern fading softly at edges */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-65 dark:opacity-45"
          style={{
            backgroundImage: 'radial-gradient(rgba(99, 102, 241, 0.24) 1.25px, transparent 1.25px)',
            backgroundSize: '24px 24px',
            maskImage: 'radial-gradient(ellipse 85% 75% at 50% 50%, black 35%, transparent 85%)',
            WebkitMaskImage: 'radial-gradient(ellipse 85% 75% at 50% 50%, black 35%, transparent 85%)',
          }}
        />

        <div className="relative z-10 w-full px-3 sm:px-6">
          <div className="flex flex-col lg:flex-row items-center justify-between gap-10 lg:gap-12">
            {/* Left Side: Title + Bubble & Smash Dynamic Headline */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 text-center lg:text-left space-y-5"
            >
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full kq-glass-card text-indigo-700 dark:text-indigo-300 text-xs font-semibold tracking-wide">
                <span className="w-2 h-2 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 animate-ping" />
                <span>KaizenQ &bull; Shaivika IT Technologies</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight text-slate-950 dark:text-white leading-[1.1]">
                Build Real Skills With{' '}
                <span className="block mt-2 min-h-[1.25em]">
                  <span key={heroTitleIndex} className="inline-flex flex-wrap justify-center lg:justify-start gap-x-[0.26em]">
                    {HERO_SMASH_TITLES[heroTitleIndex].split(' ').map((word, wIdx) => (
                      <span key={wIdx} className="inline-flex whitespace-nowrap">
                        {word.split('').map((char, cIdx) => {
                          const globalIdx = wIdx * 8 + cIdx;
                          const offset = CHAR_SPLIT_OFFSETS[globalIdx % CHAR_SPLIT_OFFSETS.length];
                          return (
                            <span
                              key={cIdx}
                              style={
                                {
                                  '--sx': offset.sx,
                                  '--sy': offset.sy,
                                  '--rot': offset.rot,
                                  animationDelay: `${globalIdx * 26}ms`,
                                } as React.CSSProperties
                              }
                              className="kq-char-bubble-smash relative bg-gradient-to-r from-blue-600 via-violet-600 via-pink-500 to-cyan-500 dark:from-blue-400 dark:via-violet-400 dark:to-cyan-300 bg-clip-text text-transparent"
                            >
                              {char}
                              <span aria-hidden="true" className="kq-char-particle kq-p1" />
                              <span aria-hidden="true" className="kq-char-particle kq-p2" />
                              <span aria-hidden="true" className="kq-char-particle kq-p3" />
                            </span>
                          );
                        })}
                      </span>
                    ))}
                  </span>
                </span>
              </h1>

              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                Structured engineering tracks, mentored internship cohorts, in-browser coding labs, AI tutoring, and QR-verifiable certificates.
              </p>

              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
                <Link
                  to="/courses"
                  className="kq-btn-glow inline-flex items-center gap-2 px-6 py-3 rounded-full text-white text-sm font-bold"
                >
                  <span>Browse Courses</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/careers"
                  className="kq-glass-card inline-flex items-center gap-2 px-6 py-3 rounded-full text-slate-800 dark:text-slate-100 text-sm font-semibold hover:border-indigo-400/50 transition-all hover:-translate-y-0.5"
                >
                  <span>Explore Internships</span>
                </Link>
              </div>

              {/* Capability Highlight Strip */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 pt-2">
                {[
                  { icon: Terminal, label: 'In-Browser Sandboxes', color: 'text-cyan-500' },
                  { icon: Sparkles, label: 'AI Studio Mentor', color: 'text-violet-500' },
                  { icon: ShieldCheck, label: 'QR Credentials', color: 'text-emerald-500' },
                ].map((pill) => {
                  const Icon = pill.icon;
                  return (
                    <span
                      key={pill.label}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                    >
                      <Icon className={`w-3.5 h-3.5 ${pill.color}`} />
                      <span>{pill.label}</span>
                    </span>
                  );
                })}
              </div>
            </motion.div>

            {/* Right Side: 3D Orbital Stage + Floating Glass Cards */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="shrink-0 flex items-center justify-center lg:pr-6 py-4"
            >
              <div className="relative w-72 h-72 sm:w-84 sm:h-84 flex flex-col items-center justify-center select-none group">
                {/* Multi-layer Aurora Glow Aura */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full blur-2xl opacity-75 dark:opacity-90 transform-gpu"
                  style={{
                    background:
                      'radial-gradient(circle at 35% 35%, rgba(59,130,246,0.34), rgba(124,58,237,0.24) 45%, rgba(236,72,153,0.18) 70%, transparent 82%)',
                  }}
                />

                {/* Orbital Dashed Ring */}
                <div
                  aria-hidden="true"
                  className="kq-orbit-ring pointer-events-none absolute inset-3 rounded-full border border-dashed border-indigo-400/40 dark:border-cyan-400/30"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-9 rounded-full border border-violet-400/20 dark:border-violet-400/20"
                />

                {/* Floating 3D Tech Badges */}
                <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl kq-glass-card text-[11px] font-bold text-slate-800 dark:text-white absolute -top-1 right-2 z-20 kq-float-3d">
                  <Cpu className="w-3.5 h-3.5 text-cyan-500" />
                  <span>AI Tutor</span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl kq-glass-card text-[11px] font-bold text-slate-800 dark:text-white absolute bottom-6 -left-4 z-20 kq-float-3d [animation-delay:1.2s]">
                  <Layers className="w-3.5 h-3.5 text-fuchsia-500" />
                  <span>Linux &amp; K8s</span>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl kq-glass-card text-[11px] font-bold text-slate-800 dark:text-white absolute bottom-2 right-0 z-20 kq-float-3d [animation-delay:2.1s]">
                  <Award className="w-3.5 h-3.5 text-emerald-500" />
                  <span>QR Verified</span>
                </div>

                {/* Center 3D Floating Logo */}
                <div className="relative z-10 kq-float-3d transition-transform duration-300 group-hover:scale-105">
                  <img
                    src="/brand/kaizenq-logo.webp"
                    alt="KaizenQ"
                    width="224"
                    height="224"
                    fetchPriority="high"
                    decoding="async"
                    draggable={false}
                    className="w-44 h-44 sm:w-52 sm:h-52 object-contain select-none"
                    style={{
                      filter:
                        'drop-shadow(0 14px 32px rgba(99,102,241,0.38)) drop-shadow(0 4px 12px rgba(6,182,212,0.20))',
                    }}
                  />
                </div>

                <span className="relative z-10 mt-2 text-[14px] sm:text-[15px] font-bold tracking-[0.34em] uppercase kq-gradient-text">
                  KAIZEN Q
                </span>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* 2. What We Provide (4-Panel Vertical Showcase) */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.45 }}
        className="space-y-4"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-950 dark:text-white tracking-tight">
            What We Provide
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Everything learners need from foundational modules to verified project credentials
          </p>
        </div>

        <ul className="kq-provide-panels">
          <li className="kq-provide-panel">
            <img
              src="https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=800&fm=webp&q=80"
              alt="Structured Courses"
              loading="lazy"
              className="kq-provide-panel-bg"
            />
            <Link to="/courses" className="kq-provide-panel-link">
              <div className="kq-provide-panel-title">
                <h3 className="text-sm sm:text-base font-bold tracking-tight">
                  Structured Courses
                </h3>
                <BookOpen className="w-5 h-5 shrink-0" />
              </div>
              <div className="kq-provide-panel-desc">
                <p className="text-xs text-slate-200 leading-relaxed">
                  Module-by-module tracks covering Linux, Git, DBMS, Java, Python, React, and Kubernetes.
                </p>
              </div>
            </Link>
          </li>

          <li className="kq-provide-panel">
            <img
              src="https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=800&fm=webp&q=80"
              alt="Internships"
              loading="lazy"
              className="kq-provide-panel-bg"
            />
            <Link to="/careers" className="kq-provide-panel-link">
              <div className="kq-provide-panel-title">
                <h3 className="text-sm sm:text-base font-bold tracking-tight">
                  Internships
                </h3>
                <Briefcase className="w-5 h-5 shrink-0" />
              </div>
              <div className="kq-provide-panel-desc">
                <p className="text-xs text-slate-200 leading-relaxed">
                  Hands-on engineering cohorts with milestone deliverables, code reviews, and completion letters.
                </p>
              </div>
            </Link>
          </li>

          <li className="kq-provide-panel">
            <img
              src="https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=800&fm=webp&q=80"
              alt="Practice IDE and Labs"
              loading="lazy"
              className="kq-provide-panel-bg"
            />
            <Link
              to="/dashboard/practice-lab"
              onClick={handlePracticeClick}
              className="kq-provide-panel-link"
            >
              <div className="kq-provide-panel-title">
                <h3 className="text-sm sm:text-base font-bold tracking-tight">
                  Practice IDE &amp; Labs
                </h3>
                <Terminal className="w-5 h-5 shrink-0" />
              </div>
              <div className="kq-provide-panel-desc">
                <p className="text-xs text-slate-200 leading-relaxed">
                  Run Java, Python, SQL, and Linux commands directly in the browser with instant feedback.
                </p>
              </div>
            </Link>
          </li>

          <li className="kq-provide-panel">
            <img
              src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=800&fm=webp&q=80"
              alt="Verified Certificates"
              loading="lazy"
              className="kq-provide-panel-bg"
            />
            <Link to="/verify-certificate" className="kq-provide-panel-link">
              <div className="kq-provide-panel-title">
                <h3 className="text-sm sm:text-base font-bold tracking-tight">
                  Verified Certificates
                </h3>
                <Award className="w-5 h-5 shrink-0" />
              </div>
              <div className="kq-provide-panel-desc">
                <p className="text-xs text-slate-200 leading-relaxed">
                  Printable A4 digital certificates backed by unique verification IDs for instant employer checks.
                </p>
              </div>
            </Link>
          </li>
        </ul>
      </motion.section>

      {/* 3. Featured Courses Preview (Static catalog preview, zero user progress) */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.1 }}
        transition={{ duration: 0.45 }}
        className="space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white tracking-tight">
              Popular Courses
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preview our core engineering tracks or explore the complete catalog
            </p>
          </div>
          <Link
            to="/courses"
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            <span>View all courses</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loadingCourses ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="h-40 rounded-lg bg-slate-100 dark:bg-slate-800" />
                <div className="h-4 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-5 w-4/5 rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {featuredCourses.map((course) => {
              const price = course.price; // no fabricated default price (audit M4)
              const courseId = course.id || course.slug;
              return (
                <div
                  key={courseId}
                  onClick={() => navigate(`/course/${course.slug || courseId}`)}
                  className="kq-course-card cursor-pointer"
                >
                  <Link
                    to={`/course/${course.slug || courseId}`}
                    className="kq-course-card-media"
                  >
                    <img
                      src={getOptimizedImageUrl(getCourseImage(course), { width: 800, quality: 85 })}
                      alt={course.title}
                      loading="lazy"
                    />
                  </Link>

                  <section className="kq-course-card-body">
                    <h3 className="kq-course-card-title line-clamp-1">
                      <Link
                        to={`/course/${course.slug || courseId}`}
                        className="hover:underline"
                      >
                        {course.title}
                      </Link>
                    </h3>

                    <p className="kq-course-card-desc line-clamp-2">
                      {course.shortDescription || course.description}
                    </p>

                    <div className="kq-course-card-footer">
                      <div className="kq-course-card-tag flex items-center gap-2.5 text-xs">
                        {typeof price === 'number' && (
                          <span className="font-bold text-sm">
                            {price === 0 ? 'Free' : `₹${price}`}
                          </span>
                        )}
                        {typeof course.rating === 'number' && course.rating > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            {course.rating.toFixed(1)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 font-semibold">New</span>
                        )}
                        {course.duration && (
                          <span className="inline-flex items-center gap-1 text-[11px] opacity-70">
                            <Clock className="w-3 h-3" />
                            {course.duration}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!user) {
                            toast.info('Please sign in to enroll in this course.');
                            navigate(`/auth/login?redirect=${encodeURIComponent(`/courses/${course.slug || courseId}`)}`);
                            return;
                          }
                          if (typeof price !== 'number') {
                            navigate(`/course/${course.slug || courseId}`);
                            return;
                          }
                          setCheckoutCourses([{ id: courseId, title: course.title }]);
                          setCheckoutPrice(price);
                          setIsCheckoutOpen(true);
                        }}
                        className="kq-course-card-btn"
                      >
                        Enroll
                      </button>
                    </div>
                  </section>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* 4. Internships & Certificate Verification Summary */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.45 }}
        className="grid grid-cols-1 md:grid-cols-2 gap-5"
      >
        <div className="kq-glass-card kq-card-3d rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-sm">
                <Briefcase className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Internship Programs
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Apply for structured cohorts in Full-Stack Web Development, AI/ML, Data Science, Cloud &amp; DevOps, and UI/UX Design. Sign in to submit applications and track milestones.
            </p>
            <ul className="space-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>8–12 week project deliverables with mentor feedback</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Verified completion certificates upon milestone sign-off</span>
              </li>
            </ul>
          </div>

          <Link
            to="/careers#internships-hero"
            className="w-fit px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>View Internship Openings</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="kq-glass-card kq-card-3d rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white flex items-center justify-center shadow-sm">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Certificate Verification Registry
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Every course and internship certificate issued on KaizenQ carries a unique credential ID. Recruiters and institutions can verify authenticity online in seconds.
            </p>
            <ul className="space-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Unlocked automatically upon 100% syllabus completion</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Instant public verification &amp; clean PDF printing</span>
              </li>
            </ul>
          </div>

          <Link
            to="/verify-certificate"
            className="w-fit px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Verify a Certificate ID</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </motion.section>

      {/* 5. About Us Strip */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.45 }}
        className="kq-glass-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 max-w-2xl">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-pink-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">
              About KaizenQ &amp; Shaivika IT Technologies
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Built to make technical education practical and verifiable — combining structured software engineering courses, browser-based practice labs, and real project mentorship in one clean platform.
            </p>
          </div>
        </div>
        <a
          href="https://www.shaivikaittechnologies.in"
          target="_blank"
          rel="noopener noreferrer"
          className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-indigo-300 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0 w-fit transition-colors"
        >
          Visit Company Site →
        </a>
      </motion.section>

      {isCheckoutOpen && (
        <React.Suspense fallback={null}>
          <CheckoutModal
            isOpen={isCheckoutOpen}
            onClose={() => setIsCheckoutOpen(false)}
            courses={checkoutCourses}
            totalPrice={checkoutPrice}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default LandingPage;
