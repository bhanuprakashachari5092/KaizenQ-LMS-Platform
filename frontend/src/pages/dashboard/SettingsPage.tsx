import React, { useState, useEffect } from 'react';
import { lazyWithRecovery } from '@/lib/chunkRecovery';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Lock,
  Moon,
  Sun,
  Receipt,
  CheckCircle2,
  Volume2,
  LogOut,
  RefreshCw,
  Code2,
  UserCheck,
  FileText,
  Globe,
  ChevronRight,
  Award,
  BookOpen,
  Briefcase,
  LayoutGrid,
  Download,
  Building2,
  Share2,
  Copy,
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { API_BASE_URL } from '@/config/api';
import { BrandLogo } from '@/components/common/BrandLogo';
import { SEOHead } from '@/components/seo/SEOHead';
import { webNotificationService } from '@/services/webNotificationService';
import { notificationService } from '@/services/notificationService';
import { isAdminUserEmail } from '@/utils/adminAuth';

const ResumeBuilder = lazyWithRecovery(() =>
  import('@/components/courses/ResumeBuilder').then((m) => ({ default: m.ResumeBuilder }))
);
const PortfolioBuilder = lazyWithRecovery(() =>
  import('@/components/portfolio/PortfolioBuilder').then((m) => ({ default: m.PortfolioBuilder }))
);

interface PaymentRecord {
  id: string;
  orderId?: string;
  courseTitle?: string;
  plan?: string;
  date?: string;
  paidAt?: string;
  createdAt?: string;
  amount: number | string;
  status: string;
  paymentMethod?: string;
}

export const SettingsPage: React.FC = () => {
  const { user, userProfile, resetPassword, logout } = useAuth();
  const { kqAppearance, setKqAppearance } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSection = (searchParams.get('section') as 'general' | 'resume' | 'portfolio') || 'general';

  const setActiveSection = (section: 'general' | 'resume' | 'portfolio') => {
    if (section === 'general') {
      setSearchParams({});
    } else {
      setSearchParams({ section });
    }
  };

  const userId = userProfile?.uid || user?.uid || 'default_student';
  const email = userProfile?.email || user?.email || '';
  const isAdmin =
    userProfile?.role === 'admin' ||
    isAdminUserEmail(email);
  const prefsKey = `kaizenq_settings_prefs_${userId}`;

  const [emailUpdates, setEmailUpdates] = useState(true);
  const [courseReminders, setCourseReminders] = useState(true);
  const [internshipAlerts, setInternshipAlerts] = useState(true);
  const [defaultIdeLang, setDefaultIdeLang] = useState('python');
  const [soundEffects, setSoundEffects] = useState(() => localStorage.getItem('shaivika_sound_muted') !== 'true');

  const [transactions, setTransactions] = useState<PaymentRecord[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [sendingReset, setSendingReset] = useState(false);
  const [cohortInput, setCohortInput] = useState(() => (searchParams.get('cohort') || '').toUpperCase());
  const [joinedCohort, setJoinedCohort] = useState<{ code: string; collegeName: string } | null>(() => {
    const c = (userProfile as any)?.cohortCode;
    const n = (userProfile as any)?.collegeName;
    return c ? { code: String(c), collegeName: String(n || c) } : null;
  });
  const [joiningCohort, setJoiningCohort] = useState(false);

  const handleJoinCohort = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = cohortInput.trim().toUpperCase();
    if (!cleanCode) {
      toast.error('Enter a valid cohort invite code.');
      return;
    }
    if (!isFirebaseConfigured || !db || !user?.uid) {
      toast.error('Sign in to link your account to a college cohort.');
      return;
    }
    setJoiningCohort(true);
    try {
      const cohortSnap = await getDoc(doc(db, 'cohorts', cleanCode));
      if (!cohortSnap.exists()) {
        toast.error('Cohort invite code not found.');
        return;
      }
      const data = cohortSnap.data() || {};
      if (data.isActive === false) {
        toast.error('This cohort invite code is currently paused.');
        return;
      }
      const collegeName = String(data.collegeName || cleanCode);
      await setDoc(
        doc(db, 'profiles', user.uid),
        { cohortCode: cleanCode, collegeName },
        { merge: true }
      );
      setJoinedCohort({ code: cleanCode, collegeName });
      toast.success(`Joined ${collegeName} (${cleanCode})!`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to join cohort.');
    } finally {
      setJoiningCohort(false);
    }
  };
  const [pushStatus, setPushStatus] = useState<{
    supported: boolean;
    pushSupported: boolean;
    permission: NotificationPermission;
    subscribed: boolean;
    vapidConfigured: boolean;
  }>({
    supported: webNotificationService.isSupported(),
    pushSupported: webNotificationService.isPushSupported(),
    permission: webNotificationService.getPermission(),
    subscribed: false,
    vapidConfigured: Boolean(webNotificationService.getVapidPublicKey()),
  });
  const [updatingPush, setUpdatingPush] = useState(false);

  const refreshPushStatus = async () => {
    const status = await webNotificationService.getPushSubscriptionStatus();
    setPushStatus(status);
  };

  useEffect(() => {
    refreshPushStatus();
  }, []);

  const handleEnableBrowserNotifications = async () => {
    setUpdatingPush(true);
    try {
      await webNotificationService.requestPermission();
      await refreshPushStatus();
    } finally {
      setUpdatingPush(false);
    }
  };

  const handleDisableWebPush = async () => {
    setUpdatingPush(true);
    try {
      await webNotificationService.unsubscribeFromWebPush();
      await refreshPushStatus();
      toast.info('Web Push subscription disabled on this browser.');
    } finally {
      setUpdatingPush(false);
    }
  };

  const handleTestNotification = async () => {
    await notificationService.sendNotification({
      title: 'KaizenQ Notifications Active',
      desc: 'In-app and browser notifications are working properly.',
      type: 'info',
      recipientId: userId,
      link: '/dashboard/settings',
    });
    toast.success('Test notification sent.');
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(prefsKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.emailUpdates === 'boolean') setEmailUpdates(parsed.emailUpdates);
        if (typeof parsed.courseReminders === 'boolean') setCourseReminders(parsed.courseReminders);
        if (typeof parsed.internshipAlerts === 'boolean') setInternshipAlerts(parsed.internshipAlerts);
        if (typeof parsed.defaultIdeLang === 'string') setDefaultIdeLang(parsed.defaultIdeLang);
      }
    } catch {}
  }, [prefsKey]);

  const persistPrefs = (patch: Partial<{ emailUpdates: boolean; courseReminders: boolean; internshipAlerts: boolean; defaultIdeLang: string }>) => {
    const next = {
      emailUpdates: patch.emailUpdates ?? emailUpdates,
      courseReminders: patch.courseReminders ?? courseReminders,
      internshipAlerts: patch.internshipAlerts ?? internshipAlerts,
      defaultIdeLang: patch.defaultIdeLang ?? defaultIdeLang,
    };
    if (patch.emailUpdates !== undefined) setEmailUpdates(patch.emailUpdates);
    if (patch.courseReminders !== undefined) setCourseReminders(patch.courseReminders);
    if (patch.internshipAlerts !== undefined) setInternshipAlerts(patch.internshipAlerts);
    if (patch.defaultIdeLang !== undefined) setDefaultIdeLang(patch.defaultIdeLang);

    try {
      localStorage.setItem(prefsKey, JSON.stringify(next));
      toast.success('Settings saved.');
    } catch {}
  };

  const toggleSound = (enabled: boolean) => {
    setSoundEffects(enabled);
    localStorage.setItem('shaivika_sound_muted', enabled ? 'false' : 'true');
    toast.success(enabled ? 'Sound effects enabled.' : 'Sound effects muted.');
  };

  useEffect(() => {
    if (!userId) return;
    setLoadingTransactions(true);
    const loadPayments = async () => {
      try {
        let token: string | null = null;
        if (user) {
          try {
            token = await user.getIdToken();
          } catch {}
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`${API_BASE_URL}/payments/history?studentId=${encodeURIComponent(userId)}`, { headers });
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.data)) {
            setTransactions(json.data);
          }
        }
      } catch {
        // Offline fallback
      } finally {
        setLoadingTransactions(false);
      }
    };
    loadPayments();
  }, [userId, user]);

  const handleBack = () => {
    if (window.history.state && typeof window.history.state.idx === 'number' && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate(userProfile?.role === 'admin' ? '/admin/dashboard' : '/dashboard');
    }
  };

  const handlePasswordReset = async () => {
    if (!email) return;
    setSendingReset(true);
    try {
      await resetPassword(email);
      toast.success(`Password reset link sent to ${email}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/', { replace: true });
    toast.success('Signed out.');
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-slate-950 text-slate-900 dark:text-zinc-100 font-['Sora']">
      <SEOHead title="Settings — KaizenQ" description="Manage appearance, workspace preferences, notifications, security, and payment history." />

      {/* Standalone Top Header (No Sidebar) */}
      <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <Link to={isAdmin ? '/admin/dashboard' : '/dashboard'} className="hidden sm:flex items-center">
              <BrandLogo size="sm" showSubtitle={false} />
            </Link>
          </div>

          {!isAdmin && (
            <Link
              to="/profile"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>View Profile</span>
            </Link>
          )}
        </div>
      </header>

      <main className={`${!isAdmin && activeSection !== 'general' ? 'max-w-7xl' : 'max-w-4xl'} mx-auto px-4 sm:px-6 py-6 space-y-6 pb-14 transition-all`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-heading font-bold text-2xl text-slate-900 dark:text-white tracking-tight">
              {isAdmin ? 'Admin Settings & Management' : 'Settings'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {isAdmin
                ? 'Manage students, courses, certificates, internships, portfolios, and admin account preferences'
                : 'Profile, manual Resume & Portfolio editors, account preferences, security, and receipts'}
            </p>
          </div>

          {!isAdmin && (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 overflow-x-auto">
              {[
                { id: 'general', label: 'General Settings' },
                { id: 'resume', label: 'Resume Settings' },
                { id: 'portfolio', label: 'Portfolio Settings' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id as 'general' | 'resume' | 'portfolio')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    activeSection === tab.id
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {isAdmin ? (
          <>
            {/* Admin Management Modules */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
                Platform Management
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {[
                  {
                    title: 'Students Management',
                    desc: 'Review student roster, verify accounts, bulk actions, and dispatch emails',
                    to: '/admin/students',
                    icon: UserCheck,
                    color: 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/50',
                  },
                  {
                    title: 'Courses Management',
                    desc: 'Create, edit, AI-generate, publish, and organize courses',
                    to: '/admin/courses',
                    icon: BookOpen,
                    color: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50',
                  },
                  {
                    title: 'Certificate Management',
                    desc: 'Verify issued course & internship certificates and completion records',
                    to: '/certificates/verify',
                    icon: Award,
                    color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
                  },
                  {
                    title: 'Internship Management',
                    desc: 'Manage internship openings, student applications, and milestones',
                    to: '/admin/careers',
                    icon: Briefcase,
                    color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50',
                  },
                  {
                    title: 'Portfolio Management',
                    desc: 'Manage student portfolio templates and showcase layouts',
                    to: '/portfolio-templates',
                    icon: LayoutGrid,
                    color: 'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/50',
                  },
                  {
                    title: 'Transaction History',
                    desc: 'View completed course purchases and verified student payments',
                    to: '/admin/transactions',
                    icon: Receipt,
                    color: 'text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/50',
                  },
                  {
                    title: 'College & Bootcamp Cohorts',
                    desc: 'Create bulk seat invite codes and export partner college rosters',
                    to: '/admin/cohorts',
                    icon: Building2,
                    color: 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.title}
                      to={item.to}
                      className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 group transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.color}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-[#0284c7] transition-colors">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {item.desc}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0284c7] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Admin Appearance & Account */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-[#0284c7]">
                  {kqAppearance === 'night' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">Theme Mode</p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">Switch between Light and Dark theme</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setKqAppearance(kqAppearance === 'night' ? 'day' : 'night')}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800"
              >
                {kqAppearance === 'night' ? 'Dark' : 'Light'}
              </button>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-600 dark:text-zinc-300">
                  <Lock className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">Admin Account</p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">{email || 'Signed in'}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sendingReset}
                  onClick={handlePasswordReset}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  {sendingReset ? 'Sending...' : 'Reset Password'}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </>
        ) : activeSection === 'resume' ? (
          <React.Suspense
            fallback={
              <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                Loading Resume Editor...
              </div>
            }
          >
            <ResumeBuilder mode="edit" />
          </React.Suspense>
        ) : activeSection === 'portfolio' ? (
          <React.Suspense
            fallback={
              <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                Loading Portfolio Editor...
              </div>
            }
          >
            <PortfolioBuilder mode="edit" />
          </React.Suspense>
        ) : (
          <>
        {/* 0. Profile & Career Builders */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
          <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
            Profile &amp; Career Builders
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
            <Link
              to="/profile"
              className="flex items-center justify-between gap-3 py-3 first:pt-1 group transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50">
                  <UserCheck className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Profile Settings
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Update your personal details, avatar, and public student profile
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </Link>

            <button
              type="button"
              onClick={() => setActiveSection('resume')}
              className="w-full text-left flex items-center justify-between gap-3 py-3 group transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50">
                  <FileText className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Resume Settings (Manual Edit)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Manually edit your resume template, experience, projects, and skills
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('portfolio')}
              className="w-full text-left flex items-center justify-between gap-3 py-3 last:pb-1 group transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50">
                  <Globe className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Portfolio Settings (Manual Edit)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Manually edit your portfolio bio, projects, theme, and publish settings
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          </div>
        </div>

        {/* 1. Appearance & Workspace */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
            Appearance &amp; Workspace
          </h2>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Color Theme</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Choose between light and dark interface
              </p>
            </div>
            <div className="inline-flex items-center self-start sm:self-auto p-1 rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setKqAppearance('day')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  kqAppearance === 'day'
                    ? 'bg-white dark:bg-zinc-900 text-indigo-600 shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => setKqAppearance('night')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  kqAppearance === 'night'
                    ? 'bg-white dark:bg-zinc-900 text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <Code2 className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Default Practice IDE Language</p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">Pre-selected runtime when opening coding labs</p>
              </div>
            </div>
            <select
              value={defaultIdeLang}
              onChange={(e) => persistPrefs({ defaultIdeLang: e.target.value })}
              className="w-full sm:w-auto h-9 sm:h-8 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-medium text-slate-700 dark:text-zinc-200 focus:outline-hidden focus:border-indigo-500 cursor-pointer"
            >
              <option value="python">Python 3</option>
              <option value="java">Java 21</option>
              <option value="javascript">JavaScript</option>
              <option value="c">C</option>
              <option value="sql">SQL</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <Volume2 className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Interactive Sound Effects</p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">Play subtle feedback tones on completions</p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={soundEffects}
              onChange={(e) => toggleSound(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </div>
        </div>

        {/* 2. Notifications */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
            <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
              Notifications
            </h2>
          </div>

          <label className="flex items-center justify-between gap-4 py-1.5 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Course Progress Updates</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">Alerts for quiz results and unlocked certificates</p>
            </div>
            <input
              type="checkbox"
              checked={courseReminders}
              onChange={(e) => persistPrefs({ courseReminders: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-1.5 border-t border-slate-100 dark:border-zinc-800 pt-3 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Internship Status Alerts</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">Application review, interview, and task feedback notices</p>
            </div>
            <input
              type="checkbox"
              checked={internshipAlerts}
              onChange={(e) => persistPrefs({ internshipAlerts: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-1.5 border-t border-slate-100 dark:border-zinc-800 pt-3 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Product &amp; Curriculum Announcements</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">Occasional email updates when new courses launch</p>
            </div>
            <input
              type="checkbox"
              checked={emailUpdates}
              onChange={(e) => persistPrefs({ emailUpdates: e.target.checked })}
              className="w-4 h-4 accent-indigo-600 cursor-pointer"
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-zinc-800 pt-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                Browser &amp; Web Push Notifications
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {pushStatus.permission === 'denied'
                  ? 'Blocked in browser settings — allow notifications for this site to enable.'
                  : pushStatus.subscribed
                  ? 'Active & subscribed for background Web Push alerts.'
                  : pushStatus.permission === 'granted'
                  ? 'Browser permission granted. Ready for instant alerts.'
                  : 'Receive real-time alerts even when switching tabs.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {(pushStatus.permission !== 'granted' ||
                (pushStatus.pushSupported && pushStatus.vapidConfigured && !pushStatus.subscribed)) && (
                <button
                  type="button"
                  onClick={handleEnableBrowserNotifications}
                  disabled={updatingPush || pushStatus.permission === 'denied'}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {updatingPush
                    ? 'Enabling...'
                    : pushStatus.permission === 'granted'
                    ? 'Enable Web Push'
                    : 'Enable Notifications'}
                </button>
              )}
              {pushStatus.permission === 'granted' && (
                <button
                  type="button"
                  onClick={handleTestNotification}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                >
                  Send Test
                </button>
              )}
              {pushStatus.subscribed && (
                <button
                  type="button"
                  onClick={handleDisableWebPush}
                  disabled={updatingPush}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Disable Push
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 3. Account & Security */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
            <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
              Account &amp; Security
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200">Signed-in Email</p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {email || 'Not available'} ({userProfile?.provider === 'github.com' ? 'GitHub Sign-In' : userProfile?.provider === 'google.com' ? 'Google Sign-In' : 'Email & Password'})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const exportPayload = {
                    exportedAt: new Date().toISOString(),
                    profile: {
                      uid: userId,
                      email,
                      name: userProfile?.name || user?.displayName || '',
                      role: userProfile?.role || 'student',
                      provider: userProfile?.provider || 'password',
                      githubUsername: userProfile?.githubUsername || '',
                    },
                    preferences: {
                      emailUpdates,
                      courseReminders,
                      internshipAlerts,
                      defaultIdeLang,
                      soundEffects,
                    },
                    transactions,
                  };
                  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `kaizenq-my-data-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  toast.success('Your account data export has been downloaded.');
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export My Data</span>
              </button>
              {userProfile?.provider !== 'github.com' && userProfile?.provider !== 'google.com' && email && (
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  disabled={sendingReset}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-60"
                >
                  {sendingReset ? 'Sending...' : 'Reset Password'}
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3.5 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold text-rose-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>College / Bootcamp Cohort</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {joinedCohort
                  ? `Linked to ${joinedCohort.collegeName} (${joinedCohort.code})`
                  : 'Have an invite code from your college or bootcamp? Link your account here.'}
              </p>
            </div>

            <form onSubmit={handleJoinCohort} className="flex items-center gap-2">
              <input
                type="text"
                value={cohortInput}
                onChange={(e) => setCohortInput(e.target.value.toUpperCase())}
                placeholder="INVITE-CODE"
                className="w-36 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono font-bold uppercase focus:border-indigo-500 focus:outline-hidden"
              />
              <button
                type="submit"
                disabled={joiningCohort}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {joiningCohort ? 'Linking...' : joinedCohort ? 'Update' : 'Join Cohort'}
              </button>
            </form>
          </div>

          {!isAdmin && (
            <div className="pt-4 border-t border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Refer Friends &amp; Grow Together</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Your Referral Code:{' '}
                  <span className="font-mono font-bold text-indigo-600 dark:text-cyan-400">
                    KQ-{userId.slice(0, 6).toUpperCase()}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const code = `KQ-${userId.slice(0, 6).toUpperCase()}`;
                    const url = `${window.location.origin}/auth/signup?ref=${encodeURIComponent(code)}`;
                    try {
                      await navigator.clipboard.writeText(url);
                      toast.success('Referral link copied!');
                    } catch {
                      toast.error('Failed to copy referral link.');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Join me on KaizenQ Academy to learn Kubernetes, Python, React & build your developer portfolio! Sign up here: ${typeof window !== 'undefined' ? window.location.origin : 'https://kaizenq.in'}/auth/signup?ref=KQ-${userId.slice(0, 6).toUpperCase()}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share on WhatsApp</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* 4. Payment History */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
            <Receipt className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
              Payment History
            </h2>
          </div>

          {loadingTransactions ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>Loading payment records...</span>
            </div>
          ) : transactions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
              No payment transactions recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-4 font-semibold">Item</th>
                    <th className="py-2 pr-4 font-semibold">Method</th>
                    <th className="py-2 pr-4 font-semibold">Date</th>
                    <th className="py-2 pr-4 font-semibold">Amount</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">
                        {tx.courseTitle || tx.plan || tx.orderId || 'Course Enrollment'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-500 dark:text-zinc-400">
                        {tx.paymentMethod || 'Razorpay / UPI'}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-500 dark:text-zinc-400">
                        {tx.paidAt || tx.date || tx.createdAt
                          ? new Date(tx.paidAt || tx.date || tx.createdAt || '').toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">
                        ₹{tx.amount}
                      </td>
                      <td className="py-2.5">
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{tx.status || 'Paid'}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
          </>
        )}
      </main>
    </div>
  );
};
