import { collection, deleteDoc, doc, limit, onSnapshot, query, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { webNotificationService } from './webNotificationService';
import { toast } from 'sonner';

export interface NotificationItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  read: boolean;
  type?: 'course' | 'assignment' | 'live_class' | 'achievement' | 'system' | 'info' | 'success' | 'warning' | 'certificate';
  createdAt: string;
  link?: string;
  recipientId?: string;
  recipientRole?: 'student' | 'admin' | 'all';
}

const LOCAL_STORAGE_KEY = 'shaivika_realtime_notifications_v2';
const DELETED_NOTIFS_KEY = 'shaivika_deleted_notifications_v1';

const DEFAULT_ENTERPRISE_NOTIFICATIONS: NotificationItem[] = []; // real notifications only, no seeded/demo rows

class NotificationService {
  private listeners: Set<(items: NotificationItem[]) => void> = new Set();

  private getDeletedIds(): Set<string> {
    try {
      const saved = localStorage.getItem(DELETED_NOTIFS_KEY);
      if (saved) return new Set(JSON.parse(saved));
    } catch {}
    return new Set();
  }

  private addDeletedId(id: string): void {
    const set = this.getDeletedIds();
    set.add(id);
    try {
      localStorage.setItem(DELETED_NOTIFS_KEY, JSON.stringify(Array.from(set)));
    } catch {}
  }

  private getLocalNotifications(): NotificationItem[] {
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      const deletedIds = this.getDeletedIds();
      if (saved !== null) {
        const parsed: NotificationItem[] = JSON.parse(saved);
        if (parsed.length > 0) {
          return parsed.filter((item) => !deletedIds.has(item.id));
        }
      }
      // If empty or never saved, seed with default enterprise notifications
      return DEFAULT_ENTERPRISE_NOTIFICATIONS.filter((item) => !deletedIds.has(item.id));
    } catch (e) {
      console.warn('Failed to parse local notifications cache:', e);
    }
    return DEFAULT_ENTERPRISE_NOTIFICATIONS;
  }

  private saveLocalNotifications(items: NotificationItem[]): void {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
      this.notifyListeners(items);
    } catch (e) {
      console.warn('Failed to save local notifications cache:', e);
    }
  }

  private notifyListeners(items: NotificationItem[]): void {
    this.listeners.forEach((cb) => cb(items));
  }

  /**
   * Subscribe to real-time notification updates from Cloud Firestore & local store.
   */
  subscribeToNotifications(
    userId: string | undefined,
    callback: (notifications: NotificationItem[]) => void
  ): () => void {
    this.listeners.add(callback);
    callback(this.getLocalNotifications());

    if (!userId || !db) {
      return () => {
        this.listeners.delete(callback);
      };
    }

    const deletedIds = this.getDeletedIds();
    let unsubscribeSnapshot: (() => void) | null = null;
    try {
      const q = query(collection(db, 'notifications'), limit(200)); // no orderBy: docs missing createdAt must not disappear; sorted below
      unsubscribeSnapshot = onSnapshot(
        q,
        (snapshot) => {
          const items: NotificationItem[] = snapshot.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }))
            .filter(
              (row: any) =>
                !deletedIds.has(row.id) &&
                ((row.recipientId || row.recipient_id) === userId ||
                  (!row.recipientId && !row.recipient_id &&
                    ((row.recipientRole || row.recipient_role || 'all') === 'all')))
            )
            .map((row: any) => {
              const createdAt = row.createdAt || row.created_at || new Date().toISOString();
              return {
                id: row.id,
                title: row.title || 'Platform Alert',
                desc: row.description || row.desc || '',
                time: this.formatTimeAgo(createdAt),
                read: Boolean(row.read),
                type: row.type || 'info',
                createdAt,
                link: row.link,
                recipientId: row.recipientId || row.recipient_id,
                recipientRole: row.recipientRole || row.recipient_role,
              };
            });
          items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
          this.saveLocalNotifications(items.slice(0, 50)); // empty snapshot = truly empty, clear stale/fake cache
        },
        () => {}
      );
    } catch {}

    return () => {
      this.listeners.delete(callback);
      unsubscribeSnapshot?.();
    };
  }

  async toggleRead(notificationId: string): Promise<void> {
    const current = this.getLocalNotifications();
    let nextReadState = true;
    const updated = current.map((item) => {
      if (item.id === notificationId) {
        nextReadState = !item.read;
        return { ...item, read: nextReadState };
      }
      return item;
    });
    this.saveLocalNotifications(updated);

    if (db) {
      try { await updateDoc(doc(db, 'notifications', notificationId), { read: nextReadState }); } catch {}
    }
  }

  async markAsRead(notificationId: string): Promise<void> {
    const current = this.getLocalNotifications();
    const updated = current.map((item) =>
      item.id === notificationId ? { ...item, read: true } : item
    );
    this.saveLocalNotifications(updated);

    if (db) {
      try { await updateDoc(doc(db, 'notifications', notificationId), { read: true }); } catch {}
    }
  }

  async deleteNotification(notificationId: string): Promise<void> {
    this.addDeletedId(notificationId);
    const current = this.getLocalNotifications();
    this.saveLocalNotifications(current.filter((item) => item.id !== notificationId));

    if (db) {
      try { await deleteDoc(doc(db, 'notifications', notificationId)); } catch {}
    }
  }

  async markAllAsRead(): Promise<void> {
    const current = this.getLocalNotifications();
    this.saveLocalNotifications(current.map((item) => ({ ...item, read: true })));
    if (db) {
      await Promise.allSettled(
        current.filter((i) => !i.read).map((i) => updateDoc(doc(db!, 'notifications', i.id), { read: true }))
      );
    }
  }

  async clearAll(): Promise<void> {
    const current = this.getLocalNotifications();
    current.forEach((item) => this.addDeletedId(item.id));
    this.saveLocalNotifications([]);
  }

  async sendNotification(payload: {
    title: string;
    desc: string;
    type?: 'info' | 'success' | 'warning' | 'certificate' | 'assignment';
    recipientId?: string;
    recipientRole?: 'student' | 'admin' | 'all';
    link?: string;
  }): Promise<void> {
    const newId = `notif_${Date.now()}`;
    const newItem: NotificationItem = {
      id: newId,
      title: payload.title,
      desc: payload.desc,
      time: 'Just now',
      read: false,
      type: payload.type || 'info',
      createdAt: new Date().toISOString(),
      link: payload.link,
      recipientId: payload.recipientId,
      recipientRole: payload.recipientRole || 'all',
    };

    const current = this.getLocalNotifications();
    this.saveLocalNotifications([newItem, ...current]);

    if (db) {
      try {
        await setDoc(doc(db, 'notifications', newId), {
          id: newId,
          title: newItem.title,
          description: newItem.desc,
          type: newItem.type,
          recipientId: newItem.recipientId || null,
          recipient_id: newItem.recipientId || null,
          recipientRole: newItem.recipientRole || 'all',
          recipient_role: newItem.recipientRole || 'all',
          link: newItem.link || null,
          read: false,
          createdAt: newItem.createdAt,
          created_at: newItem.createdAt,
        });
      } catch {}
    }

    try {
      webNotificationService.sendNotification(newItem.title, {
        body: newItem.desc,
        tag: newId,
        url: newItem.link || '/dashboard/courses',
      });
    } catch {}
  }

  /**
   * Alias / compatibility method for sendNotification to support addNotification callers
   */
  async addNotification(payload: {
    title: string;
    desc: string;
    type?: 'info' | 'success' | 'warning' | 'certificate' | 'assignment' | 'live_class' | string;
    recipientId?: string;
    recipientRole?: 'student' | 'admin' | 'all';
    link?: string;
  }): Promise<void> {
    return this.sendNotification(payload as any);
  }

  private formatTimeAgo(isoString: string): string {
    const sec = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
    if (sec < 60) return 'Just now';
    if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
    return `${Math.floor(sec / 86400)}d ago`;
  }
}

export const notificationService = new NotificationService();
