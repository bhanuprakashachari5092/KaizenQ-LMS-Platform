import '../styles/app.css';
import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { GlobalTutor } from '@/components/tutor/GlobalTutor';
import { isAdminUserEmail } from '@/utils/adminAuth';
import {
  Atom,
  LayoutDashboard,
  BookOpen,
  FileText,
  Award,
  Bell,
  Search,
  LogOut,
  ChevronDown,
  Menu,
  X,
  UserCheck,
  GraduationCap,
  CheckCheck,
  Trash2,
  ExternalLink,
  BarChart3,
  Settings,
  Terminal,
  HelpCircle,
  Globe,
  Tag,
  Briefcase,
  Receipt, ClipboardList, Users, Upload } from 'lucide-react';
import { AiInterviewerIcon } from '@/components/common/AiInterviewerIcon';
import { toast } from 'sonner';
import { BrandLogo } from '@/components/common/BrandLogo';
import { SEOHead } from '@/components/seo/SEOHead';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { LogoutConfirmModal } from '@/components/common/LogoutConfirmModal';
import { StudentDockMenu } from '@/components/dashboard/StudentDockMenu';
import { AdminIsometricMenu } from '@/components/admin/AdminIsometricMenu';
import { useAuth } from '@/contexts/AuthContext';
import { notificationService, type NotificationItem } from '@/services/notificationService';
import { webNotificationService } from '@/services/webNotificationService';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export const DashboardLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState<'all' | 'unread' | 'learning' | 'system'>('all');
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadEnrollments, setUnreadEnrollments] = useState(0);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [headerSearch, setHeaderSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const { user, userProfile, logout } = useAuth();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleHeaderSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerSearch.trim();
    setSidebarOpen(false);
    navigate(q ? `/dashboard/courses?q=${encodeURIComponent(q)}` : '/dashboard/courses');
  };

  useEffect(() => {
    const onKeyDownEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
        setProfileOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDownEscape);
    return () => window.removeEventListener('keydown', onKeyDownEscape);
  }, []);

  useEffect(() => {
    if (webNotificationService.getPermission() === 'granted') {
      webNotificationService.subscribeToWebPush().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const unsubscribe = notificationService.subscribeToNotifications(user?.uid, (items) => {
      setNotifications([...items]);
    });
    return () => {
      unsubscribe();
    };
  }, [user?.uid]);

  // Admin: live badge for new student enrollments (admin_notifications).
  useEffect(() => {
    if (!db || !isAdminUserEmail(user?.email)) { setUnreadEnrollments(0); return; }
    const unsub = onSnapshot(
      query(collection(db, 'admin_notifications'), where('read', '==', false)),
      (snap) => setUnreadEnrollments(snap.size),
      () => setUnreadEnrollments(0)
    );
    return () => unsub();
  }, [user?.email]);

  const unreadCount = notifications.filter((n) => !n.read).length + unreadEnrollments;

  const filteredNotifications = notifications.filter((n) => {
    if (notificationFilter === 'unread') return !n.read;
    if (notificationFilter === 'learning') {
      return n.type === 'course' || n.type === 'assignment' || n.type === 'certificate';
    }
    if (notificationFilter === 'system') {
      return n.type === 'system' || n.type === 'achievement' || n.type === 'info' || n.type === 'warning' || n.type === 'success';
    }
    return true;
  });

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await notificationService.markAllAsRead();
    toast.success('All notifications marked as read.');
  };

  const handleToggleRead = async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: !n.read } : n))
    );
    await notificationService.toggleRead(id);
  };

  const handleDeleteSingle = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    await notificationService.deleteNotification(id);
    toast.info('Notification deleted.');
  };

  const handleMarkSingleRead = async (id: string, link?: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    await notificationService.markAsRead(id);
    if (link) {
      navigate(link);
      setNotificationsOpen(false);
    }
  };

  const handleClearAll = async () => {
    setNotifications([]);
    await notificationService.clearAll();
    toast.info('All notifications cleared.');
  };

  const handleSignOutClick = () => {
    setProfileOpen(false);
    setLogoutModalOpen(true);
  };

  const handleConfirmSignOut = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/auth/login');
    } catch (e) {
      console.warn('Sign out notice:', e);
    } finally {
      setIsLoggingOut(false);
      setLogoutModalOpen(false);
    }
  };

  const cachedUserRaw = typeof window !== 'undefined' ? localStorage.getItem('shaivika_user') : null;
  const cachedUser = cachedUserRaw ? (() => { try { return JSON.parse(cachedUserRaw); } catch { return null; } })() : null;
  const userEmail = (user?.email || cachedUser?.email || '').toLowerCase();
  const isAdminEmail = isAdminUserEmail(userEmail);
  const devRole = typeof window !== 'undefined' ? localStorage.getItem('dev_role') : null;
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');
  const isDevAdmin = (import.meta.env.DEV || isLocalHost) && devRole === 'admin';
  const role = isDevAdmin ? 'admin' : (userProfile?.role || cachedUser?.role || (isAdminEmail ? 'admin' : 'student'));
  const isAdmin = role === 'admin' || isAdminEmail || isDevAdmin;
  const isInstructor = role === 'instructor';

  const adminNavSections = [
    {
      title: '',
      accent: 'text-slate-500 dark:text-slate-400',
      items: [
        { name: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard },
        { name: 'CRM / ERP', href: '/admin/crm', icon: Users },
        { name: 'Courses', href: '/admin/courses', icon: BookOpen },
        { name: 'Course Content', href: '/admin/course-content', icon: FileText },
        { name: 'Internships', href: '/admin/careers', icon: Briefcase },
        { name: 'Students', href: '/admin/students', icon: UserCheck },
        { name: 'Enrollments', href: '/admin/enrollments', icon: GraduationCap, badge: unreadEnrollments },
        { name: 'Assessments', href: '/admin/assessments', icon: ClipboardList },
        { name: 'AI Tutor Usage', href: '/admin/tutor-usage', icon: ClipboardList },
        { name: 'AI Interviewer', href: '/admin/ai-interviewer', icon: AiInterviewerIcon },
        { name: 'Coupons', href: '/admin/coupons', icon: Tag },
        { name: 'Transactions', href: '/admin/transactions', icon: Receipt },
        { name: 'Users', href: '/admin/users', icon: Users },
        { name: 'Cohorts', href: '/admin/cohorts', icon: Users },
        { name: 'Text Courses', href: '/admin/text-courses', icon: FileText },
        { name: 'Bulk Import', href: '/admin/courses/bulk-import', icon: Upload },
      ],
    },
  ];

  const instructorNavSections = [
    {
      title: '',
      accent: 'text-slate-500 dark:text-slate-400',
      items: [
        { name: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard },
        { name: 'Courses', href: '/admin/courses', icon: BookOpen },
        { name: 'Course Content', href: '/admin/course-content', icon: FileText },
        { name: 'Students', href: '/admin/students', icon: UserCheck },
        { name: 'Assessments', href: '/admin/assessments', icon: ClipboardList },
        { name: 'AI Interviewer', href: '/admin/ai-interviewer', icon: AiInterviewerIcon },
        { name: 'Coupons', href: '/admin/coupons', icon: Tag },
        { name: 'Transactions', href: '/admin/transactions', icon: Receipt },
      ],
    },
  ];

  const studentNavSections = [
    {
      title: '',
      accent: 'text-slate-500 dark:text-slate-400',
      items: [
        { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
        { name: 'Internships', href: '/dashboard?tab=internships', icon: Briefcase },
        { name: 'Courses', href: '/dashboard/courses', icon: BookOpen },
        { name: 'Assignments', href: '/dashboard?tab=assignments', icon: ClipboardList },
        { name: 'Practice IDE', href: '/dashboard/practice-lab', icon: Terminal },
        { name: 'Quantum Lab', href: '/dashboard?tab=quantum-lab', icon: Atom },
        { name: 'Interview Prep', href: '/dashboard?tab=interview-prep', icon: HelpCircle },
        { name: 'AI Interviewer', href: '/dashboard/ai-interviewer', icon: AiInterviewerIcon },
        { name: 'Resume Builder', href: '/dashboard?tab=resume-builder', icon: FileText },
        { name: 'Portfolio', href: '/dashboard?tab=portfolio-builder', icon: Globe },
        { name: 'Certificates', href: '/dashboard?tab=certificates', icon: Award },
      ],
    },
  ];

  const isNavItemActive = (href: string) => {
    if (href === '/dashboard' || href === '/admin/dashboard') {
      return (
        location.pathname === href &&
        (location.search === '' || location.search === '?tab=overview')
      );
    }
    if (href.includes('?')) {
      return location.pathname + location.search === href;
    }
    return location.pathname === href || location.pathname.startsWith(href + '/');
  };

  const activeNavSections = isAdmin ? adminNavSections : (isInstructor ? instructorNavSections : studentNavSections);
  const showSidebar = isAdmin || isInstructor;
  const isPracticeLabRoute = location.pathname.startsWith('/dashboard/practice-lab');
  const isQuantumLabTab =
    location.pathname === '/dashboard' &&
    new URLSearchParams(location.search).get('tab') === 'quantum-lab';

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex font-['Sora']">
      <SEOHead title="Dashboard" description="KaizenQ Workspace Dashboard" noindex={true} />

      {showSidebar && sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-slate-900/40 z-40 lg:hidden"
        />
      )}

      {showSidebar && (
        <aside
        className={`fixed top-0 left-0 bottom-0 w-64 bg-white dark:bg-slate-900 border-r border-slate-200/90 dark:border-slate-800 z-50 flex flex-col transition-transform duration-200 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-[110%]'
          }`}
      >
        <div className="flex flex-col h-full min-h-0">
          {/* Top Brand Bar */}
          <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
            <Link to="/" className="shrink-0">
              <BrandLogo size="sm" showSubtitle={true} />
            </Link>
            <button
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-2.5 rounded-lg cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile Search Inside Drawer */}
          <form onSubmit={handleHeaderSearchSubmit} className="px-3.5 pt-4 lg:hidden">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={headerSearch}
                onChange={(e) => setHeaderSearch(e.target.value)}
                placeholder="Search courses, labs..."
                className="w-full h-11 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-lg pl-9 pr-3 text-base sm:text-sm text-slate-700 dark:text-zinc-200 focus:outline-none focus:border-indigo-400"
              />
            </div>
          </form>

          {/* Navigation Section Links */}
          <nav className="flex-1 min-h-0 overflow-y-auto px-3.5 py-5 lg:py-6 flex flex-col justify-start">
            {activeNavSections.map((section, idx) => (
              <div key={idx} className={idx > 0 ? 'mt-6 space-y-2' : 'space-y-2.5'}>
                {section.title && (
                  <div className="px-3.5 pb-1 pt-1">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
                      {section.title}
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  {section.items.map((item: any) => {
                    const Icon = item.icon;
                    const isActive = isNavItemActive(item.href);

                    return (
                      <Link
                        key={item.name}
                        to={item.href}
                        onClick={() => setSidebarOpen(false)}
                        className={`flex items-center gap-3.5 px-3.5 py-3 min-h-[44px] rounded-xl text-sm font-semibold transition-all ${isActive
                          ? 'bg-gradient-to-r from-indigo-500/15 via-violet-500/10 to-cyan-500/10 border border-indigo-500/20 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                          }`}
                      >
                        <Icon
                          className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                            }`}
                        />
                        <span className="truncate flex-1">{item.name}</span>
                        {item.badge > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>
        </aside>
      )}

      <div className={`${showSidebar ? 'lg:pl-64' : ''} flex-1 flex flex-col min-w-0`}>
        {!(isPracticeLabRoute && !showSidebar) && (
          <header className="min-h-16 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 px-3 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-30">

          <div className="flex items-center gap-3 flex-1 max-w-xl">
            {showSidebar && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white p-2.5 rounded-lg shrink-0 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            <Link to="/" className={`${showSidebar ? 'lg:hidden' : ''} shrink-0 flex items-center`}>
              <BrandLogo size="sm" showSubtitle={false} />
            </Link>

            <form onSubmit={handleHeaderSearchSubmit} className="relative flex-1 max-w-md hidden md:block">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={headerSearch}
                onChange={(e) => setHeaderSearch(e.target.value)}
                placeholder="Search courses, labs, internships..."
                className="w-full bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 rounded-lg py-2 pl-9 pr-14 text-base lg:text-sm text-slate-700 dark:text-zinc-200 focus:outline-none focus:border-indigo-400 dark:focus:border-indigo-600 font-medium placeholder:text-slate-400 dark:placeholder:text-zinc-500 transition-colors"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded">
                Ctrl K
              </kbd>
            </form>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />

            <div className="relative">
              <button
                onClick={() => {
                  setProfileOpen(false);
                  setNotificationsOpen(!notificationsOpen);
                }}
                className="p-2 text-slate-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 relative transition-colors cursor-pointer"
                title="Notifications"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold ring-2 ring-white dark:ring-zinc-900 flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <>
                  <div
                    onClick={() => setNotificationsOpen(false)}
                    className="fixed inset-0 z-40"
                    aria-hidden="true"
                  />
                  <div className="fixed inset-x-3 top-[68px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-96 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden flex flex-col max-h-[75vh] sm:max-h-[520px]">
                  {/* Top Header */}
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between shrink-0 bg-slate-50/50 dark:bg-slate-900/50">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="font-heading font-bold text-xs text-slate-900 dark:text-white">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-cyan-400 border border-blue-500/20 text-[10px] font-black">
                          {unreadCount} New
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          onClick={handleMarkAllRead}
                          className="text-[11px] text-blue-600 dark:text-cyan-400 hover:underline font-bold flex items-center gap-1 cursor-pointer transition-colors"
                          title="Mark all as read"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>Mark all read</span>
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          onClick={handleClearAll}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          title="Clear all notifications"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filter Tabs */}
                  <div className="px-3 pt-2.5 pb-2 border-b border-slate-100 dark:border-slate-800/60 flex items-center gap-1.5 shrink-0 bg-white dark:bg-slate-950">
                    {[
                      { id: 'all', label: 'All', count: notifications.length },
                      { id: 'unread', label: 'Unread', count: unreadCount },
                      { id: 'learning', label: 'Learning' },
                      { id: 'system', label: 'System' },
                    ].map((tab) => {
                      const isTabActive = notificationFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          onClick={() => setNotificationFilter(tab.id as any)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${isTabActive
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900'
                            }`}
                        >
                          <span>{tab.label}</span>
                          {tab.count !== undefined && tab.count > 0 && (
                            <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono font-bold ${isTabActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}>
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {webNotificationService.getPermission() !== 'granted' && (
                    <div className="px-3 pt-2 shrink-0">
                      <button
                        onClick={async () => {
                          const perm = await webNotificationService.requestPermission();
                          if (perm === 'granted') {
                            await webNotificationService.subscribeToWebPush().catch(() => null);
                            toast.success('Browser notifications enabled on this device.');
                          } else {
                            toast.error('Notifications blocked. Allow them in browser site settings.');
                          }
                          setNotificationsOpen(false);
                        }}
                        className="w-full min-h-10 rounded-lg bg-blue-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Enable browser / app notifications
                      </button>
                    </div>
                  )}

                  {/* Notifications List */}
                  <div className="p-3 space-y-2 overflow-y-auto flex-1 scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-800">
                    {filteredNotifications.length === 0 ? (
                      <div className="py-12 flex flex-col items-center justify-center text-center space-y-2 text-slate-400">
                        <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-400">
                          <Bell className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          {notificationFilter === 'unread' ? "You're all caught up!" : "No notifications in this view"}
                        </span>
                        <p className="text-[10px] text-slate-400 max-w-56">
                          System alerts and course updates will appear here.
                        </p>
                      </div>
                    ) : (
                      filteredNotifications.map((n) => {
                        const isLearning = n.type === 'course' || n.type === 'assignment' || n.type === 'certificate';
                        const isAchievement = n.type === 'achievement';
                        const isAssignment = n.type === 'assignment';

                        return (
                          <div
                            key={n.id}
                            className={`p-3 rounded-xl text-xs space-y-2 border transition-all duration-200 relative group ${n.read
                              ? 'bg-slate-50/80 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800/60 text-slate-600 dark:text-slate-400'
                              : 'bg-linear-to-r from-blue-50/80 via-indigo-50/40 to-cyan-50/60 dark:from-blue-950/40 dark:via-indigo-950/20 dark:to-cyan-950/30 border-blue-200/90 dark:border-blue-800/60 text-slate-900 dark:text-zinc-100 shadow-xs'
                              }`}
                          >
                            <div className="flex items-start gap-3">
                              {/* Icon Box */}
                              <div className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center shadow-xs ${isAchievement
                                ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                                : isAssignment
                                  ? 'bg-cyan-500/10 text-cyan-500 border border-cyan-500/20'
                                  : isLearning
                                    ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20'
                                    : 'bg-purple-500/10 text-purple-500 border border-purple-500/20'
                                }`}>
                                {isAchievement ? (
                                  <Award className="w-4 h-4" />
                                ) : isAssignment ? (
                                  <Terminal className="w-4 h-4" />
                                ) : isLearning ? (
                                  <BookOpen className="w-4 h-4" />
                                ) : (
                                  <Bell className="w-4 h-4" />
                                )}
                              </div>

                              {/* Title & Desc */}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    onClick={() => handleMarkSingleRead(n.id, n.link)}
                                    className="font-bold text-xs text-slate-900 dark:text-white cursor-pointer hover:text-blue-600 dark:hover:text-cyan-400 truncate flex items-center gap-1.5"
                                  >
                                    {!n.read && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-cyan-400 shrink-0 animate-pulse" />
                                    )}
                                    <span>{n.title}</span>
                                  </span>

                                  <span className="text-[10px] text-slate-400 font-medium shrink-0">
                                    {n.time}
                                  </span>
                                </div>

                                <p
                                  onClick={() => handleMarkSingleRead(n.id, n.link)}
                                  className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed cursor-pointer"
                                >
                                  {n.desc}
                                </p>

                                {/* Bottom Action Strip */}
                                <div className="flex items-center justify-between pt-1">
                                  {n.link ? (
                                    <button
                                      onClick={() => handleMarkSingleRead(n.id, n.link)}
                                      className="text-[10.5px] font-bold text-blue-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                                    >
                                      <span>View details</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </button>
                                  ) : (
                                    <div />
                                  )}

                                  <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleRead(n.id);
                                      }}
                                      className={`p-1 rounded-lg transition-colors cursor-pointer ${n.read
                                        ? 'text-slate-400 hover:text-blue-600 hover:bg-slate-200/50 dark:hover:bg-slate-800'
                                        : 'text-blue-600 dark:text-cyan-400 hover:bg-blue-100 dark:hover:bg-blue-900/40'
                                        }`}
                                      title={n.read ? 'Mark as unread' : 'Mark as read'}
                                    >
                                      <CheckCheck className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteSingle(n.id);
                                      }}
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                      title="Delete notification"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => {
                  setNotificationsOpen(false);
                  setProfileOpen(!profileOpen);
                }}
                className="flex items-center gap-2 py-1 px-1.5 sm:px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {userProfile?.photoURL || user?.photoURL ? (
                  <img loading="lazy" decoding="async"
                    src={userProfile?.photoURL || user?.photoURL || ''}
                    alt={userProfile?.name || 'User'}
                    className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {(userProfile?.name || user?.displayName || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="hidden lg:block text-left leading-tight">
                  <span className="block font-semibold text-xs text-slate-800 dark:text-zinc-200 truncate max-w-28">
                    {(userProfile?.name && userProfile.name !== 'Student User' ? userProfile.name : '') || userProfile?.fullName || user?.displayName || 'Student'}
                  </span>
                  <span className="block text-[10px] text-slate-500 capitalize">
                    {userProfile?.role || 'Student'}
                  </span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <>
                  <div
                    onClick={() => setProfileOpen(false)}
                    className="fixed inset-0 z-40"
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-24px)] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl p-2 z-50 space-y-1">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-zinc-800">
                      <span className="block font-bold text-xs text-slate-900 dark:text-zinc-100 truncate">
                        {(userProfile?.name && userProfile.name !== 'Student User' ? userProfile.name : '') || userProfile?.fullName || user?.displayName || userProfile?.githubUsername || 'Learner'}
                      </span>
                      <span className="block text-[10px] text-slate-500 dark:text-zinc-500 truncate">
                        {userProfile?.email || user?.email}
                      </span>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setProfileOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>View Profile</span>
                    </Link>
                    <Link
                      to="/settings"
                      onClick={() => setProfileOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Settings</span>
                    </Link>
                    <button
                      onClick={handleSignOutClick}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          </header>
        )}

        <main
          className={
            isPracticeLabRoute && !showSidebar
              ? 'flex-1 w-full h-screen overflow-hidden p-0 m-0'
              : isQuantumLabTab
                ? 'flex-1 w-full p-0 m-0 overflow-x-hidden'
                : isAdmin
                ? 'flex-1 px-3 sm:px-6 lg:px-8 xl:px-10 py-4 sm:py-6 pb-28 lg:pb-10 max-w-[1600px] w-full mx-auto overflow-x-clip'
                : 'flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-20 sm:pb-24 max-w-6xl w-full mx-auto overflow-x-hidden'
          }
        >
          <Outlet />
        </main>
      </div>

      {isAdmin && !isInstructor && (
        <div className="lg:hidden">
        <AdminIsometricMenu
          items={adminNavSections[0]?.items}
          isItemActive={isNavItemActive}
        />
        </div>
      )}
      {!isAdmin && !isInstructor && !isPracticeLabRoute && <StudentDockMenu />}
      {/* Above the dock on phones, beside it on wider screens. */}
      <GlobalTutor launcherClassName={isAdmin ? 'bottom-28 lg:bottom-6' : 'bottom-24 sm:bottom-6'} />

      <LogoutConfirmModal
        isOpen={logoutModalOpen}
        userName={userProfile?.name || user?.displayName || userProfile?.fullName || 'User'}
        userEmail={userProfile?.email || user?.email || undefined}
        userRole={userProfile?.role || 'student'}
        userAvatar={userProfile?.photoURL || user?.photoURL || undefined}
        onConfirm={handleConfirmSignOut}
        onCancel={() => setLogoutModalOpen(false)}
        isProcessing={isLoggingOut}
      />
    </div>
  );
};
