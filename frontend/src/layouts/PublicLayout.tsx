import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Briefcase,
  Home,
  LayoutDashboard,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { SiteFooter } from '@/components/common/SiteFooter';
import { ThemeToggle } from '@/components/common/ThemeToggle';
// Lazy: the modal pulls framer-motion; only load it when a signed-in user
// actually opens the sign-out dialog.
const LogoutConfirmModal = lazy(() =>
  import('@/components/common/LogoutConfirmModal').then((m) => ({
    default: m.LogoutConfirmModal,
  }))
);
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

const TOP_NAV: {
  label: string;
  href: string;
  icon: React.ElementType;
  hasDot?: boolean;
  requiresAuth?: boolean;
}[] = [
  { label: 'Home', href: '/', icon: Home },
  { label: 'Courses', href: '/courses', icon: BookOpen },
  { label: 'Internships', href: '/careers', icon: Briefcase, hasDot: true },
];

export const PublicLayout: React.FC = () => {
  const { user, userProfile, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutModalMounted, setLogoutModalMounted] = useState(false);
  useEffect(() => {
    if (logoutModalOpen) setLogoutModalMounted(true);
  }, [logoutModalOpen]);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  // Scroll progress bar without framer-motion (keeps vendor-motion out of
  // every public page): rAF-throttled scroll listener updating transform.
  const progressRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = progressRef.current;
      if (!el) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      el.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  const dashboardRoute =
    userProfile?.role === 'admin'
      ? '/admin/dashboard'
      : userProfile?.role === 'instructor'
      ? '/instructor/dashboard'
      : '/dashboard';

  const handleNavClick = (e: React.MouseEvent, item: (typeof TOP_NAV)[number]) => {
    setMobileOpen(false);
    if (item.requiresAuth && !user) {
      e.preventDefault();
      toast.info('Please sign in to access this workspace.');
      navigate(`/auth/login?redirect=${encodeURIComponent(item.href)}`);
    }
  };

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutModalOpen(false);
      navigate('/', { replace: true });
      toast.success('Signed out.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  const displayName =
    userProfile?.name ||
    userProfile?.fullName ||
    user?.displayName ||
    (user?.email ? user.email.split('@')[0] : 'Learner');

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-[#070b14] kq-mesh-aurora text-slate-900 dark:text-slate-100 flex flex-col font-['Sora'] relative">
      {/* Top Scroll Progress Indicator */}
      <div
        ref={progressRef}
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 h-[3px] z-50 origin-left bg-gradient-to-r from-blue-500 via-violet-500 via-pink-500 to-cyan-400"
        style={{ transform: 'scaleX(0)' }}
      />

      {/* Top Navigation Bar */}
      <header className="h-16 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 z-40 shadow-xs">
        <div className="w-full h-full px-3 sm:px-5 flex items-center justify-between gap-4">
          {/* Left: Brand */}
          <div className="flex items-center min-w-0">
            <Link to="/" className="shrink-0 flex items-center">
              <BrandLogo size="sm" showSubtitle={false} />
            </Link>
          </div>

          {/* Center: Glassmorphic Pill Menu Bar */}
          <nav className="hidden md:flex items-center justify-center" aria-label="Primary Navigation">
            <ul className="kaizenq-menu-bar inline-flex">
              {TOP_NAV.map((item) => {
                const isActive =
                  item.href === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(item.href);

                return (
                  <li key={item.href} className={isActive ? 'is-active' : ''}>
                    <Link
                      to={item.href}
                      onClick={(e) => handleNavClick(e, item)}
                    >
                      <span>{item.label}</span>
                      {item.hasDot && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Right: Theme Toggle + Auth Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />

            {user ? (
              <div className="flex items-center gap-2">
                <Link
                  to={dashboardRoute}
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-300 hover:text-indigo-600 transition-colors"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>Dashboard</span>
                </Link>
                <Link
                  to={dashboardRoute}
                  className="flex items-center gap-2 p-1 md:pl-1.5 md:pr-2.5 md:py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-slate-300 transition-colors"
                >
                  <div className="w-7 h-7 md:w-6 md:h-6 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                    {displayName.charAt(0).toUpperCase()}
                  </div>
                  <span className="hidden lg:inline text-xs font-semibold text-slate-800 dark:text-white max-w-24 truncate">
                    {displayName}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setLogoutModalOpen(true)}
                  className="hidden md:inline-flex p-2 rounded-full border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-rose-600 cursor-pointer"
                  title="Sign Out"
                  aria-label="Sign Out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  to="/auth/register"
                  className="kq-rgb-button px-5 py-2 rounded-full text-white text-xs font-bold shadow-lg transform transition-transform duration-300 hover:scale-110"
                >
                  Join now
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Toggle menu"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileOpen && (
          <div className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 py-4 space-y-3 shadow-lg">
            <div className="grid grid-cols-2 gap-1.5">
              {TOP_NAV.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href === '/'
                    ? location.pathname === '/'
                    : location.pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    onClick={(e) => handleNavClick(e, item)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold ${
                      isActive
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>

            {user ? (
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Link
                  to={dashboardRoute}
                  className="flex-1 text-center py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                >
                  Open Dashboard
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setLogoutModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-600 cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <Link
                  to="/auth/register"
                  className="kq-rgb-button flex-1 text-center py-2.5 rounded-full text-white text-xs font-bold shadow-lg transform transition-transform duration-300 hover:scale-105"
                >
                  Join now
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main
        className={
          location.pathname.startsWith('/quantum-lab')
            ? 'flex-1 w-full p-0 overflow-x-hidden'
            : 'flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 max-w-7xl w-full mx-auto overflow-x-hidden'
        }
      >
        <Outlet />
      </main>

      <SiteFooter />

      {logoutModalMounted && (
        <Suspense fallback={null}>
          <LogoutConfirmModal
            isOpen={logoutModalOpen}
        isProcessing={isLoggingOut}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
            userName={displayName}
            userEmail={user?.email || undefined}
            userRole={userProfile?.role || 'student'}
          />
        </Suspense>
      )}
    </div>
  );
};

export default PublicLayout;
