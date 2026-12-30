import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface AdminNotification {
  id: string;
  type: 'NEW_STUDENT' | 'APPROVAL' | 'REJECTION' | 'COURSE_CREATED' | 'ASSIGNMENT_SUBMITTED' | 'QUIZ_COMPLETED' | 'INSTRUCTOR_REGISTERED';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  avatar?: string;
  link?: string;
}

const STORAGE_KEY = 'shaivika_admin_notifications_v2';

class AdminNotificationService {
  private listeners: Array<(notifs: AdminNotification[]) => void> = [];
  private unsubscribeListener: (() => void) | null = null;
  private listenerCleanup: (() => void) | null = null;

  constructor() {
    // Lazily initialized when someone subscribes
  }

  private initFirestoreListener() {
    if (!db) return null;

    try {
      const q = query(
        collection(db, 'notifications'),
        where('recipientRole', '==', 'admin'),
        limit(200)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          if (snapshot.empty) { this.saveNotifications([]); return; }
          const remote: AdminNotification[] = snapshot.docs.map((d) => {
            const row = d.data() as any;
            const createdAt = row.createdAt || row.created_at;
            return {
              id: d.id,
              type: row.type || 'NEW_STUDENT',
              title: row.title || 'Notification',
              message: row.message || row.desc || row.description || '',
              timestamp: createdAt ? this.formatTimeAgo(createdAt) : 'Recently',
              read: Boolean(row.read || row.is_read),
              link: row.link || '/admin/students?status=pending',
            };
          });
          const local = this.getLocalNotifications();
          const merged = new Map<string, AdminNotification>();
          local.forEach((n) => merged.set(n.id, n));
          remote.forEach((n) => merged.set(n.id, n));
          this.saveNotifications(Array.from(merged.values()));
        },
        () => {}
      );
    } catch {
      return null;
    }
  }

  private formatTimeAgo(dateStr: string): string {
    try {
      const seconds = Math.floor((new Date().getTime() - new Date(dateStr).getTime()) / 1000);
      if (seconds < 60) return 'Just now';
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return `${minutes}m ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h ago`;
      return new Date(dateStr).toLocaleDateString();
    } catch {
      return 'Recently';
    }
  }

  private getLocalNotifications(): AdminNotification[] {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('Failed to parse notifications from localStorage:', e);
    }
    return [];
  }

  getNotifications(): AdminNotification[] {
    return this.getLocalNotifications();
  }

  saveNotifications(notifs: AdminNotification[]) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notifs));
    } catch (e) {
      console.warn('Failed to save notifications to localStorage:', e);
    }
    this.notifyListeners(notifs);
  }

  addNotification(notif: Omit<AdminNotification, 'id' | 'timestamp' | 'read'>) {
    const current = this.getNotifications();
    const newEntry: AdminNotification = {
      ...notif,
      id: `notif_${Date.now()}`,
      timestamp: 'Just now',
      read: false
    };
    const updated = [newEntry, ...current];
    this.saveNotifications(updated);
  }

  markAllAsRead() {
    const current = this.getNotifications().map(n => ({ ...n, read: true }));
    this.saveNotifications(current);
  }

  markAsRead(id: string) {
    const current = this.getNotifications().map(n => n.id === id ? { ...n, read: true } : n);
    this.saveNotifications(current);
  }

  toggleRead(id: string) {
    const current = this.getNotifications().map(n => n.id === id ? { ...n, read: !n.read } : n);
    this.saveNotifications(current);
  }

  deleteNotification(id: string) {
    const current = this.getNotifications().filter(n => n.id !== id);
    this.saveNotifications(current);
  }

  clearAll() {
    this.saveNotifications([]);
  }

  subscribe(callback: (notifs: AdminNotification[]) => void): () => void {
    this.listeners.push(callback);
    callback(this.getNotifications());

    if (this.listeners.length === 1) {
      this.listenerCleanup = this.initFirestoreListener() || null;
    }

    return () => {
      this.listeners = this.listeners.filter(l => l !== callback);
      if (this.listeners.length === 0 && this.listenerCleanup) {
        this.listenerCleanup();
        this.listenerCleanup = null;
      }
    };
  }

  private notifyListeners(notifs: AdminNotification[]) {
    this.listeners.forEach(l => l(notifs));
  }
}

export const adminNotificationService = new AdminNotificationService();
