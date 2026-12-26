import { lazy, type ComponentType } from 'react';

// Stale-chunk recovery, app-wide.
//
// Every production deploy renames Vite's hashed chunks. A tab opened before
// the deploy still references the old hashes, so the next lazy import
// (CheckoutModal, course player, /courses page, ...) fails with
// "Failed to fetch dynamically imported module .../assets/CheckoutModal-XXXX.js"
// and the route error boundary shows "Learning Experience Notice".
//
// Recovery = one hard reload to fetch the new bundle. The guard is
// TIME-based (at most one reload per 15s), never a permanent session flag:
// several deploys can land in one session, and a boolean "already reloaded"
// flag left the notice stuck on screen for every later deploy.

const RELOAD_KEY = 'kq_chunk_reload_at';
const RELOAD_WINDOW_MS = 15000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; message?: string };
  const msg = `${e.name || ''} ${e.message || String(error)}`;
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('ChunkLoadError') ||
    msg.includes('Loading chunk') ||
    msg.includes('error loading dynamically imported module')
  );
}

/** Reload once to pick up the new bundle. Returns true if a reload started. */
export function recoverFromChunkError(error?: unknown): boolean {
  if (typeof window === 'undefined') return false;
  if (error !== undefined && !isChunkLoadError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
    const now = Date.now();
    if (now - last < RELOAD_WINDOW_MS) return false; // just reloaded; avoid loop
    sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // Storage unavailable: still reload, browser cache-busting handles it.
  }
  window.location.reload();
  return true;
}

/**
 * React.lazy with stale-chunk recovery. Use for EVERY lazy component so a
 * deploy while the tab is open self-heals instead of crashing the route.
 */
export function lazyWithRecovery<T extends ComponentType<any>>(
  importFn: () => Promise<{ default: T }>,
): ReturnType<typeof lazy<T>> {
  return lazy(async () => {
    try {
      return await importFn();
    } catch (error) {
      if (recoverFromChunkError(error)) {
        // Dummy while the page reloads, so React does not crash first.
        return { default: (() => null) as unknown as T };
      }
      throw error;
    }
  });
}

/** Named-export variant: lazyNamedWithRecovery(() => import('./X'), 'X') */
export function lazyNamedWithRecovery<T extends Record<string, any>, K extends keyof T>(
  importFn: () => Promise<T>,
  name: K,
) {
  return lazyWithRecovery(async () => {
    const mod = await importFn();
    return { default: mod[name] as ComponentType<any> };
  });
}

let preloadListenerInstalled = false;

/**
 * Vite fires `vite:preloadError` when a preloaded chunk 404s/500s after a
 * deploy. Catch it globally (covers dynamic imports outside React.lazy too).
 */
export function installChunkRecovery() {
  if (preloadListenerInstalled || typeof window === 'undefined') return;
  preloadListenerInstalled = true;
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    recoverFromChunkError();
  });
}
