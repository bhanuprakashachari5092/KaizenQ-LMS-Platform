import { collection, doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import { adminWriteError, assertFirestoreReady, backupAdminRecord } from './adminDataSync';
import { db } from '@/lib/firebase';
import type { UserProfile, UserRole, UserStatus, UserStatistics } from '@/types/user';

const LOCAL_USERS_KEY = 'shaivika_admin_users_v3';

export class UserService {
  private static instance: UserService;

  private constructor() {}

  public static getInstance(): UserService {
    if (!UserService.instance) {
      UserService.instance = new UserService();
    }
    return UserService.instance;
  }

  /**
   * Calculate UserStatistics metrics from current users list
   */
  public calculateStatistics(users: UserProfile[]): UserStatistics {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;

    let totalStudents = 0;
    let totalInstructors = 0;
    let totalAdmins = 0;
    let activeUsers = 0;
    let verifiedUsers = 0;
    let newToday = 0;
    let newThisWeek = 0;

    users.forEach((u) => {
      const role = (u.role || 'student').toLowerCase();
      if (role === 'admin') totalAdmins++;
      else if (role === 'instructor') totalInstructors++;
      else totalStudents++;

      if (u.status !== 'Blocked') activeUsers++;
      if (u.isVerified) verifiedUsers++;

      const createdMs = u.createdAt ? new Date(u.createdAt).getTime() : 0;
      if (createdMs >= startOfToday) newToday++;
      if (createdMs >= sevenDaysAgo) newThisWeek++;
    });

    return {
      totalUsers: users.length,
      totalStudents,
      totalInstructors,
      totalAdmins,
      activeUsers,
      verifiedUsers,
      newToday,
      newThisWeek,
    };
  }

  /**
   * Read local users cache merged with real-time student registrations
   */
  public getLocalUsers(): UserProfile[] {
    const userMap = new Map<string, UserProfile>();

    // 1. Add stored admin users
    try {
      const raw = localStorage.getItem(LOCAL_USERS_KEY);
      if (raw) {
        const parsed: UserProfile[] = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((u) => {
            if (u.email || u.uid) userMap.set((u.email || u.uid).toLowerCase(), u);
          });
        }
      }
    } catch (e) {
      console.warn('Failed to parse local users:', e);
    }

    // 2. Add real-time student roster
    try {
      const studentRaw = localStorage.getItem('shaivika_realtime_students_v3');
      if (studentRaw) {
        const students = JSON.parse(studentRaw);
        if (Array.isArray(students)) {
          students.forEach((s: any) => {
            if (s.email) {
              const emailLower = s.email.toLowerCase();
              if (!userMap.has(emailLower)) {
                userMap.set(emailLower, {
                  uid: s.id || `st_${Date.now()}`,
                  fullName: s.name || emailLower.split('@')[0],
                  name: s.name || emailLower.split('@')[0],
                  email: s.email,
                  photoURL: s.photoURL || null,
                  role: 'student',
                  status: s.status === 'Suspended' ? 'Blocked' : 'Active',
                  provider: s.provider === 'github.com' ? 'github.com' : 'password',
                  createdAt: s.createdAt || new Date().toISOString(),
                  isVerified: true,
                  enrolledCoursesCount: s.courses || 1,
                } as UserProfile);
              }
            }
          });
        }
      }
    } catch (e) {
      console.warn('Failed to merge student users:', e);
    }

    return Array.from(userMap.values());
  }

  /**
   * Save local users cache
   */
  public saveLocalUsers(users: UserProfile[]): void {
    try {
      localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('shaivika_admin_users_updated'));
      }
    } catch (e) {
      console.warn('Failed to save local users:', e);
    }
  }

  /**
   * Subscribe to Real-Time Firestore Users Collection
   */
  public subscribeToUsers(
    callback: (users: UserProfile[], stats: UserStatistics) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!db) {
      callback([], this.calculateStatistics([]));
      return () => {};
    }
    // Real-time truth: only the live Firestore `profiles` snapshot.
    // Browser cache rows and invented branch/year/skills/verified values
    // are never shown as real users or statistics.
    return onSnapshot(
      collection(db, 'profiles'),
      (snap) => {
        const remoteUsers: UserProfile[] = snap.docs
          .filter((d) => {
            const row: any = d.data();
            return String(row.status || '').toLowerCase() !== 'deleted' && row.is_deleted !== true;
          })
          .map((d) => {
          const row = d.data() as any;
          const email = (row.email || '').toLowerCase();
          const fullName = row.fullName || row.full_name || row.name || email.split('@')[0] || 'Platform User';
          return {
            uid: d.id,
            fullName,
            name: fullName,
            email: row.email || '',
            photoURL: row.photoURL || row.avatar_url || null,
            role: ((row.role || 'student').toLowerCase()) as UserRole,
            provider: row.githubUsername || row.github_username ? 'github.com' : 'password',
            status: (row.status || 'Active') as UserStatus,
            branch: row.branch || '',
            year: row.year || '',
            skills: Array.isArray(row.skills) ? row.skills : [],
            createdAt: row.createdAt || row.created_at || '',
            updatedAt: row.updatedAt || row.updated_at || '',
            isVerified: Boolean(row.isVerified ?? row.emailVerified ?? false),
          };
        });
        callback(remoteUsers, this.calculateStatistics(remoteUsers));
      },
      (err) => onError?.(err instanceof Error ? err : new Error(String(err)))
    );
  }

  public async getUser(uid: string): Promise<UserProfile | null> {
    if (db) {
      try {
        const snap = await getDoc(doc(db, 'profiles', uid));
        if (snap.exists()) {
          const data = snap.data() as any;
          const email = (data.email || '').toLowerCase();
          const fullName = data.fullName || data.full_name || email.split('@')[0] || 'Platform User';
          return {
            uid: snap.id,
            fullName,
            name: fullName,
            email: data.email || '',
            photoURL: data.photoURL || data.avatar_url || null,
            role: ((data.role || 'student').toLowerCase()) as UserRole,
            provider: 'password',
            status: (data.status || 'Active') as UserStatus,
            createdAt: data.createdAt || data.created_at || '',
            updatedAt: data.updatedAt || data.updated_at || '',
            isVerified: Boolean(data.isVerified ?? data.emailVerified ?? false),
          };
        }
      } catch {}
    }

    const localUsers = this.getLocalUsers();
    return localUsers.find((u) => u.uid === uid) || null;
  }

  public async updateUser(uid: string, data: Partial<UserProfile>): Promise<void> {
    assertFirestoreReady(db, 'Saving the user');
    const before = this.getLocalUsers().find((u) => u.uid === uid);
    if (before) backupAdminRecord('user', uid, before);
    const payload: Partial<UserProfile> = { ...data, updatedAt: new Date().toISOString() };
    try {
      await setDoc(
        doc(db!, 'profiles', uid),
        {
          ...(data.fullName ? { fullName: data.fullName, full_name: data.fullName } : {}),
          ...(data.email ? { email: data.email } : {}),
          ...(data.role ? { role: data.role } : {}),
          ...(data.status
            ? { status: data.status, is_deleted: String(data.status).toLowerCase() === 'deleted' }
            : {}),
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
      const saved = await getDoc(doc(db!, 'profiles', uid));
      if (!saved.exists()) throw new Error('Saved user could not be read back from Firebase.');
      const row: any = saved.data();
      if (data.role && String(row.role || '').toLowerCase() !== String(data.role).toLowerCase()) {
        throw new Error('Saved user role does not match Firebase. Please reload and try again.');
      }
      if (data.status && String(row.status || '') !== String(data.status)) {
        throw new Error('Saved user status does not match Firebase. Please reload and try again.');
      }
    } catch (err) {
      throw adminWriteError('Saving the user', err);
    }
    const localUsers = this.getLocalUsers();
    const updated = localUsers.map((u) => (u.uid === uid ? { ...u, ...payload } : u));
    this.saveLocalUsers(updated);
  }

  /** Undo a user delete from its backup record. */
  public async restoreUser(backup: UserProfile): Promise<void> {
    await this.updateUser(backup.uid, {
      ...backup,
      status: String(backup.status || 'Active').toLowerCase() === 'deleted' ? 'Active' : backup.status,
    } as Partial<UserProfile>);
  }

  /**
   * Admin Change User Role
   */
  public async changeRole(uid: string, newRole: UserRole): Promise<void> {
    await this.updateUser(uid, { role: newRole });
  }

  /**
   * Admin Block User
   */
  public async blockUser(uid: string): Promise<void> {
    await this.updateUser(uid, { status: 'Blocked' });
  }

  /**
   * Admin Unblock User
   */
  public async unblockUser(uid: string): Promise<void> {
    await this.updateUser(uid, { status: 'Active' });
  }

  /**
   * Delete User Account
   */
  public async deleteUser(uid: string): Promise<void> {
    assertFirestoreReady(db, 'Deleting the user');
    const before = this.getLocalUsers().find((u) => u.uid === uid);
    if (before) backupAdminRecord('user', uid, before);
    // Soft delete, verified: kept as a Deleted tombstone for Undo and
    // excluded from every user/student count.
    try {
      await setDoc(
        doc(db!, 'profiles', uid),
        {
          status: 'Deleted',
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { merge: true }
      );
      const saved = await getDoc(doc(db!, 'profiles', uid));
      if (!saved.exists() || (saved.data() as any).is_deleted !== true) {
        throw new Error('User delete could not be verified in Firebase.');
      }
    } catch (err) {
      throw adminWriteError('Deleting the user', err);
    }
    this.saveLocalUsers(this.getLocalUsers().filter((u) => u.uid !== uid));
  }
}

export const userService = UserService.getInstance();
