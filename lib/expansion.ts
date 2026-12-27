import type { Snapshot } from './plan.js';

export type ExpansionOverrides = Record<string, boolean>;
const legacyPrefix = 'task-progress:overrides:';
const prefix = 'task-progress:collapsed:';
const retention = 30 * 24 * 60 * 60 * 1000;

function read(key: string): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (Number.isFinite(value?.expires) && value.expires > Date.now() && Array.isArray(value.ids)) {
      return value.ids.filter((id: unknown) => typeof id === 'string');
    }
  } catch {
    // Invalid preferences can be discarded.
  }
  return [];
}

export function pruneExpansionStorage() {
  try {
    const storage = window.localStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key && (key.startsWith(legacyPrefix) || (key.startsWith(prefix) && !read(key).length))) {
        storage.removeItem(key);
      }
    }
  } catch {
    // The host may disable browser storage.
  }
}

export function loadExpansionOverrides(threadId: string): ExpansionOverrides {
  return Object.fromEntries(read(prefix + threadId).map(id => [id, false]));
}

export function saveExpansionOverrides(threadId: string, plan: Snapshot | null, overrides: ExpansionOverrides) {
  try {
    const key = prefix + threadId;
    const ids = plan?.steps.filter(s => overrides[s.id] === false).map(s => s.id) ?? [];
    if (!ids.length) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify({ ids, expires: Date.now() + retention }));
  } catch {
    // Quota or privacy restrictions must not prevent toggling descriptions.
  }
}
