import React, { useState, useEffect, useMemo } from 'react';
import { lazyWithRecovery } from '@/lib/chunkRecovery';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Clock,
  GraduationCap,
  Search,
  Star,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Lottie } from 'lottie-react';
import type { ICourse, CourseLevel } from '../../../../shared/types/course';
import { courseService } from '../../services/courseService';
import { useCourses } from '../../contexts/CourseContext';
import { useAuth } from '../../contexts/AuthContext';
import { SEOHead } from '../../components/seo/SEOHead';
import { getOptimizedImageUrl } from '@/utils/imageOptimizer';

const CheckoutModal = lazyWithRecovery(() =>
  import('../../components/courses/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);

type CourseTab = 'all' | 'systems' | 'fullstack' | 'free';

const getCourseImage = (course: any): string => {
  const rawThumb =
    course.thumbnail ||
    course.thumbnailUrl ||
    course.imageUrl ||
    course.image ||
    course.coverImage ||
    course.banner;
  if (rawThumb && typeof rawThumb === 'string' && rawThumb.trim() !== '' && !rawThumb.includes('placeholder')) {
    return rawThumb;
  }
  const t = (course.title || '').toLowerCase();
  const cat = (course.category || '').toLowerCase();
  if (t.includes('linux') || cat.includes('linux')) return '/assets/images/linux_course_thumbnail.webp';
  if (t.includes('git') || t.includes('github')) return '/assets/images/github_course_banner.webp';
  if (t.includes('c programming') || t.includes('c language')) return '/assets/images/c_course_thumbnail.webp';
  if (t.includes('python')) return '/assets/images/python_course_thumbnail.webp';
  if (t.includes('java')) return '/assets/images/java_course_thumbnail.webp';
  if (t.includes('react') || t.includes('web') || t.includes('javascript'))
    return 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?auto=format&fit=crop&w=500&fm=webp&q=80';
  if (t.includes('devops') || t.includes('cloud') || t.includes('kubernetes'))
    return 'https://images.unsplash.com/photo-1667372393119-3d4c48d07fc9?auto=format&fit=crop&w=500&fm=webp&q=80';
  return 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=500&fm=webp&q=80';
};

export const CoursesList: React.FC = () => {
  const { courses: contextCourses, refreshCourses } = useCourses();
  const [contextLoading, setContextLoading] = useState(true);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeUserId = user?.uid || 'default_student';

  const [activeTab, setActiveTab] = useState<CourseTab>('all');
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedLevel, setSelectedLevel] = useState<CourseLevel | 'ALL'>('ALL');
  const [selectedPrice, setSelectedPrice] = useState<'ALL' | 'FREE' | 'PAID'>('ALL');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'rating'>('featured');
  const [visibleCount, setVisibleCount] = useState(24);

  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutCourses, setCheckoutCourses] = useState<{ id: string; title: string }[]>([]);
  const [checkoutPrice, setCheckoutPrice] = useState(0);

  useEffect(() => {
    refreshCourses().finally(() => setContextLoading(false));
  }, []);

  // Lifetime access: hydrate enrollments from Firestore so an enrolled
  // course shows Continue (never Enroll/payment again) on any device,
  // even when localStorage is empty.
  const [, setEnrollmentsTick] = useState(0);
  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    courseService.getEnrolledCourses(user.uid)
      .then(() => { if (active) setEnrollmentsTick((v) => v + 1); })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.uid]);

  useEffect(() => {
    const q = searchParams.get('q') || '';
    setSearchQuery(q);
  }, [searchParams]);

  const [coursesLottieData, setCoursesLottieData] = useState<object | null>(null);

  useEffect(() => {
    let active = true;
    fetch('https://lottie.host/ee02bc0f-ec34-4923-9dc8-5860dbea9372/bl8saytboR.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setCoursesLottieData(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const publishedCourses: ICourse[] = useMemo(() => {
    return contextCourses
      .filter((c: any) => {
        // Hide courses with no lessons/modules from students.
        const modules = Array.isArray(c?.modules) ? c.modules : [];
        const lessonCount = modules.reduce(
          (sum: number, m: any) =>
            sum +
            (Array.isArray(m?.lessons) ? m.lessons.length : 0) +
            (Array.isArray(m?.topics)
              ? m.topics.reduce(
                  (s: number, t: any) =>
                    s + (Array.isArray(t?.learningUnits) ? t.learningUnits.length : Array.isArray(t?.lessons) ? t.lessons.length : 0),
                  0
                )
              : 0),
          0
        );
        return lessonCount > 0 || (c?.modulesCount ?? 0) > 0 || (Array.isArray(c?.syllabus) && c.syllabus.length > 0);
      })
      .map((c) => courseService.normalizeCourseToICourse(c))
      .filter((c) => (c.status || '').toLowerCase() === 'published');
  }, [contextCourses]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    publishedCourses.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    return Array.from(set).sort();
  }, [publishedCourses]);

  const filteredCourses = useMemo(() => {
    let list = [...publishedCourses];

    if (activeTab === 'free') {
      list = list.filter((c) => c.price === 0);
    } else if (activeTab === 'systems') {
      list = list.filter((c) => {
        const hay = `${c.category || ''} ${c.title}`.toLowerCase();
        return hay.includes('linux') || hay.includes('kubernetes') || hay.includes('git') || hay.includes('cloud');
      });
    } else if (activeTab === 'fullstack') {
      list = list.filter((c) => {
        const hay = `${c.category || ''} ${c.title}`.toLowerCase();
        return (
          hay.includes('react') ||
          hay.includes('node') ||
          hay.includes('web') ||
          hay.includes('java') ||
          hay.includes('python') ||
          hay.includes('javascript') ||
          hay.includes('database')
        );
      });
    }

    if (selectedCategory !== 'ALL') {
      list = list.filter((c) => c.category === selectedCategory);
    }

    if (selectedLevel !== 'ALL') {
      list = list.filter((c) => (c.level || 'all_levels') === selectedLevel || c.level === 'all_levels');
    }

    if (selectedPrice === 'FREE') {
      list = list.filter((c) => c.price === 0);
    } else if (selectedPrice === 'PAID') {
      list = list.filter((c) => typeof c.price === 'number' && c.price > 0);
    }

    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(term) ||
          (c.shortDescription && c.shortDescription.toLowerCase().includes(term)) ||
          (c.description && c.description.toLowerCase().includes(term)) ||
          (c.category && c.category.toLowerCase().includes(term))
      );
    }

    if (sortBy === 'price-asc') {
      list.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY));
    } else if (sortBy === 'rating') {
      list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    return list;
  }, [publishedCourses, activeTab, selectedCategory, selectedLevel, selectedPrice, searchQuery, sortBy]);

  useEffect(() => { setVisibleCount(24); }, [searchQuery, selectedCategory, selectedLevel, selectedPrice, activeTab]);

  const handleResetFilters = () => {
    setActiveTab('all');
    setSearchQuery('');
    setSelectedCategory('ALL');
    setSelectedLevel('ALL');
    setSelectedPrice('ALL');
    setSortBy('featured');
  };

  const hasActiveFilter =
    activeTab !== 'all' ||
    selectedCategory !== 'ALL' ||
    selectedLevel !== 'ALL' ||
    selectedPrice !== 'ALL' ||
    searchQuery.trim() !== '';

  return (
    <div className="space-y-6">
      <SEOHead
        title="Courses — KaizenQ"
        description="Explore engineering courses in Systems, Databases, Web Development, Java, Python, React, and Cloud on KaizenQ."
      />

      <div className="kq-glass-card rounded-2xl p-4 sm:p-6 flex items-center gap-4">
        {coursesLottieData && (
          <div className="w-20 h-20 sm:w-24 sm:h-24 -my-2 shrink-0 flex items-center justify-center">
            <Lottie
              src={coursesLottieData}
              loop
              autoplay
              aria-label="Courses Animation"
              className="w-full h-full"
            />
          </div>
        )}
        <div className="space-y-1 min-w-0">
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Engineering <span className="kq-gradient-text">Courses</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Explore structured engineering tracks, interactive coding labs, and full module syllabi
          </p>
        </div>
      </div>

      {/* Filter Row 1: Segmented Tabs + Search */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:inline-flex sm:p-1 sm:rounded-full sm:bg-slate-100 sm:dark:bg-slate-900 sm:border sm:border-slate-200 sm:dark:border-slate-800 sm:w-fit max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border sm:border-0 ${
                activeTab === 'all'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 sm:bg-transparent border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All Courses ({publishedCourses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('systems')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border sm:border-0 ${
                activeTab === 'systems'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 sm:bg-transparent border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Systems &amp; Cloud
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('fullstack')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border sm:border-0 ${
                activeTab === 'fullstack'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 sm:bg-transparent border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Full-Stack &amp; Core
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('free')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border sm:border-0 ${
                activeTab === 'free'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 sm:bg-transparent border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Free Tracks
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses..."
              className="w-full h-9 pl-9 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Filter Row 2: Pill Dropdowns + Sort */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label="Filter by category"
              className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
            >
              <option value="ALL">Category: All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value as CourseLevel | 'ALL')}
              aria-label="Filter by level"
              className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
            >
              <option value="ALL">Level: All Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
              <option value="all_levels">All Levels</option>
            </select>

            <select
              value={selectedPrice}
              onChange={(e) => setSelectedPrice(e.target.value as 'ALL' | 'FREE' | 'PAID')}
              aria-label="Filter by pricing"
              className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
            >
              <option value="ALL">Price: All Pricing</option>
              <option value="PAID">Paid Courses</option>
              <option value="FREE">Free Courses</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'featured' | 'price-asc' | 'rating')}
              aria-label="Sort courses"
              className="w-full sm:w-auto sm:hidden min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
            >
              <option value="featured">Sort: Featured</option>
              <option value="rating">Sort: Highest Rated</option>
              <option value="price-asc">Sort: Price Low to High</option>
            </select>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="col-span-2 sm:col-span-1 h-8 px-3 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'featured' | 'price-asc' | 'rating')}
            aria-label="Sort courses desktop"
            className="hidden sm:block h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer shrink-0"
          >
            <option value="featured">Sort: Featured</option>
            <option value="rating">Sort: Highest Rated</option>
            <option value="price-asc">Sort: Price Low to High</option>
          </select>
        </div>
      </div>

      {/* Course Cards Grid */}
      {contextLoading && publishedCourses.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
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
      ) : filteredCourses.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-16 px-6 text-center space-y-3">
          <GraduationCap className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            No courses found matching your criteria
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Try adjusting your category, level, or pricing filters to view available courses.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredCourses.slice(0, visibleCount).map((course, idx) => {
            const price = course.price; // no fabricated default (audit M4)
            const courseId = course.id || course.slug;
            const courseUrl = user
              ? `/dashboard/course/${course.slug || courseId}`
              : `/courses/${course.slug || courseId}`;
            const isEnrolled = user ? courseService.isCourseEnrolled(String(course.id), activeUserId) : false;
            const themes = ['green', 'orange', 'red', 'blue'] as const;
            const cardTheme = themes[idx % themes.length];
            const ratingPct = course.rating ? Math.min(100, Math.round((course.rating / 5) * 100)) : 0;

            return (
              <div key={courseId} className={`kq-dash-card ${cardTheme}`}>
                <Link
                  to={courseUrl}
                  aria-label={`View ${course.title} syllabus`}
                  className="relative z-[1] block px-4 pt-4"
                >
                  <img
                    src={getOptimizedImageUrl(getCourseImage(course), { width: 900 })}
                    alt={`${course.title} course thumbnail`}
                    loading="lazy"
                    decoding="async"
                    className="h-40 w-full rounded-2xl object-cover"
                  />
                </Link>
                <div className="kq-dash-card-header">
                  <div className="kq-dash-card-date">
                    {course.category || 'Engineering'}{course.duration ? <> &bull; {course.duration}</> : null}
                  </div>
                  <Link
                    to={courseUrl}
                    aria-label={`View ${course.title} syllabus`}
                    className="kq-dash-card-menu"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                      <path
                        fillRule="evenodd"
                        d="M10.5 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm0 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Zm0 6a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </Link>
                </div>

                <div className="kq-dash-card-body">
                  <Link to={courseUrl} className="block hover:opacity-90 transition-opacity">
                    <h3 className="line-clamp-2">{course.title}</h3>
                  </Link>
                  <p className="line-clamp-2">{course.shortDescription || course.description}</p>

                  <div className="kq-dash-progress">
                    <div className="kq-dash-progress-top">
                      <span>{isEnrolled ? 'Enrolled · Lifetime Access' : 'Learner Rating'}</span>
                      <span>{course.rating ? `${course.rating.toFixed(1)} ★ (${ratingPct}%)` : 'New course'}</span>
                    </div>
                    <div className="kq-dash-progress-track">
                      <div className="kq-dash-progress-fill" style={{ width: `${ratingPct}%` }} />
                    </div>
                  </div>
                </div>

                <div className="kq-dash-card-footer">
                  <div className="flex items-center gap-2.5">
                    <Link
                      to={courseUrl}
                      title="View Syllabus"
                      aria-label="View Syllabus"
                      className="kq-dash-add-btn"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </Link>
                    <div className="flex items-center gap-2 text-xs">
                      {typeof price === 'number' && (
                        <span className="font-bold text-slate-900 dark:text-white">
                          {price === 0 ? 'Free' : `₹${price}`}
                        </span>
                      )}
                      {course.rating ? (
                        <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                          <Star className="w-3 h-3 fill-current" />
                          {course.rating.toFixed(1)}
                        </span>
                      ) : (
                        <span className="font-semibold">New</span>
                      )}
                    </div>
                  </div>

                  {isEnrolled ? (
                    <Link
                      to={`/dashboard/course/${course.slug || courseId}?mode=learn`}
                      className="kq-dash-cta"
                    >
                      Continue
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          toast.info('Please sign in to enroll in this course.');
                          navigate(`/auth/login?redirect=${encodeURIComponent(`/courses/${course.slug || courseId}`)}`);
                          return;
                        }
                        setCheckoutCourses([{ id: courseId, title: course.title }]);
                        setCheckoutPrice(price ?? 0);
                        setIsCheckoutOpen(true);
                      }}
                      className="kq-dash-cta"
                    >
                      Enroll
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {filteredCourses.length > visibleCount && (
        <div className="mt-8 text-center">
          <button type="button" onClick={() => setVisibleCount((v) => v + 24)} className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer">
            Show more courses ({filteredCourses.length - visibleCount} remaining)
          </button>
        </div>
      )}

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
