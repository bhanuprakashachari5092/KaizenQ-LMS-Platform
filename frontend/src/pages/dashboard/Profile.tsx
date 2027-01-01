import '../../styles/app.css';
import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  User,
  Mail,
  Phone,
  GraduationCap,
  Code2,
  Globe,
  Link2,
  Save,
  CheckCircle2,
  ShieldCheck,
  BookOpen,
  Award,
  Flame,
  Clock,
  Settings,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useCourses } from '@/contexts/CourseContext';
import { courseService } from '@/services/courseService';
import { courseTimeService } from '@/services/courseTimeService';
import { AchievementService, CertificateService } from '@/services/achievementService';
import { BrandLogo } from '@/components/common/BrandLogo';
import { SEOHead } from '@/components/seo/SEOHead';

export const Profile: React.FC = () => {
  const { user, userProfile, updateUserProfile, connectGithubRepos } = useAuth();
  const [connectingGithub, setConnectingGithub] = useState(false);
  const { courses } = useCourses();
  const navigate = useNavigate();

  const userId = userProfile?.uid || user?.uid || 'default_student';

  const [fullName, setFullName] = useState('');
  const [headline, setHeadline] = useState('');
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [college, setCollege] = useState('');
  const [branch, setBranch] = useState('');
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [portfolio, setPortfolio] = useState('');
  const [saving, setSaving] = useState(false);
  const [enrolledCount, setEnrolledCount] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);

  const streakService = useMemo(() => new AchievementService(), []);
  const certService = useMemo(() => new CertificateService(), []);

  useEffect(() => {
    if (!userProfile && !user) return;
    setFullName(
      (userProfile?.fullName && userProfile.fullName !== 'Student User' ? userProfile.fullName : '') ||
        userProfile?.name ||
        user?.displayName ||
        ''
    );
    setHeadline(userProfile?.headline || '');
    setPhone(userProfile?.phone || '');
    setBio(userProfile?.bio || '');
    setCollege(userProfile?.college || '');
    setBranch(userProfile?.branch || '');
    setYear(userProfile?.year || '');
    setSemester(userProfile?.semester || '');
    setSkillsText(Array.isArray(userProfile?.skills) ? userProfile.skills.join(', ') : '');
    setGithubUrl(
      userProfile?.githubUrl ||
        (userProfile?.githubUsername ? `https://github.com/${userProfile.githubUsername}` : '')
    );
    setLinkedin(userProfile?.linkedin || '');
    setPortfolio(userProfile?.portfolio || '');
  }, [userProfile, user]);

  useEffect(() => {
    let mounted = true;
    courseService
      .getEnrolledCourses(userId)
      .then((list) => {
        if (!mounted) return;
        setEnrolledCount(list.length);
        const done = list.filter((c) => {
          const cp = courseService.getCourseCheckpoint(c.id, userId);
          return cp && cp.progressPercent >= 100;
        }).length;
        setCompletedCount(done);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [userId]);

  const dailyStreak = useMemo(() => streakService.getStreaks(userId).dailyStreak || 0, [streakService, userId]);
  const totalActiveSeconds = useMemo(() => courseTimeService.getTotalActiveSeconds(userId), [userId]);
  const earnedCertsCount = useMemo(() => certService.getCertificates(userId).length, [certService, userId]);

  const handleBack = () => {
    if (window.history.state && typeof window.history.state.idx === 'number' && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate(userProfile?.role === 'admin' ? '/admin/dashboard' : '/dashboard');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      toast.error('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      const parsedSkills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const cleanGithub = githubUrl.trim();
      const ghMatch = cleanGithub.match(/github\.com\/([^/?#]+)/i);

      const ghHandle = ghMatch ? ghMatch[1] : userProfile?.githubUsername;
      const ghAvatar = ghHandle ? `https://github.com/${ghHandle}.png?size=240` : undefined;

      await updateUserProfile({
        fullName: fullName.trim(),
        name: fullName.trim(),
        headline: headline.trim(),
        phone: phone.trim(),
        bio: bio.trim(),
        college: college.trim(),
        branch: branch.trim(),
        year: year.trim(),
        semester: semester.trim(),
        skills: parsedSkills,
        githubUrl: cleanGithub,
        githubUsername: ghHandle,
        ...(ghAvatar ? { photoURL: ghAvatar } : {}),
        linkedin: linkedin.trim(),
        portfolio: portfolio.trim(),
      });
      toast.success('Profile details saved.');
    } catch {
      toast.error('Could not save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const email = userProfile?.email || user?.email || '';
  const roleLabel = userProfile?.role || 'student';
  const ghMatchInline = githubUrl.trim().match(/github\.com\/([^/?#]+)/i);
  const ghUsername = (ghMatchInline?.[1] || userProfile?.githubUsername || '').trim();
  const githubAvatarUrl = ghUsername ? `https://github.com/${ghUsername}.png?size=240` : '';
  const fallbackAvatarUrl = userProfile?.photoURL || user?.photoURL || '';
  const avatarUrl = githubAvatarUrl || fallbackAvatarUrl;
  const initial = (fullName || email || 'S').charAt(0).toUpperCase();
  const joinedDate = userProfile?.createdAt
    ? new Date(userProfile.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Active Member';

  return (
    <div className="min-h-screen bg-[#f8fafc] dark:bg-slate-950 text-slate-900 dark:text-zinc-100 font-['Sora']">
      <SEOHead title="My Profile — KaizenQ" description="View and manage your profile, academic details, and progress." />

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
            <Link to="/dashboard" className="hidden sm:flex items-center">
              <BrandLogo size="sm" showSubtitle={false} />
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/settings"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors"
              aria-label="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
            <button
              type="submit"
              form="profile-editor-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-14">
        <div>
          <h1 className="font-heading font-bold text-2xl text-slate-900 dark:text-white tracking-tight">
            My Profile
          </h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Complete your personal, academic, and portfolio details
          </p>
        </div>

        {/* Account Overview Card */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {avatarUrl ? (
              <img loading="lazy" decoding="async"
                src={avatarUrl}
                alt={fullName || 'User'}
                onError={(e) => {
                  const img = e.currentTarget;
                  if (fallbackAvatarUrl && img.src !== fallbackAvatarUrl) {
                    img.src = fallbackAvatarUrl;
                  }
                }}
                className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-xl shrink-0">
                {initial}
              </div>
            )}
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-heading font-bold text-base text-slate-900 dark:text-white truncate">
                  {fullName || 'Student'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                  {roleLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Verified
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>{email}</span>
              </p>
              <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                Member since {joinedDate}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-800/60 px-3 py-2 rounded-lg border border-slate-200/80 dark:border-zinc-700">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Sign-in: {userProfile?.provider === 'github.com' ? 'GitHub' : userProfile?.provider === 'google.com' ? 'Google' : 'Email & Password'}</span>
          </div>
        </div>

        {/* Learning Progress & Streak Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Enrolled Courses</span>
              <BookOpen className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{enrolledCount}</p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Learning Streak</span>
              <Flame className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{dailyStreak} Days</p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Completed / Certs</span>
              <Award className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">
              {completedCount} / {earnedCertsCount}
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Study Time</span>
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-white">
              {courseTimeService.formatSecondsToReadable(totalActiveSeconds)}
            </p>
          </div>
        </div>

        {/* Complete Editable Details Form */}
        <form id="profile-editor-form" onSubmit={handleSave} className="space-y-5">
          {/* 1. Personal & Contact Details */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
              <User className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
                Personal &amp; Contact Information
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  disabled
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-xs text-slate-500 dark:text-zinc-400 cursor-not-allowed"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Headline
                </label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. Computer Science Student | Full-Stack Developer"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                Bio / About
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Write a short summary about your background, interests, and goals..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
              />
            </div>
          </div>

          {/* 2. Academic & Technical Skills */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
              <GraduationCap className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
                Education &amp; Skills
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1 sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  College / University
                </label>
                <input
                  type="text"
                  value={college}
                  onChange={(e) => setCollege(e.target.value)}
                  placeholder="Enter your college or university name"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Degree / Branch
                </label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="e.g. B.Tech Computer Science"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Year / Batch
                  </label>
                  <input
                    type="text"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="e.g. 3rd Year / 2026"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Semester
                  </label>
                  <input
                    type="text"
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    placeholder="e.g. Sem 6"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Skills (comma separated)
                </label>
                <div className="relative">
                  <Code2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder="React, Java, Python, SQL, Linux, Git"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Links & Social Profiles */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
              <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="font-heading font-bold text-sm text-slate-900 dark:text-white">
                Links &amp; Profiles
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  GitHub URL
                </label>
                <div className="relative">
                  <Link2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="url"
                    value={githubUrl}
                    onChange={(e) => setGithubUrl(e.target.value)}
                    placeholder="https://github.com/username"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  LinkedIn URL
                </label>
                <div className="relative">
                  <Link2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="url"
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="https://linkedin.com/in/username"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  Portfolio Website
                </label>
                <div className="relative">
                  <Globe className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="url"
                    value={portfolio}
                    onChange={(e) => setPortfolio(e.target.value)}
                    placeholder="https://yourportfolio.com"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <p className="text-xs text-slate-500 dark:text-zinc-400 flex-1">
                {userProfile?.githubConnected
                  ? '✅ GitHub connected — admin can view your public & private repositories and projects.'
                  : 'Connect GitHub so your mentors/admin can view your public & private repositories and projects. You approve access on GitHub; you can revoke it anytime in GitHub Settings → Applications.'}
              </p>
              <button
                type="button"
                disabled={connectingGithub}
                onClick={async () => {
                  setConnectingGithub(true);
                  try {
                    const u = await connectGithubRepos();
                    toast.success(u ? `GitHub connected as @${u}` : 'GitHub connected');
                  } catch (e: any) {
                    toast.error(e?.message || 'GitHub connect failed. Please try again.');
                  } finally { setConnectingGithub(false); }
                }}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {connectingGithub ? 'Connecting…' : userProfile?.githubConnected ? 'Reconnect GitHub' : 'Connect GitHub (private repos)'}
              </button>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
};
