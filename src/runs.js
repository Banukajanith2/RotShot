// The top 3 single player runs, saved in localStorage for the Achievements
// screen. A run is { level, kills, coins, streak, date }. Runs are ranked by
// level reached, then by kills.
import { STORAGE_KEYS } from '../shared/constants.js';
import { load, save } from './storage.js';

const KEEP = 3;

export function loadTopRuns() {
  try {
    const runs = JSON.parse(load(STORAGE_KEYS.TOP_RUNS, '[]'));
    return Array.isArray(runs) ? runs.filter((r) => r && Number.isFinite(r.level)).slice(0, KEEP) : [];
  } catch {
    return [];
  }
}

/** Add a finished run. Returns its rank (1..3) if it made the top 3, else 0. */
export function recordRun(run) {
  const entry = { ...run, date: run.date || new Date().toISOString() };
  const runs = [...loadTopRuns(), entry].sort((a, b) => b.level - a.level || b.kills - a.kills).slice(0, KEEP);
  save(STORAGE_KEYS.TOP_RUNS, JSON.stringify(runs));
  return runs.indexOf(entry) + 1;
}

export function clearRuns() {
  save(STORAGE_KEYS.TOP_RUNS, '[]');
}
