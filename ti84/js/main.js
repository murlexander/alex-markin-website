// GDC Lab page shell: hash routing between the guide, the practice view and the calculator,
// and the single calculator that "Show me" drives. The theme follows the system setting, or
// data-theme on <html> when it is set (css/app.css); there is no switch.
//
// Routes (plain hashes): #guide, #lesson-<id>, #practice, #sim.

import { createPlayer, installScripts } from './guide/player.js';
import { simulatorHas, featureLabel } from './guide/probe.js';
import { $, $$, reducedMotion } from './guide/html.js';

const view = $('#view');
const dock = $('#dock');
const calcEl = $('#calc');
const wide = () => { try { return matchMedia('(min-width: 1000px)').matches; } catch { return true; } };

let calc = null;
let current = null;            // { name: 'guide' | 'lesson' | 'practice' | 'sim', hash }
let returnTo = null;           // hash to go back to after a "Show me" on a narrow screen
const scrollAt = new Map();    // hash → scroll position, restored when coming back

// ───────────────────────────── calculator ─────────────────────────────

// A first visit opens mid-use, not on an empty screen: two home-screen lines (they are still there
// on the next visit), then the graph of Y1=X²-4 and Y2=X+2.
const FIRST_VISIT_KEYS = [
  'sin', '2nd', 'pow', 'div', '6', 'rparen', 'enter',
  '2nd', 'sq', '5', '0', 'rparen', 'enter',
  'y=', 'xtn', 'sq', 'sub', '4', 'enter', 'xtn', 'add', '2', 'graph',
];

async function firstVisit(made) {
  let touched = false;
  const off = made.on('key', () => { touched = true; });
  try { await made.ready; } catch { /* show what there is */ }
  off();
  if (touched || made !== calc || player.job) return;
  for (const id of FIRST_VISIT_KEYS) made.press(id);
}

async function mountCalc() {
  try {
    const { mountCalculator } = await import('./ui/calculator.js');
    let fresh = false;
    try { fresh = localStorage.getItem('gdc-lab') === null; } catch { /* no storage: start empty */ }
    calc = mountCalculator(calcEl, { storageKey: 'gdc-lab' });
    dock.dataset.calc = 'ready';
    if (fresh) firstVisit(calc);
  } catch (e) {
    calc = null;
    dock.dataset.calc = 'missing';
    calcEl.innerHTML = '<div class="nocalc"><p><b>The calculator did not load.</b></p><p>The lessons still show every key. Reload the page to try again.</p></div>';
    try { console.error(e); } catch { /* ignore */ }
  }
}

const player = createPlayer({
  bar: $('#demo'),
  getCalc: () => calc,
  onOpen(job) {
    if (!wide() && current?.name !== 'sim') {
      returnTo = job.back ?? current?.hash ?? '#guide';
      scrollAt.set(returnTo, window.scrollY);
      location.hash = '#sim';
    }
    requestAnimationFrame(() => {
      if (!wide()) dock.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
      else dock.scrollTop = 0;
    });
  },
  onClose() {
    if (!wide() && returnTo) { const to = returnTo; returnTo = null; location.hash = to; }
  },
});

async function showMe(job) {
  const narrow = !wide();
  const notes = job.note ? [job.note] : [];
  let tapeOnly = false;
  if (job.needs && calc && !(await simulatorHas(job.needs))) {
    // Keys for an app the simulator does not have: show them without pressing them.
    tapeOnly = true;
    notes.push(`This calculator has no ${featureLabel(job.needs)} yet, so the keys are only shown. They work on a real TI-84 Plus CE.`);
  }
  player.play({ ...job, tapeOnly, note: notes.join(' '), back: narrow ? current?.hash : null, backLabel: narrow ? `Back to the ${current?.name === 'practice' ? 'question' : 'lesson'}` : null });
}

// ───────────────────────────── routing ─────────────────────────────

function parse(hash) {
  const h = (hash || '').replace(/^#/, '');
  if (h === 'practice') return { name: 'practice', hash: '#practice' };
  if (h === 'sim') return { name: 'sim', hash: '#sim' };
  if (h.startsWith('lesson-')) return { name: 'lesson', id: h.slice(7), hash: `#${h}` };
  return { name: 'guide', hash: '#guide' };
}

// The guide keeps the title written in index.html, which is the one search engines index.
const TITLES = {
  guide: document.title,
  practice: 'IB Math AA SL paper 2 practice questions | TI-84',
  sim: 'Free online TI-84 Plus CE simulator and key finder',
};

let revision = 0;
let practice, focused;
async function route() {
  const mine = ++revision;
  let next = parse(location.hash);
  let page, tasks;
  try {
    if (next.name === 'practice') page = await import('./guide/views/practice-view.js');
    else if (next.name === 'sim') [page] = await Promise.all([import('./guide/views/reference-view.js'), mounted]);
    else {
      page = await import('./guide/views/guide-view.js');
      if (next.name === 'lesson') {
        if (Object.hasOwn(page.LESSON, next.id)) tasks = await import('./guide/practice.js');
        else next = parse('#guide');
      }
    }
  } catch {
    if (mine === revision) {
      practice?.leavePractice();
      view.textContent = 'This page did not load. Reload to try again.';
      delete document.documentElement.dataset.deep;
    }
    return;
  }
  if (mine !== revision) return;
  if (current) scrollAt.set(current.hash, window.scrollY);
  if (current?.name === 'practice' && next.name !== 'practice') practice.leavePractice();
  // Leaving the calculator tab on a narrow screen ends a running demonstration.
  if (!wide() && current?.name === 'sim' && next.name !== 'sim' && player.job) { returnTo = null; player.close(); }
  current = next;
  document.body.dataset.view = next.name === 'lesson' ? 'guide' : next.name;
  document.body.dataset.page = next.name;
  syncDock();
  for (const a of $$('.tabs a')) {
    const on = a.dataset.tab === document.body.dataset.view;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  view.onclick = null;
  try { paint(page, next, tasks); } finally { delete document.documentElement.dataset.deep; }
  const y = scrollAt.get(next.hash);
  window.scrollTo(0, next.name === 'sim' && !wide() ? 0 : y ?? 0);
}

function paint(page, next, tasks) {
  if (next.name === 'guide') page.renderGuide(view);
  else if (next.name === 'lesson') {
    page.renderLesson(view, next.id, {
      TASK: tasks.TASK,
      onShowMe: (l) => showMe({ title: l.title, ids: l.showMe, note: l.showMeNote, scripts: l.scripts, python: l.python, needs: l.needs }),
      onPractice: (l) => { focused = l; location.hash = '#practice'; },
      onInstall: (l) => (calc ? installScripts(calc, l.scripts) : null),
    });
  } else if (next.name === 'practice') {
    practice = page;
    if (focused) practice.focusTasks(focused.practice, focused.title, `#lesson-${focused.id}`);
    practice.renderPractice(view, { getCalc: () => calc, onPlay: showMe });
  } else page.renderReference(view, { hasCalc: !!calc });
  focused = null;
  document.title = next.name === 'lesson' ? `${page.LESSON[next.id].title} | TI-84 for IB Math AA SL` : TITLES[next.name];
}

// On a narrow screen the guide's contents page shows the top of the calculator as a picture that
// links to the Calculator tab; its keys are out of reach there.
function syncDock() {
  calcEl.inert = !wide() && current?.name === 'guide';
}

window.addEventListener('hashchange', route);
try { matchMedia('(min-width: 1000px)').addEventListener('change', syncDock); } catch { /* old browser */ }
document.addEventListener('click', (ev) => {
  // A tap on the tab that is already open scrolls back to the top.
  const a = ev.target.closest?.('.tabs a');
  if (a && a.getAttribute('href') === (location.hash || '#guide')) window.scrollTo(0, 0);
});

const mounted = mountCalc();
await Promise.all([route(), mounted]);
document.documentElement.dataset.ready = 'true';
