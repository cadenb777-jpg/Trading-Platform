/** Small rules for the account cards (calm design, owner 2026-12-30). Pure; tested in accountCards.test.ts. */

/** A source tag ("Webull") only adds something when the name doesn't already start with it. */
export function sourceTagNeeded(name: string, source: string): boolean {
  return !name.trim().toLowerCase().startsWith(source.trim().toLowerCase());
}

/** Holdings change only when you trade, so a sync up to this old still counts as fresh. */
export const FRESH_SYNC_DAYS = 3;

/** 'fresh' (green dot) or 'stale' (amber dot) for a sync time in unix seconds; null when never synced. */
export function syncFreshness(syncedAt: number, now: number): 'fresh' | 'stale' | null {
  if (!syncedAt) return null;
  return now - syncedAt <= FRESH_SYNC_DAYS * 86400 ? 'fresh' : 'stale';
}

/** An account with nothing in it: no holdings and under a cent. It moves to the quiet "Empty accounts" fold. */
export function isEmptyAccount(value: number, holdings: number): boolean {
  return holdings === 0 && Math.abs(value) < 0.005;
}
