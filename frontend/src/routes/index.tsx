import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { PublicLayout } from '@/layouts/PublicLayout';
import { StudentRoute } from '@/components/auth/StudentRoute';
import { AdminRoute } from '@/components/auth/AdminRoute';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';

import { LottieLoader } from '@/components/common/LottieLoader';
import { RouteErrorBoundary } from '@/components/common/RouteErrorBoundary';
import { isChunkLoadError, claimChunkReload, clearChunkReload } from '@/utils/chunkRecovery';

// Helper to lazy load named exports and wrap them in a Suspense boundary
const lazyLoad = (importFn: () => Promise<any>, name: string) => {
  const LazyComponent = lazy(async () => {
    try {
      const module = await importFn();
      if (!module || typeof module[name] !== 'function') {
        // Stale tab / mixed deploy: chunk loaded but the named export is
        // missing (old bundle shape). Treat as chunk failure so the
        // reload recovery below runs instead of React crashing with
        // "Element type is invalid" on the error boundary.
        throw new Error(`Failed to fetch dynamically imported module: ${name} export missing`);
      }
      // Clear the reload guard on successful load.
      clearChunkReload(`chunk_failed_${name}`);
      return { default: module[name] };
    } catch (error: any) {
      console.error(`Error loading component ${name}:`, error);
      // Stale chunk after a deploy (incl. MIME/404 variants): reload to
      // pick up the new bundle. Timestamped guard — one reload per
      // interval, so a later deploy in the same tab can recover again
      // instead of landing on the error boundary permanently.
      if (isChunkLoadError(error) && claimChunkReload(`chunk_failed_${name}`)) {
        window.location.reload();
        // Return a dummy component while page reloads to prevent React crash
        return { default: () => null };
      }
      throw error;
    }
  });
  const SuspenseWrapper = (props: any) => (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-[420px] w-full py-12">
        <LottieLoader size="lg" message="Loading experience..." />
      </div>
    }>
      <LazyComponent {...props} />
    </Suspense>
  );
  SuspenseWrapper.displayName = `Lazy(${name})`;
  return SuspenseWrapper;
};

// Lazy loaded layout components to prevent bundling dashboard into landing page
const AuthLayout = lazyLoad(() => import('@/layouts/AuthLayout'), 'AuthLayout');
const DashboardLayout = lazyLoad(() => import('@/layouts/DashboardLayout'), 'DashboardLayout');

// Lazy loaded page components
const LandingPage = lazyLoad(() => import('@/pages/LandingPage'), 'LandingPage');
const Login = lazyLoad(() => import('@/pages/auth/Login'), 'Login');
const Register = lazyLoad(() => import('@/pages/auth/Register'), 'Register');
const StudentSignup = lazyLoad(() => import('@/pages/StudentSignup'), 'StudentSignup');
const ForgotPassword = lazyLoad(() => import('@/pages/auth/ForgotPassword'), 'ForgotPassword');
const VerifyEmail = lazyLoad(() => import('@/pages/auth/VerifyEmail'), 'VerifyEmail');
const Unauthorized = lazyLoad(() => import('@/pages/auth/Unauthorized'), 'Unauthorized');
const QuantumLab = lazyLoad(() => import('@/pages/QuantumLab'), 'QuantumLab');
const QuantumLab3DView = lazyLoad(() => import('@/pages/QuantumLab3DView'), 'QuantumLab3DView');
const QuantumLabLayout = lazyLoad(() => import('@/layouts/QuantumLabLayout'), 'QuantumLabLayout');
const QuantumLabHub = lazyLoad(() => import('@/pages/quantum-lab/QuantumLabHub'), 'QuantumLabHub');
const QuantumHubPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumHubPage');
const QuantumFundamentalsPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumFundamentalsPage');
const QuantumQubitsPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumQubitsPage');
const QuantumGatesPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumGatesPage');
const QuantumAlgorithmsPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumAlgorithmsPage');
const QuantumMeasurementPage = lazyLoad(() => import('@/pages/quantum-lab/QuantumHubPage'), 'QuantumMeasurementPage');
const ElectronicsHubPage = lazyLoad(() => import('@/pages/quantum-lab/ElectronicsHubPage'), 'ElectronicsHubPage');
const ComponentLibraryPage = lazyLoad(() => import('@/pages/electronics/ComponentLibraryPage'), 'ComponentLibraryPage');
const CircuitDesignerPage = lazyLoad(() => import('@/pages/electronics/CircuitDesignerPage'), 'CircuitDesignerPage');
const SimulatorPage = lazyLoad(() => import('@/pages/electronics/SimulatorPage'), 'SimulatorPage');
const AnalysisPage = lazyLoad(() => import('@/pages/electronics/AnalysisPage'), 'AnalysisPage');
const DigitalLogicPage = lazyLoad(() => import('@/pages/electronics/DigitalLogicPage'), 'DigitalLogicPage');
const PcbStudioPage = lazyLoad(() => import('@/pages/electronics/PcbStudioPage'), 'PcbStudioPage');
const MyProjectsPage = lazyLoad(() => import('@/pages/quantum-lab/MyProjectsPage'), 'MyProjectsPage');
const AILabAssistantPage = lazyLoad(() => import('@/pages/quantum-lab/AILabAssistantPage'), 'AILabAssistantPage');
const LearningPathsPage = lazyLoad(() => import('@/pages/quantum-lab/SharedLabPages'), 'LearningPathsPage');
const ChallengesHubPage = lazyLoad(() => import('@/pages/quantum-lab/SharedLabPages'), 'ChallengesHubPage');
const LabReportsPage = lazyLoad(() => import('@/pages/quantum-lab/SharedLabPages'), 'LabReportsPage');
const AchievementsPage = lazyLoad(() => import('@/pages/quantum-lab/SharedLabPages'), 'AchievementsPage');
const LmsHub = lazyLoad(() => import('@/pages/lms/LmsHub').then(m => ({ LmsHub: m.LmsHub })), 'LmsHub');
const Dashboard = lazyLoad(() => import('@/pages/dashboard/Dashboard'), 'Dashboard');
const PracticeLabPage = lazyLoad(() => import('@/pages/dashboard/PracticeLabPage'), 'PracticeLabPage');
const AiInterviewerPage = lazyLoad(() => import('@/pages/dashboard/AiInterviewerPage'), 'AiInterviewerPage');
const AiInterviewerLandingPage = lazyLoad(() => import('@/pages/AiInterviewerLandingPage'), 'AiInterviewerLandingPage');
const Profile = lazyLoad(() => import('@/pages/dashboard/Profile'), 'Profile');
const SettingsPage = lazyLoad(() => import('@/pages/dashboard/SettingsPage'), 'SettingsPage');
const CoursesList = lazyLoad(() => import('@/pages/courses/CoursesList'), 'CoursesList');
const CourseView = lazyLoad(() => import('@/pages/courses/CourseView'), 'CourseView');
const AdminDashboard = lazyLoad(() => import('@/pages/admin/AdminDashboard'), 'AdminDashboard');
const AdminCrmErp = lazyLoad(() => import('@/pages/admin/AdminCrmErp'), 'AdminCrmErp');
const Courses = lazyLoad(() => import('@/pages/admin/Courses'), 'Courses');
const AdminCourseCreate = lazyLoad(() => import('@/pages/admin/AdminCourseCreate'), 'AdminCourseCreate');
const AdminCourseEdit = lazyLoad(() => import('@/pages/admin/AdminCourseEdit'), 'AdminCourseEdit');
const AdminStudents = lazyLoad(() => import('@/pages/admin/AdminStudents'), 'AdminStudents');
const AdminCohorts = lazyLoad(() => import('@/pages/admin/AdminCohorts'), 'AdminCohorts');
const AdminUsers = lazyLoad(() => import('@/pages/admin/AdminUsers'), 'AdminUsers');
const AdminUserProfile = lazyLoad(() => import('@/pages/admin/AdminUserProfile'), 'AdminUserProfile');
const AdminCourseDetails = lazyLoad(() => import('@/pages/admin/AdminCourseDetails'), 'AdminCourseDetails');
const AdminContentManagement = lazyLoad(() => import('@/pages/admin/AdminContentManagement'), 'AdminContentManagement');
const AdminContentStudio = lazyLoad(() => import('@/pages/admin/AdminContentStudio'), 'AdminContentStudio');
const AdminBulkImport = lazyLoad(() => import('@/pages/admin/AdminBulkImport'), 'AdminBulkImport');
const VerifyCertificate = lazyLoad(() => import('@/pages/certificates/VerifyCertificate'), 'VerifyCertificate');
const PublicPortfolio = lazyLoad(() => import('@/pages/portfolio/PublicPortfolio'), 'PublicPortfolio');
const AdminCoupons = lazyLoad(() => import('@/pages/admin/AdminCoupons'), 'AdminCoupons');
const AdminTransactions = lazyLoad(() => import('@/pages/admin/AdminTransactions'), 'AdminTransactions');
const AdminAssessments = lazyLoad(() => import('@/pages/admin/AdminAssessments'), 'AdminAssessments');
const AdminEnrollments = lazyLoad(() => import('@/pages/admin/AdminEnrollments'), 'AdminEnrollments');
const AdminTutorUsage = lazyLoad(() => import('@/pages/admin/AdminTutorUsage'), 'AdminTutorUsage');
const CareersPage = lazyLoad(() => import('@/pages/careers/CareersPage'), 'CareersPage');
const AdminInternships = lazyLoad(() => import('@/pages/admin/AdminInternships'), 'AdminInternships');
const AdminInternshipStudio = lazyLoad(() => import('@/pages/admin/AdminInternshipStudio'), 'AdminInternshipStudio');
const AdminTextCourses = lazyLoad(() => import('@/pages/admin/AdminTextCourses'), 'AdminTextCourses');
const TextCourseViewerPage = lazyLoad(() => import('@/pages/textCourses/TextCourseViewerPage'), 'TextCourseViewerPage');
const NotFound = lazyLoad(() => import('@/pages/NotFound'), 'NotFound');
const AboutPage = lazyLoad(() => import('@/pages/legal/LegalPages'), 'AboutPage');
const ContactPage = lazyLoad(() => import('@/pages/legal/LegalPages'), 'ContactPage');
const PrivacyPage = lazyLoad(() => import('@/pages/legal/LegalPages'), 'PrivacyPage');
const TermsPage = lazyLoad(() => import('@/pages/legal/LegalPages'), 'TermsPage');
const RefundsPage = lazyLoad(() => import('@/pages/legal/LegalPages'), 'RefundsPage');

// ─── Simple placeholder pages for coming-soon admin sections ─────────────────
const PlaceholderPage = ({ title, subtitle }: { title: string; subtitle: string }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 py-16 text-center">
    <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 text-xl">
      📊
    </div>
    <h1 className="text-2xl font-extrabold text-slate-900 dark:text-zinc-100 tracking-tight">{title}</h1>
    <p className="text-sm text-slate-500 dark:text-zinc-400 max-w-sm">{subtitle}</p>
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-800/50 text-amber-700 dark:text-amber-300 text-xs font-bold">
      Coming Soon
    </span>
  </div>
);
// ─────────────────────────────────────────────────────────────────────────────

const router = createBrowserRouter([
  {
    path: '/',
    element: <PublicLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <LandingPage /> },
      { path: 'courses', element: <CoursesList /> },
      { path: 'ai-interviewer', element: <AiInterviewerLandingPage /> },
      { path: 'course/:slug', element: <CourseView /> },
      { path: 'courses/:slug', element: <CourseView /> },
      { path: 'verify-certificate', element: <VerifyCertificate /> },
      { path: 'verify-certificate/:verificationId', element: <VerifyCertificate /> },
      { path: 'careers', element: <CareersPage /> },
      { path: 'careers/:slug', element: <CareersPage /> },
      { path: 'career', element: <Navigate to="/careers" replace /> },
      { path: 'career/:slug', element: <CareersPage /> },
      { path: 'internships', element: <CareersPage /> },
      { path: 'internships/:slug', element: <CareersPage /> },
      { path: 'internship', element: <CareersPage /> },
      { path: 'internship/:slug', element: <CareersPage /> },
      { path: 'jobs', element: <Navigate to="/careers" replace /> },
      { path: 'lms', element: <LmsHub /> },
      { path: 'text-courses/demo', element: <TextCourseViewerPage /> },
      { path: 'about', element: <AboutPage /> },
      { path: 'contact', element: <ContactPage /> },
      { path: 'privacy', element: <PrivacyPage /> },
      { path: 'terms', element: <TermsPage /> },
      { path: 'refunds', element: <RefundsPage /> },
      { path: 'unauthorized', element: <Unauthorized /> },
    ],
  },
  // Standalone Quantum & Electronics Lab Shell (single 56px top bar, no PublicLayout header/footer)
  {
    path: '/quantum-lab',
    element: <QuantumLabLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <QuantumLabHub /> },
      { path: 'quantum', element: <QuantumHubPage /> },
      { path: 'quantum/fundamentals', element: <QuantumFundamentalsPage /> },
      { path: 'quantum/qubits', element: <QuantumQubitsPage /> },
      { path: 'quantum/gates', element: <QuantumGatesPage /> },
      { path: 'quantum/circuit-studio', element: <QuantumLab /> },
      { path: 'quantum/algorithms', element: <QuantumAlgorithmsPage /> },
      { path: 'quantum/measurement', element: <QuantumMeasurementPage /> },
      { path: 'electronics', element: <ElectronicsHubPage /> },
      { path: 'electronics/components', element: <ComponentLibraryPage /> },
      { path: 'electronics/circuit-designer', element: <CircuitDesignerPage /> },
      { path: 'electronics/simulator', element: <SimulatorPage /> },
      { path: 'electronics/digital-logic', element: <DigitalLogicPage /> },
      { path: 'electronics/analysis', element: <AnalysisPage /> },
      { path: 'electronics/pcb-studio', element: <PcbStudioPage /> },
      { path: 'my-projects', element: <MyProjectsPage /> },
      { path: 'ai-assistant', element: <AILabAssistantPage /> },
      { path: 'learning-paths', element: <LearningPathsPage /> },
      { path: 'challenges', element: <ChallengesHubPage /> },
      { path: 'reports', element: <LabReportsPage /> },
      { path: 'achievements', element: <AchievementsPage /> },
    ],
  },
  {
    path: '/quantum-lab/3d',
    element: <QuantumLab3DView />,
    errorElement: <RouteErrorBoundary />,
  },
  // Dedicated Standalone Public Student Portfolio (No Main LMS Site Navbar/Footer)
  {
    path: '/portfolio',
    element: <Navigate to="/dashboard?tab=portfolio-builder" replace />,
  },
  {
    path: '/portfolio/:handleOrId',
    element: <PublicPortfolio />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/auth',
    element: <AuthLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: 'login', element: <Login /> },
      { path: 'register', element: <Register /> },
      { path: 'signup', element: <StudentSignup /> },
      { path: 'student-signup', element: <StudentSignup /> },
      { path: 'forgot-password', element: <ForgotPassword /> },
      { path: 'verify-email', element: <VerifyEmail /> },
    ],
  },
  // Public Direct Access Aliases for Student Portal & Auth
  { path: '/login', element: <Navigate to="/auth/login" replace /> },
  { path: '/signup', element: <Navigate to="/auth/signup" replace /> },
  { path: '/register', element: <Navigate to="/auth/register" replace /> },
  { path: '/student-login', element: <Navigate to="/auth/login" replace /> },
  { path: '/student/login', element: <Navigate to="/auth/login" replace /> },
  { path: '/student-signup', element: <Navigate to="/auth/signup" replace /> },
  { path: '/student/signup', element: <Navigate to="/auth/signup" replace /> },
  { path: '/student', element: <Navigate to="/dashboard" replace /> },
  { path: '/student/dashboard', element: <Navigate to="/dashboard" replace /> },
  { path: '/coupons', element: <Navigate to="/admin/coupons" replace /> },
  { path: '/internships', element: <Navigate to="/careers" replace /> },
  { path: '/internship', element: <Navigate to="/careers" replace /> },
  { path: '/career', element: <Navigate to="/careers" replace /> },
  { path: '/jobs', element: <Navigate to="/careers" replace /> },
  { path: '/admin/internship', element: <Navigate to="/admin/internships" replace /> },
  { path: '/admin/careers', element: <Navigate to="/admin/internships" replace /> },
  { path: '/admin/career', element: <Navigate to="/admin/internships" replace /> },
  // Standalone Authenticated Full Pages (Profile & Settings — No Sidebar)
  {
    path: '/profile',
    element: (
      <ProtectedRoute>
        <Profile />
      </ProtectedRoute>
    ),
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/settings',
    element: (
      <ProtectedRoute>
        <SettingsPage />
      </ProtectedRoute>
    ),
    errorElement: <RouteErrorBoundary />,
  },
  // Student Protected Routes
  {
    path: '/',
    element: (
      <StudentRoute>
        <DashboardLayout />
      </StudentRoute>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: 'dashboard', element: <Dashboard /> },
      { path: 'dashboard/settings', element: <Navigate to="/settings" replace /> },
      { path: 'dashboard/profile', element: <Navigate to="/profile" replace /> },
      { path: 'dashboard/leaderboard', element: <Navigate to="/dashboard" replace /> },
      { path: 'leaderboard', element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard/practice-lab', element: <PracticeLabPage /> },
      { path: 'dashboard/ai-interviewer', element: <AiInterviewerPage /> },
      { path: 'dashboard/courses', element: <CoursesList /> },
      { path: 'dashboard/course/:slug', element: <CourseView /> },
      { path: 'dashboard/text-courses/:courseId?', element: <TextCourseViewerPage /> },
    ],
  },
  // Dedicated Administrative & Instructor Management Routes
  {
    path: '/admin',
    element: (
      <AdminRoute allowInstructor={true}>
        <DashboardLayout />
      </AdminRoute>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <Navigate to="/admin/dashboard" replace /> },
      { path: 'dashboard', element: <AdminDashboard /> },
      { path: 'crm', element: <AdminCrmErp /> },
      { path: 'erp', element: <AdminCrmErp /> },
      // AI Interviewer must also exist under /admin: admins are redirected
      // away from student routes, so /dashboard/ai-interviewer alone made
      // the feature unreachable (error notice) for admin accounts.
      { path: 'ai-interviewer', element: <AiInterviewerPage /> },
      { path: 'careers', element: <AdminInternships /> },
      { path: 'careers/new', element: <AdminInternshipStudio /> },
      { path: 'careers/edit/:id', element: <AdminInternshipStudio /> },
      { path: 'career', element: <Navigate to="/admin/careers" replace /> },
      { path: 'internships', element: <AdminInternships /> },
      { path: 'internships/new', element: <AdminInternshipStudio /> },
      { path: 'internships/edit/:id', element: <AdminInternshipStudio /> },
      { path: 'internship', element: <Navigate to="/admin/careers" replace /> },
      {
        path: 'coupons',
        element: (
          <AdminRoute allowInstructor={false}>
            <AdminCoupons />
          </AdminRoute>
        ),
      },
      { path: 'transactions', element: <AdminTransactions /> },
      { path: 'assessments', element: <AdminAssessments /> },
      {
        path: 'enrollments',
        element: (
          <AdminRoute allowInstructor={false}>
            <AdminEnrollments />
          </AdminRoute>
        ),
      },
      { path: 'tutor-usage', element: <AdminTutorUsage /> },
      { path: 'coupon', element: <Navigate to="/admin/coupons" replace /> },
      { path: 'courses', element: <Courses /> },
      { path: 'text-courses', element: <AdminTextCourses /> },
      { path: 'courses/create', element: <AdminCourseCreate /> },
      { path: 'courses/bulk-import', element: <AdminBulkImport /> },
      { path: 'bulk-import', element: <AdminBulkImport /> },
      { path: 'courses/:id/edit', element: <AdminCourseEdit /> },
      { path: 'courses/edit/:id', element: <AdminCourseEdit /> },
      { path: 'courses/:courseId', element: <AdminCourseDetails /> },
      { path: 'students', element: <AdminStudents /> },
      { path: 'cohorts', element: <AdminCohorts /> },
      { path: 'users', element: <AdminUsers /> },
      { path: 'users/:id', element: <AdminUserProfile /> },
      { path: 'content', element: <AdminContentManagement /> },
      { path: 'content-management', element: <AdminContentManagement /> },
      {
        path: 'analytics',
        element: <Navigate to="/admin/dashboard" replace />,
      },
      {
        path: 'settings',
        element: <Navigate to="/settings" replace />,
      },
    ],
  },
  // Dedicated Full-screen Course Content Studio (Distraction-free workspace outside DashboardLayout)
  {
    path: '/admin/course-content/:courseId?',
    element: (
      <AdminRoute allowInstructor={true}>
        <AdminContentStudio />
      </AdminRoute>
    ),
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/admin/content/:courseId?',
    element: (
      <AdminRoute allowInstructor={true}>
        <AdminContentStudio />
      </AdminRoute>
    ),
  },
  // Fallback 404
  {
    path: '*',
    element: <NotFound />,
  },
]);

export const AppRouter = () => <RouterProvider router={router} />;

if (typeof window !== 'undefined') {
  // Visitor analytics (Firestore) is deferred to idle and loaded lazily so it
  // never competes with first paint; page views are still tracked per route.
  let analyticsReady: Promise<typeof import('@/services/analyticsService')> | null = null;
  const track = (pathname: string) => {
    analyticsReady ??= import('@/services/analyticsService');
    void analyticsReady
      .then(({ analyticsService }) => analyticsService.trackPageView(pathname))
      .catch(() => {});
  };
  const startAnalytics = () => {
    track(window.location.pathname);
    router.subscribe((state) => track(state.location.pathname));
  };
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(startAnalytics, { timeout: 4000 });
  } else {
    setTimeout(startAnalytics, 2000);
  }
}
