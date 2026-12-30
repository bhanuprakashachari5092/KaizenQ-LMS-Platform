import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  GraduationCap,
  Search,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Lottie } from 'lottie-react';
import type { ICourse, CourseLevel } from '../../../../shared/types/course';
import { courseService } from '../../services/courseService';
import { useCourses } from '../../contexts/CourseContext';
import { useAuth } from '../../contexts/AuthContext';
import { SEOHead } from '../../components/seo/SEOHead';
import { Button } from '@/components/ui/Button';
import { CourseCard, CourseCardSkeleton } from '@/components/courses/CourseCard';
import { sortByPopularity } from '@/components/courses/popularCourses';
import { courseMatchesQuery } from '../../services/courseSearch';

const CheckoutModal = React.lazy(() =>
  import('../../components/courses/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);

type CourseTab = 'all' | 'systems' | 'fullstack' | 'free';

export const CoursesList: React.FC = () => {
  const { courses: contextCourses, refreshCourses } = useCourses();
  const [contextLoading, setContextLoading] = useState(true);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeUserId = user?.uid || 'default_student';

  const [activeTab, setActiveTab] = useState<CourseTab>('all');
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedLevel, setSelectedLevel] = useState<CourseLevel | 'ALL'>('ALL');
  const [selectedPrice, setSelectedPrice] = useState<'ALL' | 'FREE' | 'PAID'>('ALL');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'rating'>(() =>
    searchParams.get('sort') === 'price-asc' ? 'price-asc' : 'featured'
  );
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
      // Token search with typo tolerance: "python oops", "pythn" and
      // "genrative ai" find courses instead of returning nothing.
      list = list.filter((c) => courseMatchesQuery(c, searchQuery));
    }

    if (sortBy === 'price-asc') {
      list.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY));
    } else if (sortBy === 'rating') {
      list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else {
      list = sortByPopularity(list);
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

  const handleEnroll = (course: ICourse) => {
    const courseId = course.id || course.slug;
    const slug = course.slug || courseId;
    if (!user) {
      toast.info('Please sign in to enroll in this course.');
      navigate(`/auth/login?redirect=${encodeURIComponent(`/courses/${slug}`)}`);
      return;
    }
    // Never open checkout at ₹0 just because the price is missing.
    if (typeof course.price !== 'number') {
      navigate(`/dashboard/course/${slug}`);
      return;
    }
    setCheckoutCourses([{ id: courseId, title: course.title }]);
    setCheckoutPrice(course.price);
    setIsCheckoutOpen(true);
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
            Explore Courses
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
            Programming, AI, cloud, design, business and more, with full module syllabi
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
              onChange={(e) => {
                setSearchQuery(e.target.value);
                // Keep ?q= in the URL so search is shareable/back-safe.
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (e.target.value.trim()) next.set('q', e.target.value);
                  else next.delete('q');
                  return next;
                }, { replace: true });
              }}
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
            <CourseCardSkeleton key={n} />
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
          {filteredCourses.slice(0, visibleCount).map((course) => {
            const courseId = course.id || course.slug;
            const courseUrl = user
              ? `/dashboard/course/${course.slug || courseId}`
              : `/courses/${course.slug || courseId}`;
            const isEnrolled = user ? courseService.isCourseEnrolled(String(course.id), activeUserId) : false;

            return (
              <CourseCard
                key={courseId}
                course={course}
                to={courseUrl}
                continueTo={
                  isEnrolled ? `/dashboard/course/${course.slug || courseId}?mode=learn` : undefined
                }
                onEnroll={() => handleEnroll(course)}
              />
            );
          })}
        </div>
      )}
      {filteredCourses.length > visibleCount && (
        <div className="mt-8 text-center">
          <Button size="lg" onClick={() => setVisibleCount((v) => v + 24)}>
            Show more courses ({filteredCourses.length - visibleCount} remaining)
          </Button>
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
