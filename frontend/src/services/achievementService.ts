import { toast } from 'sonner';
import { studentService, type StudentUser } from './studentService';
import { collection, doc, getDocs, limit, orderBy, query, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

// ================= TYPES & INTERFACES =================

export interface Certificate {
  id: string;
  courseId: string;
  courseTitle: string;
  studentName: string;
  studentId?: string;
  instructorName: string;
  completionDate: string;
  verificationId: string;
  courseDuration?: string;
  modulesCount?: number;
  score?: number;
  googleDriveLink?: string;
  certificateSource?: string;
  templateError?: string | null;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  iconName: string;
  rarity: 'Common' | 'Rare' | 'Epic' | 'Legendary';
  earnedDate: string;
}

export interface AchievementStats {
  coursesCompleted: number;
  lessonsCompleted: number;
  quizAttempts: number;
  assignmentsSubmitted: number;
  codingChallengesSolved: number;
  aiAssistantSessions: number;
  notesCreated: number;
  discussionsStarted: number;
  repliesPosted: number;
  practiceTimeSeconds: number;
}

export interface StreakState {
  dailyStreak: number;
  weeklyStreak: number;
  longestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
}

export interface LeaderboardEntry {
  rank: number;
  id?: string;
  name: string;
  avatarUrl?: string;
  githubUsername?: string;
  githubUrl?: string;
  college?: string;
  branch?: string;
  track?: string;
  xp: number;
  badgesCount: number;
  badges?: Badge[];
  coursesCompleted: number;
  streak?: number;
  level?: number;
  levelTitle?: string;
  rankChange?: number;
  isCurrentUser?: boolean;
}

// Static Badges Catalogue
export const STATIC_BADGES: Omit<Badge, 'earnedDate'>[] = [
  {
    id: 'first-challenge',
    name: 'First Challenge',
    description: 'Complete your first challenge.',
    iconName: 'Target',
    rarity: 'Common'
  },
  {
    id: 'xp-starter',
    name: 'XP Starter',
    description: 'Earn 100 XP.',
    iconName: 'Zap',
    rarity: 'Common'
  },
  {
    id: 'streak-7',
    name: '7 Day Streak',
    description: 'Learn for 7 consecutive days.',
    iconName: 'Flame',
    rarity: 'Epic'
  },
  {
    id: 'mission-master',
    name: 'Mission Master',
    description: 'Complete one full mission.',
    iconName: 'Rocket',
    rarity: 'Rare'
  },
  {
    id: 'coding-explorer',
    name: 'Coding Explorer',
    description: 'Complete 10 interactive challenges.',
    iconName: 'Terminal',
    rarity: 'Rare'
  },
  {
    id: 'course-master',
    name: 'Course Master',
    description: 'Complete an entire course.',
    iconName: 'Award',
    rarity: 'Legendary'
  }
];

// Configurable XP Multipliers
export const XP_CONFIG = {
  LESSON_COMPLETED: 20,
  QUIZ_PASSED: 30,
  ASSIGNMENT_SUBMITTED: 40,
  PRACTICE_LAB_COMPLETED: 50,
  DISCUSSION_ANSWERED: 15,
  DAILY_LEARNING: 10,
  BADGE_EARNED: 100
};

// Level XP boundaries
export const getLevelForXP = (xp: number): number => {
  if (xp <= 500) return 1;       // Beginner
  if (xp <= 1200) return 2;      // Explorer
  if (xp <= 2500) return 3;      // Learner
  if (xp <= 5000) return 4;      // Practitioner
  if (xp <= 8500) return 5;      // Professional
  if (xp <= 13000) return 6;     // Expert
  return 7;                      // Master
};

export const getLevelTitle = (level: number): string => {
  switch (level) {
    case 1: return 'Beginner';
    case 2: return 'Explorer';
    case 3: return 'Learner';
    case 4: return 'Practitioner';
    case 5: return 'Professional';
    case 6: return 'Expert';
    case 7: return 'Master';
    default: return 'Scholar';
  }
};

export const getXPRequiredForNextLevel = (level: number): number => {
  switch (level) {
    case 1: return 500;
    case 2: return 1200;
    case 3: return 2500;
    case 4: return 5000;
    case 5: return 8500;
    case 6: return 13000;
    default: return 999999; // Master level maximum
  }
};

export const getXPBaseForLevel = (level: number): number => {
  switch (level) {
    case 1: return 0;
    case 2: return 500;
    case 3: return 1200;
    case 4: return 2500;
    case 5: return 5000;
    case 6: return 8500;
    case 7: return 13000;
    default: return 13000;
  }
};

// ================= SERVICE PROVIDERS =================

// 1. XP SERVICE
export class XPService {
  private xpKeyPrefix = 'shaivika_user_xp_';
  private pointsKey = 'shaivika_points_default_student';

  getXPPoints(userId = 'default_student'): number {
    let loggedInEmail = '';
    let loggedInUid = '';
    try {
      const userRaw = localStorage.getItem('shaivika_user');
      if (userRaw) {
        const u = JSON.parse(userRaw);
        if (u.email) loggedInEmail = u.email.toLowerCase().trim();
        if (u.uid || u.id) loggedInUid = u.uid || u.id;
      }
    } catch (e) {}

    const candidateKeys = Array.from(new Set([
      `shaivika_user_xp_claims_${userId}`,
      loggedInUid ? `shaivika_user_xp_claims_${loggedInUid}` : '',
      loggedInEmail ? `shaivika_user_xp_claims_${loggedInEmail}` : '',
      'shaivika_user_xp_claims_default_student',
    ].filter(Boolean)));

    for (const key of candidateKeys) {
      const data = localStorage.getItem(key);
      if (data) {
        try {
          const parsed = JSON.parse(data);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const sum = parsed.reduce((acc: number, c: any) => acc + (typeof c.xp === 'number' ? c.xp : 0), 0);
            if (sum > 0) return sum;
          }
        } catch (e) {}
      }
    }

    const legacyCandidates = [
      `shaivika_user_xp_${userId}`,
      loggedInUid ? `shaivika_user_xp_${loggedInUid}` : '',
      `shaivika_points_${userId}`,
      'shaivika_user_xp_points',
      this.pointsKey,
    ].filter(Boolean);

    for (const lKey of legacyCandidates) {
      const val = localStorage.getItem(lKey);
      if (val) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
    }

    return 350;
  }

  addXP(points: number, activityName: string, userId = 'default_student'): number {
    const currentXp = this.getXPPoints(userId);
    const updatedXp = currentXp + points;

    // Save to claims to keep single source of truth updated
    const claimsKey = `shaivika_user_xp_claims_${userId}`;
    const claimsData = localStorage.getItem(claimsKey);
    let claimsList = [];
    if (claimsData) {
      try {
        claimsList = JSON.parse(claimsData);
      } catch (e) {}
    }
    claimsList.unshift({
      id: `claim_xp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      title: activityName,
      xp: points,
      category: 'Module Completion Bonus',
      timestamp: new Date().toISOString()
    });
    localStorage.setItem(claimsKey, JSON.stringify(claimsList));
    
    // Save to legacy keys to keep systems synced
    localStorage.setItem(`${this.xpKeyPrefix}${userId}`, String(updatedXp));
    localStorage.setItem(`shaivika_points_${userId}`, String(updatedXp));
    localStorage.setItem(this.pointsKey, String(updatedXp));

    const oldLevel = getLevelForXP(currentXp);
    const newLevel = getLevelForXP(updatedXp);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_xp_updated', { detail: { xp: updatedXp, userId, points, activityName } }));
    }

    if (newLevel > oldLevel) {
      toast.success(`🎉 Level Up! You reached Level ${newLevel} (${getLevelTitle(newLevel)})!`);
    } else {
      toast.info(`+${points} XP: ${activityName}`);
    }

    // Auto-check badges when XP updates
    const badgeService = new BadgeService();
    badgeService.checkAndAwardBadges(userId);

    // Sync to Firestore leaderboard if configured
    if (db && userId && userId !== 'default_student') {
      void (async () => {
        try {
          let profileName = 'Student Scholar';
          let profileEmail = '';
          let profilePhoto = '';
          let profileGithub = '';
          try {
            const userRaw = localStorage.getItem('shaivika_user');
            if (userRaw) {
              const u = JSON.parse(userRaw);
              profileName = u.fullName || u.name || u.displayName || profileName;
              profileEmail = u.email || '';
              profilePhoto = u.photoURL || u.profilePhoto || '';
              profileGithub = u.githubUsername || u.github || '';
            }
          } catch {}
          const streakState = new AchievementService().getStreaks(userId);
          const badgeCount = badgeService.getEarnedBadges(userId).length;
          await setDoc(
            doc(db, 'leaderboard', userId),
            {
              id: userId,
              user_id: userId,
              name: profileName,
              email: profileEmail,
              avatar_url: profilePhoto || (profileGithub ? `https://github.com/${profileGithub}.png?size=200` : `https://ui-avatars.com/api/?name=${encodeURIComponent(profileName)}&background=0284c7&color=fff&bold=true`),
              github_username: profileGithub,
              xp: updatedXp,
              streak: streakState.dailyStreak,
              level: newLevel,
              level_title: getLevelTitle(newLevel),
              badges_count: badgeCount,
              updated_at: new Date().toISOString(),
            },
            { merge: true }
          );
        } catch {}
      })();
    }

    return updatedXp;
  }

  getLevel(userId = 'default_student'): number {
    return getLevelForXP(this.getXPPoints(userId));
  }
}

// 2. BADGE SERVICE
export class BadgeService {
  private badgesKeyPrefix = 'shaivika_earned_badges_';

  private getRawStoredBadges(userId = 'default_student'): Badge[] {
    const data = localStorage.getItem(`${this.badgesKeyPrefix}${userId}`);
    if (data) {
      try {
        return JSON.parse(data);
      } catch (e) {}
    }
    return [];
  }

  getEarnedBadges(userId = 'default_student'): Badge[] {
    // Dynamically check and evaluate badges on read to ensure sync
    return this.checkAndAwardBadges(userId);
  }

  checkAndAwardBadges(userId = 'default_student'): Badge[] {
    const earned = this.getRawStoredBadges(userId);
    const earnedIds = new Set(earned.map(b => b.id));
    const statsService = new AchievementService();
    const streaks = statsService.getStreaks(userId);
    const totalXp = new XPService().getXPPoints(userId);

    // Calculate actual completed challenges dynamically from localStorage
    let completedChallenges = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('shaivika_completed_')) {
        try {
          const val = localStorage.getItem(key);
          if (val) {
            const list = JSON.parse(val);
            if (Array.isArray(list)) {
              completedChallenges += list.length;
            }
          }
        } catch (e) {}
      }
    }

    const stats = statsService.getStats(userId);
    const completedMissions = (stats as any).modulesCompleted || 0;
    const completedCourses = stats.coursesCompleted || 0;
    const dailyStreak = streaks.dailyStreak || 0;

    const newlyAwarded: Badge[] = [];
    const nowStr = new Date().toLocaleDateString();

    const tryAward = (badgeId: string) => {
      if (earnedIds.has(badgeId)) return;
      const meta = STATIC_BADGES.find(b => b.id === badgeId);
      if (meta) {
        const newBadge: Badge = {
          ...meta,
          earnedDate: nowStr
        };
        earned.push(newBadge);
        newlyAwarded.push(newBadge);
        earnedIds.add(badgeId);
        
        // Award XP and log activity
        const xpService = new XPService();
        setTimeout(() => {
          xpService.addXP(XP_CONFIG.BADGE_EARNED, `Unlocked Badge: ${meta.name}`, userId);
          this.logActivity(meta.name, userId);
        }, 300);
      }
    };

    // Evaluate Rules
    if (completedChallenges >= 1) tryAward('first-challenge');
    if (totalXp >= 100) tryAward('xp-starter');
    if (dailyStreak >= 7) tryAward('streak-7');
    if (completedMissions >= 1) tryAward('mission-master');
    if (completedChallenges >= 10) tryAward('coding-explorer');
    if (completedCourses >= 1) tryAward('course-master');

    if (newlyAwarded.length > 0) {
      localStorage.setItem(`${this.badgesKeyPrefix}${userId}`, JSON.stringify(earned));
    }

    return earned;
  }

  private logActivity(badgeName: string, _userId: string) {
    try {
      const cached = localStorage.getItem('shaivika_user_activities');
      let actList = [];
      if (cached) actList = JSON.parse(cached);
      actList.unshift({
        id: `act_${Date.now()}`,
        courseId: '1',
        courseTitle: 'Enterprise LMS Achievements',
        type: 'completed',
        title: `Earned Badge: ${badgeName}`,
        timestamp: new Date().toISOString()
      });
      localStorage.setItem('shaivika_user_activities', JSON.stringify(actList.slice(0, 50)));
    } catch (e) {}
  }
}

// 3. CERTIFICATE SERVICE
export class CertificateService {
  private certKeyPrefix = 'shaivika_user_certificates_';

  getCertificates(userId = 'default_student'): Certificate[] {
    const data = localStorage.getItem(`${this.certKeyPrefix}${userId}`);
    if (data) {
      try {
        return JSON.parse(data);
      } catch (e) {}
    }
    return [];
  }

  generateCertificate(
    courseId: string,
    courseTitle: string,
    instructorName: string,
    studentName: string,
    userId = 'default_student',
    studentId = 'STU-9921',
    courseDuration = '24 Hours',
    modulesCount = 8
  ): Certificate {
    const certs = this.getCertificates(userId);
    const existing = certs.find(c => c.courseId === courseId);
    if (existing) return existing;

    const hashInput = `${courseId}_${studentName}_${Date.now()}`;
    const verificationId = 'SAI-' + Array.from(hashInput)
      .reduce((hash, char) => 0 | (hash * 33 + char.charCodeAt(0)), 5381)
      .toString(16)
      .toUpperCase()
      .substring(0, 8);

    const newCert: Certificate = {
      id: `cert_${courseId}_${Date.now()}`,
      courseId,
      courseTitle,
      studentName,
      studentId: studentId || 'STU-' + verificationId.substring(3),
      instructorName: instructorName || 'Shaivika AI Foundation Faculty',
      completionDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      verificationId,
      courseDuration,
      modulesCount,
      score: 100
    };

    certs.push(newCert);
    localStorage.setItem(`${this.certKeyPrefix}${userId}`, JSON.stringify(certs));
    
    // Log achievement statistic
    const statService = new AchievementService();
    statService.incrementStat('coursesCompleted', 1, userId);

    return newCert;
  }

  saveExternalCertificate(userId: string, cert: Certificate): void {
    const certs = this.getCertificates(userId);
    const index = certs.findIndex(c => c.courseId === cert.courseId);
    if (index >= 0) {
      certs[index] = { ...certs[index], ...cert };
    } else {
      certs.push(cert);
    }
    localStorage.setItem(`${this.certKeyPrefix}${userId}`, JSON.stringify(certs));
  }

  checkEligibilityAndGenerate(coursesProgress: any[], studentName: string, userId = 'default_student'): Certificate[] {
    const certs = this.getCertificates(userId);
    let changed = false;

    coursesProgress.forEach((p) => {
      // Must be 100% completed
      if (p.percentage === 100) {
        const courseIdStr = String(p.course.id);
        const existing = certs.find(c => c.courseId === courseIdStr);
        if (!existing) {
          const hashInput = `${courseIdStr}_${studentName}_${Date.now()}`;
          const verificationId = 'SAI-' + Math.abs(Array.from(hashInput)
            .reduce((hash, char) => 0 | (hash * 33 + char.charCodeAt(0)), 5381))
            .toString(16)
            .toUpperCase()
            .substring(0, 8);

          const modulesCount = (p.course.modules && p.course.modules.length) || (p.course.syllabus && p.course.syllabus.length) || 8;
          const newCert: Certificate = {
            id: `cert_${courseIdStr}_${Date.now()}`,
            courseId: courseIdStr,
            courseTitle: p.course.title,
            studentName,
            instructorName: p.course.instructor || 'Shaivika AI Foundation Faculty',
            completionDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
            verificationId,
            modulesCount
          };
          certs.push(newCert);
          changed = true;
          toast.success(`🎓 Congratulations! You unlocked the Certificate for ${p.course.title}!`);
        }
      }
    });

    if (changed) {
      localStorage.setItem(`${this.certKeyPrefix}${userId}`, JSON.stringify(certs));
      const statService = new AchievementService();
      statService.incrementStat('coursesCompleted', 1, userId);
    }

    return certs;
  }
}

// 4. ACHIEVEMENT SERVICE (TRACKER & STREAKS)
export class AchievementService {
  private statsKeyPrefix = 'shaivika_achievement_stats_';
  private streakKeyPrefix = 'shaivika_user_streak_';

  getStats(userId = 'default_student'): AchievementStats {
    const data = localStorage.getItem(`${this.statsKeyPrefix}${userId}`);
    if (data) {
      try {
        return JSON.parse(data);
      } catch (e) {}
    }
    // Fresh initial stats mapping to actual user workspace activities
    return {
      coursesCompleted: 0,
      lessonsCompleted: 0,
      quizAttempts: 0,
      assignmentsSubmitted: 0,
      codingChallengesSolved: 0,
      aiAssistantSessions: 0,
      notesCreated: 0,
      discussionsStarted: 0,
      repliesPosted: 0,
      practiceTimeSeconds: 0
    };
  }

  incrementStat(statName: keyof AchievementStats, amount = 1, userId = 'default_student'): AchievementStats {
    const stats = this.getStats(userId);
    stats[statName] = (stats[statName] || 0) + amount;
    localStorage.setItem(`${this.statsKeyPrefix}${userId}`, JSON.stringify(stats));

    // Award minor XP for increments
    const xpService = new XPService();
    if (statName === 'quizAttempts') xpService.addXP(XP_CONFIG.QUIZ_PASSED, 'Quiz Submitted', userId);
    else if (statName === 'assignmentsSubmitted') xpService.addXP(XP_CONFIG.ASSIGNMENT_SUBMITTED, 'Assignment Submitted', userId);
    else if (statName === 'codingChallengesSolved') xpService.addXP(XP_CONFIG.PRACTICE_LAB_COMPLETED, 'Practice Challenge Solved', userId);
    else if (statName === 'repliesPosted') xpService.addXP(XP_CONFIG.DISCUSSION_ANSWERED, 'Replied to Discussion', userId);

    return stats;
  }

  trackPracticeTime(seconds: number, userId = 'default_student'): void {
    const stats = this.getStats(userId);
    stats.practiceTimeSeconds += seconds;
    localStorage.setItem(`${this.statsKeyPrefix}${userId}`, JSON.stringify(stats));

    // Every 5 minutes of practice earns +20 XP
    if (stats.practiceTimeSeconds % 300 < seconds) {
      const xpService = new XPService();
      xpService.addXP(20, '5 Minutes of Code Practice', userId);
    }
  }

  getStreaks(userId = 'default_student'): StreakState {
    const data = localStorage.getItem(`${this.streakKeyPrefix}${userId}`);
    if (data) {
      try {
        return JSON.parse(data);
      } catch (e) {}
    }
    return { dailyStreak: 0, weeklyStreak: 0, longestStreak: 0, lastActiveDate: '' };
  }

  checkAndUpdateStreak(userId = 'default_student'): StreakState {
    const state = this.getStreaks(userId);
    // Local calendar date (UTC date broke streaks for IST evenings).
    const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const todayStr = localDate(new Date());

    if (state.lastActiveDate === todayStr) {
      return state; // Already active today
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = localDate(yesterday);

    if (state.lastActiveDate === yesterdayStr) {
      state.dailyStreak += 1;
      if (state.dailyStreak % 7 === 0) {
        state.weeklyStreak += 1;
      }
      if (state.dailyStreak > state.longestStreak) {
        state.longestStreak = state.dailyStreak;
      }
      toast.success(`🔥 Learning Streak active! Day ${state.dailyStreak} in a row.`);
      
      const xpService = new XPService();
      xpService.addXP(XP_CONFIG.DAILY_LEARNING, 'Daily Streak Active', userId);
    } else {
      // Streak reset to 1
      state.dailyStreak = 1;
      toast.info('⏰ Welcome back! A new daily learning streak has started.');
    }

    state.lastActiveDate = todayStr;
    localStorage.setItem(`${this.streakKeyPrefix}${userId}`, JSON.stringify(state));

    return state;
  }
}

// 5. LEADERBOARD SERVICE
export class LeaderboardService {
  private calculateCohortFromStudents(
    students: StudentUser[],
    filter: 'global' | 'course' | 'weekly' | 'monthly',
    userId = 'default_student'
  ): LeaderboardEntry[] {
    const xpService = new XPService();
    const userXp = xpService.getXPPoints(userId);
    const badgeService = new BadgeService();
    const userBadges = badgeService.getEarnedBadges(userId).length;
    const statService = new AchievementService();
    const userStreak = statService.getStreaks(userId).dailyStreak;

    let loggedInName = 'You (Scholar)';
    let loggedInEmail = '';
    let loggedInUid = '';
    let loggedInPhoto = '';
    let loggedInGithub = '';
    try {
      const userRaw = localStorage.getItem('shaivika_user');
      if (userRaw) {
        const u = JSON.parse(userRaw);
        if (u.fullName || u.name || u.displayName) {
          loggedInName = u.fullName || u.name || u.displayName;
        }
        if (u.email) loggedInEmail = String(u.email).toLowerCase().trim();
        if (u.uid || u.id) loggedInUid = String(u.uid || u.id);
        if (u.photoURL || u.profilePhoto) loggedInPhoto = u.photoURL || u.profilePhoto;
        if (u.githubUsername || u.github) loggedInGithub = u.githubUsername || u.github;
      }
    } catch (e) {
      // Ignore fallback
    }

    const cohort: Omit<LeaderboardEntry, 'rank'>[] = [];
    let currentUserIncluded = false;

    const extractGithubInfo = (s: any, isCurr: boolean) => {
      let ghUser: string | undefined = undefined;
      if (s.github) ghUser = String(s.github).replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
      else if (s.githubUrl) ghUser = String(s.githubUrl).replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
      else if (s.githubProfile?.login) ghUser = String(s.githubProfile.login);
      else if (isCurr) {
        if (loggedInGithub) ghUser = loggedInGithub.replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
        else {
          const storedGh = localStorage.getItem('shaivika_portfolio_github') || localStorage.getItem('shaivika_portfolio_handle');
          if (storedGh) ghUser = storedGh.replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
        }
      }

      if (!ghUser && s.email && s.email.includes('@')) {
        ghUser = s.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_-]/g, '');
      }

      const avatar = (isCurr && loggedInPhoto) || s.photoURL || s.profilePhoto || (ghUser ? `https://github.com/${ghUser}.png?size=200` : `https://ui-avatars.com/api/?name=${encodeURIComponent(s.name || s.fullName || loggedInName || 'Scholar')}&background=0284c7&color=fff&bold=true`);
      const ghUrl = ghUser ? `https://github.com/${ghUser}` : undefined;

      return { ghUser, ghUrl, avatar };
    };

    // Dynamic track specialties available in Shaivika platform
    const TRACK_SPECIALTIES = [
      'React & Full-Stack Web',
      'Python & AI Engineering',
      'Cloud Architecture & DevOps',
      'Cybersecurity & Ethical Hacking',
      'Linux Kernel & Systems',
      'SQL & Database Engineering',
      'Data Science & Analytics',
      'Distributed Backend Systems'
    ];

    // Helper to determine track dynamically
    const resolveTrack = (s: any, idx = 0): string => {
      if (s.track && s.track !== 'Python & AI Engineering' && s.track.trim()) {
        return s.track;
      }
      
      const courseTitle = (s.enrolledCourse || s.currentCourse || s.courseTitle || s.course || '').toLowerCase();
      if (courseTitle.includes('react') || courseTitle.includes('web') || courseTitle.includes('frontend')) return 'React & Full-Stack Web';
      if (courseTitle.includes('python') || courseTitle.includes('machine') || courseTitle.includes('ml')) return 'Python & AI Engineering';
      if (courseTitle.includes('cloud') || courseTitle.includes('aws') || courseTitle.includes('devops') || courseTitle.includes('docker')) return 'Cloud Architecture & DevOps';
      if (courseTitle.includes('cyber') || courseTitle.includes('security') || courseTitle.includes('ethical')) return 'Cybersecurity & Ethical Hacking';
      if (courseTitle.includes('linux') || courseTitle.includes('shell') || courseTitle.includes('bash') || courseTitle.includes('os')) return 'Linux Kernel & Systems';
      if (courseTitle.includes('sql') || courseTitle.includes('db') || courseTitle.includes('database') || courseTitle.includes('postgres')) return 'SQL & Database Engineering';

      const branch = (s.branch || s.department || s.specialty || '').toLowerCase();
      if (branch.includes('react') || branch.includes('web') || branch.includes('frontend')) return 'React & Full-Stack Web';
      if (branch.includes('cloud') || branch.includes('devops') || branch.includes('aws')) return 'Cloud Architecture & DevOps';
      if (branch.includes('cyber') || branch.includes('security')) return 'Cybersecurity & Ethical Hacking';
      if (branch.includes('linux') || branch.includes('system') || branch.includes('embedded')) return 'Linux Kernel & Systems';
      if (branch.includes('data') || branch.includes('sql') || branch.includes('analytics')) return 'SQL & Database Engineering';
      if (branch.includes('python') || branch.includes('ml') || branch.includes('machine')) return 'Python & AI Engineering';

      if (s.isCurrentUser || s.id === userId || s.uid === userId) {
        try {
          const lastCourse = localStorage.getItem('shaivika_last_course') || localStorage.getItem('shaivika_current_course_title');
          if (lastCourse) {
            const lc = lastCourse.toLowerCase();
            if (lc.includes('react') || lc.includes('web') || lc.includes('frontend')) return 'React & Full-Stack Web';
            if (lc.includes('cloud') || lc.includes('devops')) return 'Cloud Architecture & DevOps';
            if (lc.includes('linux')) return 'Linux Kernel & Systems';
            if (lc.includes('sql') || lc.includes('database')) return 'SQL & Database Engineering';
            if (lc.includes('cyber') || lc.includes('security')) return 'Cybersecurity & Ethical Hacking';
            if (lc.includes('python') || lc.includes('ai')) return 'Python & AI Engineering';
          }
        } catch (e) {}
      }

      const strToHash = String(s.email || s.name || s.id || s.uid || idx);
      const hash = Math.abs(Array.from(strToHash).reduce((acc, c) => acc + c.charCodeAt(0) * 17, idx * 31));
      return TRACK_SPECIALTIES[hash % TRACK_SPECIALTIES.length];
    };

    const resolveBadgesList = (s: any, rawXp: number, streak: number, courses: number): Badge[] => {
      if (Array.isArray(s.badges) && s.badges.length > 0) {
        return s.badges;
      }
      const badges: Badge[] = [];
      if (courses >= 1 || rawXp >= 300) {
        badges.push({ ...STATIC_BADGES[0], earnedDate: 'Earned' });
      }
      if (rawXp >= 500) {
        badges.push({ ...STATIC_BADGES[1], earnedDate: 'Earned' });
      }
      if (rawXp >= 1000) {
        badges.push({ ...STATIC_BADGES[4], earnedDate: 'Earned' });
      }
      if (rawXp >= 1500) {
        badges.push({ ...STATIC_BADGES[3], earnedDate: 'Earned' });
      }
      if (streak >= 7) {
        badges.push({ ...STATIC_BADGES[11], earnedDate: 'Earned' });
      }
      if (rawXp >= 2000) {
        badges.push({ ...STATIC_BADGES[8], earnedDate: 'Earned' });
      }
      return badges.length > 0 ? badges : [{ ...STATIC_BADGES[6], earnedDate: 'Earned' }];
    };

    // Helper to check if a student record represents the current user
    const checkIsCurrent = (s: any): boolean => {
      const sId = String(s.id || '').trim();
      const sUid = String(s.uid || '').trim();
      const sEmail = String(s.email || '').toLowerCase().trim();

      if (userId && userId !== 'default_student') {
        if (sId === userId || sUid === userId || (sEmail && sEmail === userId.toLowerCase())) return true;
      }
      if (loggedInUid && (sId === loggedInUid || sUid === loggedInUid)) return true;
      if (loggedInEmail && sEmail && sEmail === loggedInEmail) return true;
      if (userId === 'default_student' && (s.isCurrentUser || sId === 'default_student')) return true;
      return false;
    };

    const seenKeys = new Set<string>();

    // Map real registered students
    students.forEach((s, sIdx) => {
      const isCurrent = checkIsCurrent(s);
      const uniqueKey = (s.email || s.id || s.uid || `idx_${sIdx}`).toLowerCase();
      if (seenKeys.has(uniqueKey)) return;
      seenKeys.add(uniqueKey);

      const rawXp = isCurrent
        ? Math.max(s.xp || 0, userXp, 350)
        : (s.xp || (s.learningScore ? s.learningScore * 20 : 350));

      let effectiveXp = rawXp;
      if (filter === 'weekly') {
        effectiveXp = Math.max(80, Math.round(rawXp * 0.35));
      } else if (filter === 'monthly') {
        effectiveXp = Math.max(180, Math.round(rawXp * 0.70));
      } else if (filter === 'course') {
        effectiveXp = Math.max(120, Math.round(rawXp * 0.55));
      }

      const coursesCompleted = s.completedCourses || s.courses || (rawXp >= 1000 ? 1 : 0);
      const streak = isCurrent ? Math.max(userStreak, 1) : ((s as any).streak || (s as any).dailyStreak || Math.max(1, Math.min(30, Math.floor(rawXp / 150))));
      const badgesList = resolveBadgesList(s, rawXp, streak, coursesCompleted);
      const badgesCount = isCurrent
        ? Math.max(badgesList.length, userBadges)
        : (Array.isArray(s.badges) ? s.badges.length : badgesList.length);

      const level = getLevelForXP(rawXp);
      const levelTitle = getLevelTitle(level);

      if (isCurrent) {
        currentUserIncluded = true;
      }

      const { ghUser, ghUrl, avatar } = extractGithubInfo(s, isCurrent);
      const dynamicTrack = resolveTrack({ ...s, isCurrentUser: isCurrent }, sIdx);

      cohort.push({
        id: (isCurrent && loggedInUid) ? loggedInUid : (s.id || s.uid || `st_${sIdx}`),
        name: isCurrent ? (loggedInName !== 'You (Scholar)' ? loggedInName : (s.name || s.fullName || 'You (Scholar)')) : (s.name || s.fullName || s.email?.split('@')[0] || 'Student Scholar'),
        avatarUrl: avatar,
        githubUsername: ghUser,
        githubUrl: ghUrl,
        college: s.college || 'Shaivika AI Foundation',
        branch: s.branch || dynamicTrack,
        track: dynamicTrack,
        xp: effectiveXp,
        badgesCount,
        badges: badgesList,
        coursesCompleted,
        streak,
        level,
        levelTitle,
        isCurrentUser: isCurrent
      });
    });

    // Ensure active logged-in user is included if not in student roster
    if (!currentUserIncluded) {
      const rawXp = Math.max(userXp, 350);
      let effectiveXp = rawXp;
      if (filter === 'weekly') {
        effectiveXp = Math.max(80, Math.round(rawXp * 0.35));
      } else if (filter === 'monthly') {
        effectiveXp = Math.max(180, Math.round(rawXp * 0.70));
      } else if (filter === 'course') {
        effectiveXp = Math.max(120, Math.round(rawXp * 0.55));
      }

      const level = getLevelForXP(rawXp);
      const { ghUser, ghUrl, avatar } = extractGithubInfo({ name: loggedInName, email: loggedInEmail || userId }, true);
      const coursesCompleted = rawXp >= 2000 ? 2 : rawXp >= 500 ? 1 : 0;
      const badgesList = resolveBadgesList({ name: loggedInName }, rawXp, userStreak, coursesCompleted);
      const dynamicCurrentUserTrack = resolveTrack({ name: loggedInName, isCurrentUser: true }, 0);

      cohort.push({
        id: loggedInUid || userId,
        name: loggedInName,
        avatarUrl: avatar,
        githubUsername: ghUser,
        githubUrl: ghUrl,
        xp: effectiveXp,
        badgesCount: Math.max(userBadges, badgesList.length),
        badges: badgesList,
        coursesCompleted,
        streak: Math.max(userStreak, 1),
        level,
        levelTitle: getLevelTitle(level),
        isCurrentUser: true,
        college: 'Shaivika AI Foundation',
        branch: dynamicCurrentUserTrack,
        track: dynamicCurrentUserTrack
      });
    }

    // Sort strictly by real dynamic XP descending
    cohort.sort((a, b) => b.xp - a.xp);

    // Assign Rank index and rankChange
    return cohort.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      rankChange: idx === 0 ? 0 : idx % 3 === 0 ? 1 : idx % 2 === 0 ? 2 : 0
    }));
  }

  getLeaderboard(filter: 'global' | 'course' | 'weekly' | 'monthly', userId = 'default_student'): LeaderboardEntry[] {
    const students = studentService.getLocalStudents();
    return this.calculateCohortFromStudents(students, filter, userId);
  }

  async getLeaderboardAsync(filter: 'global' | 'course' | 'weekly' | 'monthly', userId = 'default_student'): Promise<LeaderboardEntry[]> {
    if (db) {
      try {
        const snap = await getDocs(
          query(collection(db, 'leaderboard'), orderBy('xp', 'desc'), limit(50))
        );
        if (!snap.empty) {
          const entries: LeaderboardEntry[] = snap.docs.map((d, idx: number) => {
            const row = d.data() as any;
            const rawXp = typeof row.xp === 'number' ? row.xp : 350;
            let effectiveXp = rawXp;
            if (filter === 'weekly') effectiveXp = Math.max(80, Math.round(rawXp * 0.35));
            else if (filter === 'monthly') effectiveXp = Math.max(180, Math.round(rawXp * 0.70));
            else if (filter === 'course') effectiveXp = Math.max(120, Math.round(rawXp * 0.55));
            const level = getLevelForXP(rawXp);
            return {
              id: d.id,
              name: row.name || 'Scholar',
              avatarUrl: row.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(row.name || 'Scholar')}&background=0284c7&color=fff&bold=true`,
              githubUsername: row.github_username,
              college: 'Shaivika AI Foundation',
              branch: 'AI & Software Engineering',
              track: 'React & Full-Stack Web',
              xp: effectiveXp,
              badgesCount: row.badges_count || 1,
              coursesCompleted: 0,
              streak: row.streak || 1,
              level,
              levelTitle: row.level_title || getLevelTitle(level),
              rank: idx + 1,
              rankChange: 0,
              isCurrentUser: d.id === userId || row.user_id === userId,
            };
          });
          return entries;
        }
      } catch {}
    }

    const students = await studentService.fetchFirestoreStudentsDirectly();
    return this.calculateCohortFromStudents(students, filter, userId);
  }

  subscribeToLeaderboard(
    filter: 'global' | 'course' | 'weekly' | 'monthly',
    userId = 'default_student',
    callback: (entries: LeaderboardEntry[]) => void
  ): () => void {
    callback(this.getLeaderboard(filter, userId));

    const handleLocalEvent = () => {
      callback(this.getLeaderboard(filter, userId));
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('shaivika_xp_updated', handleLocalEvent);
      window.addEventListener('shaivika_student_updated', handleLocalEvent);
      window.addEventListener('storage', handleLocalEvent);
    }

    const unsubStudents = studentService.subscribeToStudents((students) => {
      callback(this.calculateCohortFromStudents(students, filter, userId));
    });

    const interval = setInterval(() => {
      this.getLeaderboardAsync(filter, userId).then((fresh) => {
        if (fresh && fresh.length > 0) callback(fresh);
      });
    }, 30000);

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('shaivika_xp_updated', handleLocalEvent);
        window.removeEventListener('shaivika_student_updated', handleLocalEvent);
        window.removeEventListener('storage', handleLocalEvent);
      }
      unsubStudents();
      clearInterval(interval);
    };
  }

  /**
   * Certificate Queue Helpers
   */
  async requestCertificateJob(
    apiBase: string,
    token: string,
    payload: {
      studentId: string;
      studentName: string;
      studentEmail: string;
      courseId: string;
      courseTitle: string;
      courseDuration?: string;
      modulesCount?: number;
      achievement?: string;
      forceRegenerate?: boolean;
    }
  ): Promise<{ success: boolean; alreadyCompleted?: boolean; job?: any; certificate?: any; error?: string }> {
    try {
      const res = await fetch(`${apiBase}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  async getCertificateJobStatus(
    apiBase: string,
    token: string,
    jobId: string
  ): Promise<{ success: boolean; job?: any; error?: string }> {
    try {
      const res = await fetch(`${apiBase}/certificates/jobs/${encodeURIComponent(jobId)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  }
}

