import { Game } from '../game';
import { textHash } from '../../utility/contentParsed';

/**
 * Dev playtests only: the paragraphs already read, for the debug panel's "Skip read". A paragraph
 * counts by a hash of its source line, actions included, so an edited one reads as new, while one that
 * only moved (a paragraph inserted above it renumbers it) is still read. Kept per game and dungeon in
 * localStorage. The first read of a dungeon in a page load drops the hashes its content no longer has,
 * so a set never outgrows its dungeon.
 */

/** The debug panel's toggle, stored by `useStorage` as "true" / "false". */
export const SKIP_READ_KEY = 'debug-story-skip-read';

const KEY_PREFIX = 'dev_read:';

const sets = new Map<string, Set<string>>();

const storageKey = (gameId: string, dungeonId: string) => `${KEY_PREFIX}${gameId}:${dungeonId}`;

function readSet(key: string, dungeonId: string): Set<string> {
  const known = sets.get(key);
  if (known) return known;
  let stored: unknown = [];
  try {
    stored = JSON.parse(localStorage.getItem(key) || '[]');
  } catch { /* unreadable: start over */ }
  const current = new Set<string>();
  for (const line of Game.getInstance().dungeonSystem.dungeonLines.get(dungeonId)?.values() ?? []) {
    if (typeof line.val === 'string') current.add(textHash(line.val));
  }
  const set = new Set(Array.isArray(stored) ? stored.filter(hash => current.has(hash)) : []);
  sets.set(key, set);
  return set;
}

/** Note the paragraph's source line as read. True when it already was. */
export function markRead(dungeonId: string, val: string): boolean {
  const key = storageKey(Game.getInstance().coreSystem.gameId, dungeonId);
  const set = readSet(key, dungeonId);
  const hash = textHash(val);
  if (set.has(hash)) return true;
  set.add(hash);
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch { /* storage full: read for this page load only */ }
  return false;
}

export function skipReadOn(): boolean {
  return localStorage.getItem(SKIP_READ_KEY) === 'true';
}

/** Forget every paragraph read in this game. Returns how many were. */
export function forgetRead(): number {
  const prefix = `${KEY_PREFIX}${Game.getInstance().coreSystem.gameId}:`;
  let count = 0;
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    count += sets.get(key)?.size ?? storedCount(key);
    localStorage.removeItem(key);
  }
  for (const key of sets.keys()) {
    if (key.startsWith(prefix)) sets.delete(key);
  }
  return count;
}

function storedCount(key: string): number {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(stored) ? stored.length : 0;
  } catch {
    return 0;
  }
}
