// Saved state: practice progress and a few preferences. Every localStorage access is wrapped,
// because a sandboxed frame may refuse it; the app then keeps working from memory only.

const KEY = 'gdc-lab:guide:v1';
const blank = () => ({ progress: {}, prefs: {} });
let data = blank();
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') data = { progress: parsed.progress ?? {}, prefs: parsed.prefs ?? {} };
    }
  } catch { /* storage not available: memory only */ }
}

function save() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

/** Progress for one task: { status: 'correct' | 'few-sf' | 'wrong', tries } or undefined. */
export function taskProgress(id) { load(); return data.progress[id]; }

export function allProgress() { load(); return data.progress; }

/** Record an attempt. A task stays 'correct' once it has been solved. */
export function recordAttempt(id, status) {
  load();
  const was = data.progress[id] ?? { status: null, tries: 0 };
  const best = was.status === 'correct' ? 'correct' : status;
  data.progress[id] = { status: best, tries: was.tries + 1 };
  save();
  return data.progress[id];
}

export function resetProgress() { load(); data.progress = {}; save(); }

export function pref(name, fallback) { load(); return name in data.prefs ? data.prefs[name] : fallback; }

export function setPref(name, value) { load(); data.prefs[name] = value; save(); }

/** For tests. */
export function _reset() { data = blank(); loaded = true; }
