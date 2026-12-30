import { createUserWithEmailAndPassword, signOut, updateProfile } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, onSnapshot, setDoc } from 'firebase/firestore';
import { adminWriteError, assertFirestoreReady, backupAdminRecord } from './adminDataSync';
import { db, firebaseAuth } from '@/lib/firebase';
import { getFriendlyAuthErrorMessage, saveLocalAccount } from './authService';
import type {
  UserProfile,
  UserStatus,
  ExtendedStudentStats
} from '@/types/user';

export interface StudentPerformanceSummary {
  overallScore: number;
  attendance: number;
  quizAverage: number;
  completion: number;
  engagement: number;
  trend: 'improving' | 'stable' | 'declining';
  riskLevel: 'low' | 'medium' | 'high';
  lastCalculatedAt: string;
}

export interface StudentUser extends UserProfile {
  id: string;
  name: string;
  joined: string;
  courses: number;
  /** False when learningScore is only the default, not a real result. */
  hasLearningScore?: boolean;
  studentPerformanceSummary?: StudentPerformanceSummary;
}

const LOCAL_STORAGE_KEY = 'shaivika_realtime_students_v3';
import { API_BASE_URL } from '@/config/api';

class StudentService {
  private isMockUser(st: any): boolean {
    const id = String(st.id || st.uid || '');
    const email = (st.email || '').toLowerCase();
    return (
      id === 'st_101' ||
      id === 'st_102' ||
      id === 'st_103' ||
      // Sample cohort that older versions stored in the browser.
      (/^st_(0[1-9]|10)$/.test(id) && email.endsWith('@shaivika.ai')) ||
      email === 'priya.sharma@shaivika.ai' ||
      email === 'alex.chen@shaivika.ai'
    );
  }

  /**
   * Reads local students map combined from storage & defaults.
   */
  public getLocalStudents(): StudentUser[] {
    const combinedMap = new Map<string, StudentUser>();

    // 1. Realtime Students Cache (shaivika_realtime_students_v3 - Highest Priority)
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed: StudentUser[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          parsed.forEach((st) => {
            if ((st.email || st.id || st.uid) && !this.isMockUser(st)) {
              const key = (st.email || st.id || st.uid).toLowerCase();
              combinedMap.set(key, this.normalizeStudentData(st));
            }
          });
        }
      }
    } catch (e) {
      console.warn('Failed to parse local students cache:', e);
    }

    // 2. Admin Users Store (shaivika_admin_users_v3)
    try {
      const adminUsersRaw = localStorage.getItem('shaivika_admin_users_v3');
      if (adminUsersRaw) {
        const adminUsers = JSON.parse(adminUsersRaw);
        if (Array.isArray(adminUsers)) {
          adminUsers.forEach((u: any) => {
            const role = (u.role || 'student').toLowerCase();
            if (role !== 'admin' && u.email && !this.isMockUser(u)) {
              const emailLower = u.email.toLowerCase();
              if (!combinedMap.has(emailLower)) {
                combinedMap.set(emailLower, this.normalizeStudentData(u));
              }
            }
          });
        }
      }
    } catch (e) {
      console.warn('Failed to parse admin users cache:', e);
    }

    const result = Array.from(combinedMap.values());
    return result.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  }

  private normalizeStudentData(data: any): StudentUser {
    const email = data.email || '';
    const id = data.id || data.uid || `st_${Date.now()}`;
    
    // Extract GitHub user handle from various possible fields
    const rawGithubUser =
      data.githubUsername ||
      data.githubHandle ||
      (data.github ? String(data.github).replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '') : undefined) ||
      (data.githubUrl ? String(data.githubUrl).replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '') : undefined);

    const isGithub =
      data.provider === 'github.com' ||
      data.providerId === 'github.com' ||
      data.authProvider === 'github.com' ||
      Boolean(rawGithubUser) ||
      (typeof data.photoURL === 'string' && data.photoURL.includes('github'));

    // Never guess a GitHub username from the email prefix — it may be a different person.
    const calculatedUsername = rawGithubUser || undefined;

    const name =
      (data.fullName && data.fullName !== 'Student User' ? data.fullName : '') ||
      (data.name && data.name !== 'Student User' ? data.name : '') ||
      (data.displayName && data.displayName !== 'Student User' ? data.displayName : '') ||
      calculatedUsername ||
      (email ? email.split('@')[0] : 'Learner');
    
    const photoURL =
      data.photoURL ||
      data.profilePhoto ||
      data.avatar ||
      (calculatedUsername ? `https://github.com/${calculatedUsername}.png?size=200` : '');

    const statusVal = data.status || (data.isActive === false ? 'Suspended' : 'Active');

    // Cached rows were normalised before, so trust the flag they carry.
    const hasLearningScore: boolean =
      data.hasLearningScore ?? Boolean(data.learningScore || data.learningProgressPercent);

    return {
      id,
      uid: id,
      name,
      fullName: name,
      email,
      photoURL,
      profilePhoto: photoURL,
      role: 'student',
      status: statusVal as UserStatus,
      isActive: statusVal === 'Active',
      joined: data.joined || (data.createdAt
        ? new Date(data.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : 'Recently'),
      joinedAt: data.joinedAt || data.createdAt || data.created_at || '',
      courses: data.courses || data.courseCount || data.enrolledCoursesCount || 0,
      courseCount: data.courseCount || data.courses || 0,
      completedCourses: data.completedCourses || data.completedCoursesCount || 0,
      currentCourse: data.currentCourse || '',
      learningScore: hasLearningScore ? data.learningScore || data.learningProgressPercent : undefined,
      hasLearningScore,
      provider: isGithub ? 'github.com' : (data.provider || 'password'),
      githubUsername: calculatedUsername,
      githubConnected: Boolean(data.githubConnected),
      branch: data.branch || '',
      year: data.year || '',
      college: data.college || '',
      phone: data.phone || '',
      github: data.github || (calculatedUsername ? `https://github.com/${calculatedUsername}` : undefined),
      githubUrl: data.githubUrl || (calculatedUsername ? `https://github.com/${calculatedUsername}` : undefined),
      linkedin: data.linkedin || '',
      portfolio: data.portfolio || '',
      bio: data.bio || '',
      skills: data.skills || [],
      emailVerified: data.emailVerified ?? data.isVerified ?? false,
      isVerified: data.isVerified ?? data.emailVerified ?? false,
      createdAt: data.createdAt || data.created_at || '',
      lastLogin: data.lastLogin || data.last_login || '',
      updatedAt: data.updatedAt || data.updated_at || '',
      certificates: data.certificates || [],
      // Results are only shown when they exist; nothing is filled in here.
      quizScores: data.quizScores,
      assignmentScores: data.assignmentScores,
      recentActivity: data.recentActivity,
    };
  }

  private saveLocalStudents(students: StudentUser[]): void {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(students));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('shaivika_student_updated'));
      }
    } catch (e) {
      console.warn('Failed to save local students cache:', e);
    }
  }

  /**
   * Calculate top statistics for Student Management Dashboard.
   */
  public calculateStudentStats(students: StudentUser[]): ExtendedStudentStats {
    const totalStudents = students.length;
    let activeStudents = 0;
    let verifiedStudents = 0;
    let enrolledStudents = 0;
    let completedCourses = 0;
    let totalProgressSum = 0;
    let scoredStudents = 0;

    students.forEach((st) => {
      if (st.status === 'Active' || st.isActive) activeStudents++;
      if (st.isVerified || st.emailVerified) verifiedStudents++;
      if ((st.courses || st.courseCount || 0) > 0) enrolledStudents++;
      completedCourses += st.completedCourses || 0;
      if (st.hasLearningScore) {
        totalProgressSum += st.learningScore || 0;
        scoredStudents++;
      }
    });

    const avgProgress = scoredStudents > 0 ? Math.round(totalProgressSum / scoredStudents) : 0;

    return {
      totalStudents,
      activeStudents,
      verifiedStudents,
      enrolledStudents,
      completedCourses,
      avgProgress,
    };
  }

  private deduplicateStudents(students: StudentUser[]): StudentUser[] {
    const idMap = new Map<string, StudentUser>();
    const emailMap = new Map<string, StudentUser>();
    const unique: StudentUser[] = [];

    students.forEach((st) => {
      if (!st) return;
      const id = (st.id || st.uid || '').trim();
      const email = (st.email || '').trim().toLowerCase();
      if (!id && !email) return;

      let existing: StudentUser | undefined;
      if (id && idMap.has(id)) {
        existing = idMap.get(id);
      } else if (email && emailMap.has(email)) {
        existing = emailMap.get(email);
      }

      if (existing) {
        Object.assign(existing, st);
        if (id) {
          existing.id = id;
          existing.uid = id;
          idMap.set(id, existing);
        }
        if (email) {
          existing.email = email;
          emailMap.set(email, existing);
        }
      } else {
        const canonicalId = id || st.uid || email;
        const copy = { ...st, id: canonicalId, uid: canonicalId };
        unique.push(copy);
        if (id) idMap.set(id, copy);
        if (email) emailMap.set(email, copy);
      }
    });

    return unique.sort((a, b) => String(b.joinedAt || '').localeCompare(String(a.joinedAt || '')));
  }

  /**
   * Directly fetch all students from Firestore students and users collections.
   */
  async fetchFirestoreStudentsDirectly(): Promise<StudentUser[]> {
    if (!db) return [];
    const snap = await getDocs(collection(db, 'profiles'));
    const remote = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((row: any) =>
        !this.isMockUser(row) &&
        String(row.role || 'student').toLowerCase() !== 'admin' &&
        String(row.status || '').toLowerCase() !== 'deleted' &&
        row.is_deleted !== true
      )
      .map((row: any) =>
        this.normalizeStudentData({
          ...row,
          id: row.id,
          uid: row.id,
          fullName: row.fullName || row.full_name || row.name,
          name: row.fullName || row.full_name || row.name,
          photoURL: row.photoURL || row.avatar_url,
        })
      );
    return this.deduplicateStudents(remote);
  }

  /**
   * Subscribe to real-time student updates from Firestore database and local storage.
   */
  subscribeToStudents(
    callback: (students: StudentUser[]) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!db) {
      callback([]);
      return () => {};
    }
    // Real-time truth: only the live Firestore `profiles` snapshot is shown.
    // Browser localStorage is never merged in, so deleted/stale/sample rows
    // cannot inflate admin counts, and an empty collection shows zero.
    return onSnapshot(
      collection(db, 'profiles'),
      (snap) => {
        const remote = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((row: any) =>
            !this.isMockUser(row) &&
            String(row.role || 'student').toLowerCase() !== 'admin' &&
            String(row.status || '').toLowerCase() !== 'deleted' &&
            row.is_deleted !== true
          )
          .map((row: any) =>
            this.normalizeStudentData({
              ...row,
              id: row.id,
              uid: row.id,
              fullName: row.fullName || row.full_name || row.name,
              name: row.fullName || row.full_name || row.name,
              photoURL: row.photoURL || row.avatar_url,
            })
          );
        callback(this.deduplicateStudents(remote));
      },
      (err) => {
        console.warn('[studentService] profiles subscription error:', err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    );
  }

  registerSignedUpStudent(
    uid: string,
    name: string,
    email: string,
    photoURL?: string,
    provider?: string,
    githubUsername?: string
  ): void {
    if (!email) return;
    
    const isGithub = provider === 'github.com' || (photoURL && photoURL.includes('githubusercontent'));
    const newStudent = this.normalizeStudentData({
      id: uid || `st_${Date.now()}`,
      uid: uid || `st_${Date.now()}`,
      name: name || email.split('@')[0],
      fullName: name || email.split('@')[0],
      email,
      photoURL: photoURL || '',
      provider: isGithub ? 'github.com' : 'password',
      githubUsername: githubUsername || (isGithub ? email.split('@')[0] : undefined),
      status: 'Active',
      role: 'student',
      createdAt: new Date().toISOString(),
    });

    const current = this.getLocalStudents();
    const existingIdx = current.findIndex((s) => s.email.toLowerCase() === email.toLowerCase());
    if (existingIdx !== -1) {
      current[existingIdx] = { ...current[existingIdx], ...newStudent };
      this.saveLocalStudents(current);
    } else {
      const updated = [newStudent, ...current];
      this.saveLocalStudents(updated);
    }

    try {
      const adminUsersRaw = localStorage.getItem('shaivika_admin_users_v3');
      const adminUsers = adminUsersRaw ? JSON.parse(adminUsersRaw) : [];
      const idx = adminUsers.findIndex((u: any) => u.email?.toLowerCase() === email.toLowerCase());
      if (idx !== -1) {
        adminUsers[idx] = { ...adminUsers[idx], ...newStudent };
      } else {
        adminUsers.unshift(newStudent);
      }
      localStorage.setItem('shaivika_admin_users_v3', JSON.stringify(adminUsers));
    } catch (e) {
      console.warn('Failed to sync to admin users store:', e);
    }

    if (db && uid) {
      void setDoc(
        doc(db, 'profiles', uid),
        {
          id: uid,
          email: newStudent.email,
          fullName: newStudent.fullName,
          full_name: newStudent.fullName,
          avatar_url: newStudent.photoURL,
          role: 'student',
          status: newStudent.status || 'Active',
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    }
  }

  async addStudent(name: string, email: string, provider: 'github.com' | 'password' = 'password'): Promise<StudentUser> {
    const isGithub = provider === 'github.com';
    const newStudent = this.normalizeStudentData({
      id: `st_${Date.now()}`,
      uid: `st_${Date.now()}`,
      name,
      fullName: name,
      email,
      provider,
      githubUsername: isGithub ? email.split('@')[0] : undefined,
      status: 'Active',
      role: 'student',
      createdAt: new Date().toISOString(),
    });

    const current = this.getLocalStudents();
    const updated = [newStudent, ...current];
    this.saveLocalStudents(updated);

    if (db) {
      try {
        await setDoc(
          doc(db, 'profiles', newStudent.id),
          {
            id: newStudent.id,
            email: newStudent.email,
            fullName: newStudent.name,
            full_name: newStudent.name,
            role: 'student',
            status: 'Active',
            updatedAt: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch {}
    }

    return newStudent;
  }

  async updateStudent(student: StudentUser): Promise<void> {
    assertFirestoreReady(db, 'Saving the student');
    const uid = student.id || student.uid;
    if (!uid) throw new Error('Student id is missing, so the change cannot be saved.');
    const before = this.getLocalStudents().find((s) => s.id === uid || s.uid === uid);
    if (before) backupAdminRecord('student', uid, before);
    try {
      await setDoc(
        doc(db!, 'profiles', uid),
        {
          fullName: student.name || student.fullName,
          full_name: student.name || student.fullName,
          email: student.email,
          status: student.status,
          is_deleted: String(student.status || '').toLowerCase() === 'deleted',
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
      const saved = await getDoc(doc(db!, 'profiles', uid));
      if (!saved.exists()) throw new Error('Saved student could not be read back from Firebase.');
      if (String((saved.data() as any).status || '') !== String(student.status || '')) {
        throw new Error('Saved student status does not match Firebase. Please reload and try again.');
      }
    } catch (err) {
      throw adminWriteError('Saving the student', err);
    }
    const current = this.getLocalStudents();
    const updated = current.map((s) => (s.id === student.id || s.uid === student.uid ? student : s));
    this.saveLocalStudents(updated);
  }

  /** Undo a student delete from its backup record. */
  async restoreStudent(backup: StudentUser): Promise<void> {
    await this.updateStudent({
      ...backup,
      status: String(backup.status || 'Active').toLowerCase() === 'deleted' ? 'Active' : backup.status,
    } as StudentUser);
  }

  async toggleStudentStatus(id: string): Promise<StudentUser | null> {
    const current = this.getLocalStudents();
    const target = current.find((s) => s.id === id || s.uid === id);
    if (!target) return null;

    const newStatus: UserStatus = target.status === 'Active' || target.status === 'approved' ? 'Suspended' : 'Active';
    const updatedStudent: StudentUser = {
      ...target,
      status: newStatus,
      approved: newStatus === 'Active',
      isActive: newStatus === 'Active',
      updatedAt: new Date().toISOString(),
    };

    await this.updateStudent(updatedStudent);
    return updatedStudent;
  }

  async deleteStudent(id: string): Promise<void> {
    assertFirestoreReady(db, 'Deleting the student');
    const targetStudent = this.getLocalStudents().find((s) => s.id === id || s.uid === id);
    if (targetStudent) backupAdminRecord('student', id, targetStudent);
    // Soft delete first, verified by read-back: the profile is kept with
    // status Deleted so Undo can restore it, counts exclude it everywhere,
    // and a blocked delete stays visible instead of a false success toast.
    try {
      await setDoc(
        doc(db!, 'profiles', id),
        {
          status: 'Deleted',
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
      const saved = await getDoc(doc(db!, 'profiles', id));
      if (!saved.exists() || (saved.data() as any).is_deleted !== true) {
        throw new Error('Student delete could not be verified in Firebase.');
      }
    } catch (err) {
      throw adminWriteError('Deleting the student', err);
    }
    const targetEmail = targetStudent?.email?.toLowerCase();
    this.saveLocalStudents(
      this.getLocalStudents().filter(
        (s) => s.id !== id && s.uid !== id && (targetEmail ? s.email?.toLowerCase() !== targetEmail : true)
      )
    );
    try {
      const raw = localStorage.getItem('shaivika_admin_users_v3');
      if (raw) {
        const users = JSON.parse(raw);
        if (Array.isArray(users)) {
          localStorage.setItem(
            'shaivika_admin_users_v3',
            JSON.stringify(users.filter((u: any) => u.id !== id && u.uid !== id))
          );
        }
      }
    } catch {}
  }

  /**
   * Register Student with GitHub auto-fetch & welcome email via Backend API / Firestore
   */
  async registerStudent(payload: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    githubUrl: string;
    linkedin?: string;
    portfolio?: string;
    phone?: string;
  }) {
    // 1. Try Backend Express API endpoint. Localhost only in local dev;
    // calling it from production causes mixed-content console errors.
    const isLocalDev =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const backendUrls = [
      ...(isLocalDev ? ['http://localhost:5000/api/auth/register-student'] : []),
      ...(API_BASE_URL ? [`${API_BASE_URL}/auth/register-student`] : []),
    ];

    for (const apiUrl of backendUrls) {
      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (response.ok) {
          const data = await response.json();
          return data;
        } else {
          const errData = await response.json().catch(() => ({}));
          if (errData.error) {
            throw new Error(errData.error);
          }
        }
      } catch (err: any) {
        if (err.message && (err.message.includes('Invalid GitHub') || err.message.includes('already exists') || err.message.includes('already registered'))) {
          throw err;
        }
        console.warn(`Backend API registration notice for ${apiUrl}:`, err?.message || err);
      }
    }

    // 2. Direct Client-side fallback if backend API is offline
    const cleanUrl = payload.githubUrl.trim().replace(/\/+$/, '');
    const match = cleanUrl.match(/^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-]+)\/?$/);
    if (!match || !match[1]) {
      throw new Error('Invalid GitHub Profile URL. Must be in format https://github.com/username');
    }

    const username = match[1];
    
    // Verify GitHub profile via public API
    let ghProfile: any = null;
    try {
      const ghRes = await fetch(`https://api.github.com/users/${username}`);
      if (ghRes.status === 404) {
        throw new Error('Invalid GitHub Profile');
      }
      if (ghRes.ok) {
        ghProfile = await ghRes.json();
      }
    } catch (ghErr: any) {
      if (ghErr.message === 'Invalid GitHub Profile') throw ghErr;
      console.warn('GitHub API fetch warning:', ghErr?.message);
    }

    let authUid = 'st_' + Date.now();
    try {
      if (firebaseAuth) {
        const cred = await createUserWithEmailAndPassword(
          firebaseAuth,
          payload.email.toLowerCase().trim(),
          payload.password
        );
        await updateProfile(cred.user, { displayName: payload.fullName }).catch(() => {});
        if (cred.user?.uid) authUid = cred.user.uid;
        await signOut(firebaseAuth).catch(() => null);
      } else {
        const localAcc = saveLocalAccount(payload.email, payload.password, payload.fullName, 'student');
        authUid = localAcc.uid;
      }
    } catch (authErr: any) {
      const msg = getFriendlyAuthErrorMessage(authErr);
      throw new Error(msg);
    }

    const uid = authUid;
    const now = new Date().toISOString();
    const studentData: StudentUser = {
      id: uid,
      uid,
      fullName: payload.fullName,
      name: payload.fullName,
      email: payload.email.toLowerCase().trim(),
      status: 'email_verification_pending',
      role: 'student',
      provider: 'manual',
      githubUsername: username,
      githubUrl: cleanUrl,
      github: {
        username: username,
        profileUrl: cleanUrl,
        avatar: ghProfile?.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        bio: ghProfile?.bio || '',
        company: ghProfile?.company || '',
        location: ghProfile?.location || '',
        website: ghProfile?.blog || payload.portfolio || '',
        followers: ghProfile?.followers || 0,
        following: ghProfile?.following || 0,
        repositories: ghProfile?.public_repos || 0,
        joinedDate: ghProfile?.created_at || now,
        lastUpdated: now,
      },
      linkedin: payload.linkedin || '',
      portfolio: payload.portfolio || '',
      phone: payload.phone || '',
      createdAt: now,
      joined: now,
      courses: 1,
      skills: ['Linux CLI', 'Git & GitHub'],
      languages: ['TypeScript', 'Python'],
      frameworks: [],
      repoScore: Math.min(100, ((ghProfile?.public_repos || 0) * 5) + ((ghProfile?.followers || 0) * 2)),
      activityScore: 85,
      overallAIScore: Math.min(100, 50 + ((ghProfile?.public_repos || 0) * 2)),
    };

    if (db) {
      try {
        await setDoc(
          doc(db, 'profiles', uid),
          {
            id: uid,
            email: studentData.email,
            fullName: studentData.fullName,
            full_name: studentData.fullName,
            role: 'student',
            status: 'Active',
            githubUsername: username,
            github_username: username,
            updatedAt: now,
            updated_at: now,
          },
          { merge: true }
        );
      } catch {}
    }

    const current = this.getLocalStudents();
    current.unshift(studentData);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(current));

    return {
      success: true,
      message: 'Account created successfully!',
      student: studentData,
    };
  }

  // Caching & In-Flight Request Deduplication
  private inFlightApprovals = new Map<string, Promise<{ success: boolean; studentId: string; status: string; updatedAt?: string }>>();
  private inFlightRejections = new Map<string, Promise<{ success: boolean; studentId: string; status: string; reason?: string; updatedAt?: string }>>();
  private rosterCache = new Map<string, { data: any; timestamp: number }>();
  private readonly CACHE_TTL_MS = 20000; // 20s cache for fast tab navigation

  private async getAuthToken(): Promise<string | null> {
    try {
      if (firebaseAuth?.currentUser) {
        return await firebaseAuth.currentUser.getIdToken();
      }
    } catch {}
    return localStorage.getItem('shaivika_auth_token') || localStorage.getItem('token') || null;
  }

  /**
   * Targeted cache update: updates a student record in local cache without refetching the entire roster
   */
  public updateStudentInCache(studentId: string, partial: Partial<StudentUser>): void {
    // 1. Update in local storage
    const current = this.getLocalStudents();
    const idx = current.findIndex((s) => s.id === studentId || s.uid === studentId);
    if (idx !== -1) {
      current[idx] = { ...current[idx], ...partial };
      this.saveLocalStudents(current);
    }
    // 2. Update within any cached roster pages in memory
    this.rosterCache.forEach((cacheEntry) => {
      if (cacheEntry?.data?.students && Array.isArray(cacheEntry.data.students)) {
        cacheEntry.data.students = cacheEntry.data.students.map((st: StudentUser) =>
          (st.id === studentId || st.uid === studentId) ? { ...st, ...partial } : st
        );
      }
    });
  }

  /**
   * High-performance paginated student fetch with search, filter, and sorting
   */
  async fetchStudentsPaginated(params: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
    sort?: string;
    order?: string;
    signal?: AbortSignal;
    skipCache?: boolean;
  }): Promise<{
    success: boolean;
    students: StudentUser[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
    };
    timing?: { queryMs: number; transformMs: number; totalMs: number };
  }> {
    const page = params.page || 1;
    const limit = params.limit || 25;
    const status = params.status || 'all';
    const search = params.search || '';
    const sort = params.sort || 'newest';
    const order = params.order || 'desc';

    const cacheKey = `${page}_${limit}_${status}_${search}_${sort}_${order}`;
    if (!params.skipCache) {
      const cached = this.rosterCache.get(cacheKey);
      if (cached && (Date.now() - cached.timestamp < this.CACHE_TTL_MS)) {
        return cached.data;
      }
    }

    try {
      const token = await this.getAuthToken();
      const queryParams = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        status,
        search,
        sort,
        order,
      });

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/admin/students?${queryParams.toString()}`, {
        method: 'GET',
        headers,
        signal: params.signal,
      });

      if (response.ok) {
        const json = await response.json();
        const rawList = json.students || json.data || [];
        const normalizedStudents = rawList.map((st: any) => this.normalizeStudentData(st));
        const total = json.pagination?.total ?? normalizedStudents.length;
        const totalPages = json.pagination?.totalPages ?? (Math.ceil(total / limit) || 1);

        const result = {
          success: true,
          students: normalizedStudents,
          pagination: {
            page,
            limit,
            total,
            totalPages,
            hasNextPage: json.pagination?.hasNextPage ?? (page < totalPages),
            hasPrevPage: json.pagination?.hasPrevPage ?? (page > 1),
          },
          timing: json.timing,
        };

        this.rosterCache.set(cacheKey, { data: result, timestamp: Date.now() });
        return result;
      }
    } catch (e: any) {
      if (e.name === 'AbortError') {
        throw e;
      }
      console.warn('API fetchStudentsPaginated notice (falling back):', e?.message || e);
    }

    // Firestore fallback if backend API is unreachable (never browser cache)
    const all = await this.fetchFirestoreStudentsDirectly();
    let filtered = [...all];

    if (status && status !== 'all' && status !== 'ALL') {
      if (status === 'pending') filtered = filtered.filter((s) => !s.approved && s.status !== 'rejected');
      else if (status === 'approved') filtered = filtered.filter((s) => s.approved || s.status === 'approved' || s.status === 'Active');
      else if (status === 'rejected') filtered = filtered.filter((s) => s.status === 'rejected');
      else if (status === 'suspended') filtered = filtered.filter((s) => s.status === 'Suspended');
      else if (status === 'at_risk') filtered = filtered.filter((s) => s.hasLearningScore && (s.learningScore || 0) < 65);
      else if (status === 'high_performers') filtered = filtered.filter((s) => s.hasLearningScore && (s.learningScore || 0) >= 90);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      filtered = filtered.filter((s) =>
        (s.name || s.fullName || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.college || '').toLowerCase().includes(q) ||
        (s.branch || '').toLowerCase().includes(q) ||
        (s.githubUsername || '').toLowerCase().includes(q)
      );
    }

    filtered.sort((a, b) => {
      let comparison = 0;
      if (sort === 'newest') comparison = new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      else if (sort === 'oldest') comparison = new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      else if (sort === 'name') comparison = (a.name || '').localeCompare(b.name || '');
      else if (sort === 'highest_progress') comparison = (b.learningScore || 0) - (a.learningScore || 0);
      return order === 'asc' ? -comparison : comparison;
    });

    const total = filtered.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paged = filtered.slice(startIndex, startIndex + limit);

    return {
      success: true,
      students: paged,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Approve Student Registration with instant deduplication and targeted cache update
   */
  async approveStudent(studentId: string): Promise<{ success: boolean; studentId: string; status: string; updatedAt?: string }> {
    if (this.inFlightApprovals.has(studentId)) {
      return this.inFlightApprovals.get(studentId)!;
    }

    const promise = (async () => {
      // 1. Optimistic targeted cache update
      this.updateStudentInCache(studentId, { status: 'approved' as UserStatus, approved: true, isActive: true });

      try {
        const token = await this.getAuthToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(`${API_BASE_URL}/admin/user/${studentId}/approve`, {
          method: 'POST',
          headers,
        });

        if (response.ok) {
          const resData = await response.json();
          return {
            success: true,
            studentId,
            status: 'approved',
            updatedAt: resData.updatedAt || new Date().toISOString(),
          };
        }
      } catch (e) {
        console.warn('API approve notice:', e);
      }

      // Verified Firestore write: approve/reject must survive reload.
      assertFirestoreReady(db, 'Approved the student');
      try {
        await setDoc(doc(db!, 'profiles', studentId), { status: 'approved', is_deleted: false, updatedAt: new Date().toISOString(), updated_at: new Date().toISOString() }, { merge: true });
        const saved = await getDoc(doc(db!, 'profiles', studentId));
        if (!saved.exists() || (saved.data() as any).status !== 'approved') {
          throw new Error('Student status could not be verified in Firebase.');
        }
      } catch (err) {
        throw adminWriteError('Approved the student', err);
      }

      return {
        success: true,
        studentId,
        status: 'approved',
        updatedAt: new Date().toISOString(),
      };
    })().finally(() => {
      this.inFlightApprovals.delete(studentId);
    });

    this.inFlightApprovals.set(studentId, promise);
    return promise;
  }

  /**
   * Reject Student Registration with reason, deduplication, and targeted cache update
   */
  async rejectStudent(studentId: string, reason: string): Promise<{ success: boolean; studentId: string; status: string; reason?: string; updatedAt?: string }> {
    if (this.inFlightRejections.has(studentId)) {
      return this.inFlightRejections.get(studentId)!;
    }

    const promise = (async () => {
      // 1. Optimistic targeted cache update
      this.updateStudentInCache(studentId, { status: 'rejected' as UserStatus, approved: false, isActive: false });

      try {
        const token = await this.getAuthToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(`${API_BASE_URL}/admin/user/${studentId}/reject`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ reason }),
        });

        if (response.ok) {
          const resData = await response.json();
          return {
            success: true,
            studentId,
            status: 'rejected',
            reason,
            updatedAt: resData.updatedAt || new Date().toISOString(),
          };
        }
      } catch (e) {
        console.warn('API reject notice:', e);
      }

      // Verified Firestore write: approve/reject must survive reload.
      assertFirestoreReady(db, 'Rejected the student');
      try {
        await setDoc(doc(db!, 'profiles', studentId), { status: 'rejected', is_deleted: false, updatedAt: new Date().toISOString(), updated_at: new Date().toISOString() }, { merge: true });
        const saved = await getDoc(doc(db!, 'profiles', studentId));
        if (!saved.exists() || (saved.data() as any).status !== 'rejected') {
          throw new Error('Student status could not be verified in Firebase.');
        }
      } catch (err) {
        throw adminWriteError('Rejected the student', err);
      }

      return {
        success: true,
        studentId,
        status: 'rejected',
        reason,
        updatedAt: new Date().toISOString(),
      };
    })().finally(() => {
      this.inFlightRejections.delete(studentId);
    });

    this.inFlightRejections.set(studentId, promise);
    return promise;
  }

  exportStudentsToCSV(students: StudentUser[]): void {
    const headers = [
      'UID',
      'Full Name',
      'Email',
      'Branch',
      'Year',
      'College',
      'Phone',
      'Provider',
      'Current Course',
      'Learning Score',
      'Enrolled Courses',
      'Completed Courses',
      'Status',
      'Joined Date',
    ];

    const rows = students.map((s) => [
      `"${s.uid || s.id}"`,
      `"${s.fullName || s.name}"`,
      `"${s.email}"`,
      `"${s.branch || 'N/A'}"`,
      `"${s.year || 'N/A'}"`,
      `"${s.college || 'N/A'}"`,
      `"${s.phone || 'N/A'}"`,
      `"${s.provider || 'password'}"`,
      `"${s.currentCourse || 'N/A'}"`,
      s.hasLearningScore ? `"${s.learningScore || 0}%"` : '""',
      `"${s.courses || s.courseCount || 0}"`,
      `"${s.completedCourses || 0}"`,
      `"${s.status}"`,
      `"${s.joined || s.joinedAt || 'N/A'}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `KaizenQ_Students_Export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export const studentService = new StudentService();
