import { toast } from 'sonner';
import { isOfficialCertificateId } from '../utils/certificates';
import { effectiveStreak, kolkataDateKey, recordStreakActivity, type StreakState } from './streak';

export type { StreakState };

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

// ================= SERVICE PROVIDERS =================

// 1. CERTIFICATE SERVICE
// Browser copy of certificates the server issued. The browser never makes one
// up; ids saved by older versions (SAI-..., MOCK) are ignored.
export class CertificateService {
  private certKeyPrefix = 'shaivika_user_certificates_';

  getCertificates(userId = 'default_student'): Certificate[] {
    const data = localStorage.getItem(`${this.certKeyPrefix}${userId}`);
    if (data) {
      try {
        const saved = JSON.parse(data);
        if (Array.isArray(saved)) return saved.filter((c) => isOfficialCertificateId(c?.verificationId));
      } catch (e) {}
    }
    return [];
  }

  saveExternalCertificate(userId: string, cert: Certificate): void {
    const certs = this.getCertificates(userId);
    const index = certs.findIndex(c => c.verificationId === cert.verificationId || c.courseId === cert.courseId);
    if (index >= 0) {
      certs[index] = { ...certs[index], ...cert };
    } else {
      certs.push(cert);
      new AchievementService().incrementStat('coursesCompleted', 1, userId);
    }
    localStorage.setItem(`${this.certKeyPrefix}${userId}`, JSON.stringify(certs));
  }
}

// 2. ACHIEVEMENT SERVICE (TRACKER & STREAKS)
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
    // Quiz/assignment/practice activity also counts toward the daily streak.
    try { this.checkAndUpdateStreak(userId); } catch {}
    const stats = this.getStats(userId);
    stats[statName] = (stats[statName] || 0) + amount;
    localStorage.setItem(`${this.statsKeyPrefix}${userId}`, JSON.stringify(stats));

    return stats;
  }

  trackPracticeTime(seconds: number, userId = 'default_student'): void {
    const stats = this.getStats(userId);
    stats.practiceTimeSeconds += seconds;
    localStorage.setItem(`${this.statsKeyPrefix}${userId}`, JSON.stringify(stats));
  }

  private getStoredStreaks(userId = 'default_student'): Partial<StreakState> {
    const data = localStorage.getItem(`${this.streakKeyPrefix}${userId}`);
    if (data) {
      try {
        return JSON.parse(data);
      } catch (e) {}
    }
    return {};
  }

  /** Displayed streak: 0 after a missed day, even before next activity. */
  getStreaks(userId = 'default_student'): StreakState {
    return effectiveStreak(this.getStoredStreaks(userId), kolkataDateKey());
  }

  checkAndUpdateStreak(userId = 'default_student'): StreakState {
    const { state, firstToday, continued } = recordStreakActivity(
      this.getStoredStreaks(userId),
      kolkataDateKey(),
    );
    if (!firstToday) return state; // Already active today (IST).

    localStorage.setItem(`${this.streakKeyPrefix}${userId}`, JSON.stringify(state));
    if (continued) {
      toast.success(`🔥 Learning Streak active! Day ${state.dailyStreak} in a row.`);
    } else {
      toast.info('⏰ Welcome back! A new daily learning streak has started.');
    }
    return state;
  }
}
