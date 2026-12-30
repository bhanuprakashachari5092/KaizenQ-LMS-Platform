import { doc, getDoc, increment, onSnapshot, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '@/lib/firebase';

export interface DailyVisitorPoint {
  day: string;
  date: string;
  visitors: number;
  pageViews: number;
}

export interface TopVisitedPage {
  key: string;
  path: string;
  label: string;
  views: number;
  share: number;
}

export interface SiteVisitorStats {
  dailyTrend: DailyVisitorPoint[];
  topPages: TopVisitedPage[];
  total7dVisitors: number;
  total7dViews: number;
  todayVisitors: number;
  todayViews: number;
}

const COLLECTION_NAME = 'site_analytics_daily';
const LOCAL_CACHE_KEY = 'kaizenq_site_analytics_v1';

const ROUTE_META: Record<string, { path: string; label: string }> = {
  home: { path: '/', label: 'Landing Portal' },
  courses: { path: '/courses', label: 'Courses Catalog' },
  practice_lab: { path: '/dashboard/practice-lab', label: 'Practice IDE' },
  careers: { path: '/careers', label: 'Internships & Careers' },
  dashboard: { path: '/dashboard', label: 'Student Dashboard' },
  text_courses: { path: '/dashboard/text-courses', label: 'Text Courses' },
  other: { path: '/other', label: 'Other Pages' },
};

function toDateKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toDayLabel(d: Date): string {
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

function classifyRoute(pathname: string): string {
  const p = (pathname || '/').toLowerCase();
  if (p === '/' || p === '') return 'home';
  if (p.startsWith('/dashboard/practice-lab')) return 'practice_lab';
  if (p.startsWith('/dashboard/text-courses') || p.startsWith('/text-courses')) return 'text_courses';
  if (p.startsWith('/dashboard')) return 'dashboard';
  if (p.startsWith('/courses')) return 'courses';
  if (p.startsWith('/careers')) return 'careers';
  return 'other';
}

function readLocalStats(): Record<string, { visitors: number; pageViews: number; pages: Record<string, number> }> {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalStats(data: Record<string, { visitors: number; pageViews: number; pages: Record<string, number> }>): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

let lastTrackedPath = '';
let lastTrackedAt = 0;

export const analyticsService = {
  async trackPageView(pathname: string): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!pathname || pathname.startsWith('/admin') || pathname.startsWith('/auth')) return;

    // Prevent duplicate rapid fires for the exact same route within 2 seconds
    const now = Date.now();
    if (pathname === lastTrackedPath && now - lastTrackedAt < 2000) return;
    lastTrackedPath = pathname;
    lastTrackedAt = now;

    const today = new Date();
    const dateKey = toDateKey(today);
    const dayLabel = toDayLabel(today);
    const routeKey = classifyRoute(pathname);

    const sessionKey = `kaizenq_visited_${dateKey}`;
    let isNewVisitorToday = false;
    try {
      if (!sessionStorage.getItem(sessionKey)) {
        sessionStorage.setItem(sessionKey, '1');
        isNewVisitorToday = true;
      }
    } catch {
      isNewVisitorToday = false;
    }

    // Update local fallback mirror
    const local = readLocalStats();
    const prevDay = local[dateKey] || { visitors: 0, pageViews: 0, pages: {} };
    local[dateKey] = {
      visitors: prevDay.visitors + (isNewVisitorToday ? 1 : 0),
      pageViews: prevDay.pageViews + 1,
      pages: {
        ...prevDay.pages,
        [routeKey]: (prevDay.pages?.[routeKey] || 0) + 1,
      },
    };
    writeLocalStats(local);

    if (!isFirebaseConfigured || !db) return;

    try {
      await setDoc(
        doc(db, COLLECTION_NAME, dateKey),
        {
          date: dateKey,
          day: dayLabel,
          visitors: increment(isNewVisitorToday ? 1 : 0),
          pageViews: increment(1),
          pages: {
            [routeKey]: increment(1),
          },
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {
      // Fail silently so analytics never blocks navigation
    }
  },

  async getLast7DaysStats(): Promise<SiteVisitorStats> {
    const days: { dateKey: string; day: string }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      days.push({ dateKey: toDateKey(d), day: toDayLabel(d) });
    }

    const pageTotals: Record<string, number> = {};

    const dailyTrend: DailyVisitorPoint[] = await Promise.all(
      days.map(async ({ dateKey, day }) => {
        // Firestore only: the admin's own browser cache is not site traffic.
        let visitors = 0;
        let pageViews = 0;
        let pages: Record<string, number> = {};

        if (isFirebaseConfigured && db) {
          try {
            const snap = await getDoc(doc(db, COLLECTION_NAME, dateKey));
            if (snap.exists()) {
              const data = snap.data() as any;
              visitors = Number(data.visitors || 0);
              pageViews = Number(data.pageViews || 0);
              pages = (data.pages && typeof data.pages === 'object') ? data.pages : {};
            }
          } catch {
            // No record / no access: show zero, never invented local numbers.
          }
        }

        Object.entries(pages).forEach(([k, val]) => {
          pageTotals[k] = (pageTotals[k] || 0) + (Number(val) || 0);
        });

        return {
          day,
          date: dateKey,
          visitors,
          pageViews,
        };
      })
    );

    const total7dVisitors = dailyTrend.reduce((s, d) => s + d.visitors, 0);
    const total7dViews = dailyTrend.reduce((s, d) => s + d.pageViews, 0);
    const todayPoint = dailyTrend[dailyTrend.length - 1] || { visitors: 0, pageViews: 0 };

    const rawPages = Object.entries(pageTotals)
      .filter(([, views]) => views > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const pagesSum = rawPages.reduce((s, [, v]) => s + v, 0) || 1;
    const topPages: TopVisitedPage[] = rawPages.map(([key, views]) => {
      const meta = ROUTE_META[key] || { path: `/${key}`, label: key };
      return {
        key,
        path: meta.path,
        label: meta.label,
        views,
        share: Math.round((views / pagesSum) * 100),
      };
    });

    return {
      dailyTrend,
      topPages,
      total7dVisitors,
      total7dViews,
      todayVisitors: todayPoint.visitors,
      todayViews: todayPoint.pageViews,
    };
  },

  /** Real-time last-7-days visitor stats (live Firestore day documents). */
  subscribeLast7DaysStats(
    callback: (stats: SiteVisitorStats) => void,
    onError?: (error: Error) => void
  ): () => void {
    if (!isFirebaseConfigured || !db) {
      callback({
        dailyTrend: [], topPages: [], total7dVisitors: 0,
        total7dViews: 0, todayVisitors: 0, todayViews: 0,
      });
      return () => {};
    }
    const days: { dateKey: string; day: string }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      days.push({ dateKey: toDateKey(d), day: toDayLabel(d) });
    }
    const byDate = new Map<string, { visitors: number; pageViews: number; pages: Record<string, number> }>();
    const emit = () => {
      const pageTotals: Record<string, number> = {};
      const dailyTrend = days.map(({ dateKey, day }) => {
        const row = byDate.get(dateKey) || { visitors: 0, pageViews: 0, pages: {} };
        Object.entries(row.pages).forEach(([k, v]) => {
          pageTotals[k] = (pageTotals[k] || 0) + (Number(v) || 0);
        });
        return { day, date: dateKey, visitors: row.visitors, pageViews: row.pageViews };
      });
      const rawPages = Object.entries(pageTotals)
        .filter(([, views]) => views > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
      const pagesSum = rawPages.reduce((s, [, v]) => s + v, 0) || 1;
      const todayPoint = dailyTrend[dailyTrend.length - 1] || { visitors: 0, pageViews: 0 };
      callback({
        dailyTrend,
        topPages: rawPages.map(([key, views]) => {
          const meta = ROUTE_META[key] || { path: `/${key}`, label: key };
          return { key, path: meta.path, label: meta.label, views, share: Math.round((views / pagesSum) * 100) };
        }),
        total7dVisitors: dailyTrend.reduce((s, d) => s + d.visitors, 0),
        total7dViews: dailyTrend.reduce((s, d) => s + d.pageViews, 0),
        todayVisitors: todayPoint.visitors,
        todayViews: todayPoint.pageViews,
      });
    };
    const unsubs = days.map(({ dateKey }) =>
      onSnapshot(
        doc(db, COLLECTION_NAME, dateKey),
        (snap) => {
          const data = snap.exists() ? (snap.data() as any) : {};
          byDate.set(dateKey, {
            visitors: Number(data.visitors || 0),
            pageViews: Number(data.pageViews || 0),
            pages: data.pages && typeof data.pages === 'object' ? data.pages : {},
          });
          emit();
        },
        (err) => onError?.(err instanceof Error ? err : new Error(String(err)))
      )
    );
    return () => unsubs.forEach((u) => u());
  },
};
