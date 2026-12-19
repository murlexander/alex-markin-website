// "Show me": plays a key sequence on the simulator and lights up the matching key chip.
// Without a simulator it still walks through the chips (a "key tape"), so the order of the
// keys can be followed on a real calculator.

import { chipsHtml } from './keys.js';
import { esc, $, $$, reducedMotion } from './html.js';

const SPEEDS = [{ label: 'Normal speed', delay: 450 }, { label: 'Fast', delay: 180 }, { label: 'Slow', delay: 900 }];

/** Put lesson scripts into the simulator's Python files without overwriting edited ones. */
export async function installScripts(calc, scripts) {
  if (!calc || !scripts?.length) return { added: [], kept: [] };
  const python = (calc.state.python ??= { files: {} });
  python.files ??= {};
  if (!Object.keys(python.files).length) {
    // Keep the app's own examples: it only adds them when the file list is empty.
    try { Object.assign(python.files, (await import('../python/examples.js')).EXAMPLES ?? {}); } catch { /* no examples */ }
  }
  const added = [];
  const kept = [];
  for (const s of scripts) {
    if (python.files[s.name] == null) { python.files[s.name] = s.source; added.push(s.name); } else if (python.files[s.name] !== s.source) kept.push(s.name);
  }
  calc.changed?.();
  return { added, kept };
}

/**
 * After the keys of a Python demonstration: wait for Python, and if the keys did not reach the
 * script or the Shell (another app order, a file with the same first letter), open it directly.
 * job.python is { run: NAME } or { shell: true, keys: [...] }.
 */
export async function finishPython(calc, want) {
  const py = calc.instance?.('python');
  if (!py) return false;
  if (calc.app === py) await py.settled?.();
  const there = () => calc.app === py && (want.run ? calc.screenText().includes(want.run) : />>>/.test(calc.screenText()));
  if (there()) return true;
  calc.open('python', want.run ? { run: want.run } : { shell: true });
  await py.settled?.();
  for (const id of want.keys ?? []) calc.press(id);
  await py.settled?.();
  return there();
}

/** True when a stat plot is switched on (it would be drawn on top of a demonstration's graph). */
export const plotIsOn = (calc) => {
  try { return Object.values(calc.state.plots ?? {}).some((plot) => plot?.on); } catch { return false; }
};

const PLOT_DEFAULTS = { on: false, type: 'SCATTER', xlist: 'L1', ylist: 'L2' };

/**
 * Clear what earlier work left behind and would change what a demonstration shows. The keys are
 * counted from a reset calculator, which is what a candidate has in the exam, but the simulator
 * keeps its memory between demonstrations: a third function left in Y= joins every intersection,
 * a stat plot left on is drawn over the graph, and the Type cursor of a plot starts on the type
 * chosen last time. So, before the first key:
 *   - a demonstration that opens Y= starts with every function line empty;
 *   - one that sets up a stat plot starts with the three plots as after a reset;
 *   - any other starts with the stat plots switched off.
 * Lists, variables and MODE settings are left alone. Returns what was done, in words.
 */
export function tidyFor(calc, job) {
  const done = [];
  if (!calc || !job?.ids || job.python || job.tapeOnly) return done;
  const opens = (second) => job.ids.some((id, i) => id === 'y=' && (job.ids[i - 1] === '2nd') === second);
  try {
    const { y = {}, plots = {} } = calc.state;
    if (opens(false)) {
      const left = Object.values(y).filter((f) => f?.src);
      for (const f of left) { f.src = ''; f.on = true; }
      if (left.length) done.push('emptied Y=');
    }
    const all = Object.values(plots).filter(Boolean);
    if (opens(true)) {
      const changed = all.filter((plot) => plot.freq !== undefined || Object.entries(PLOT_DEFAULTS).some(([key, value]) => plot[key] !== value));
      for (const plot of changed) { Object.assign(plot, PLOT_DEFAULTS); delete plot.freq; }
      if (changed.length) done.push('set the stat plots back to Off and the first type');
    } else if (all.some((plot) => plot.on)) {
      for (const plot of all) plot.on = false;
      done.push('switched the stat plots off');
    }
    if (done.length) calc.changed?.();
  } catch { /* a simulator without these parts of the state: nothing to tidy */ }
  return done;
}

/** The sentence under a demonstration that says what tidyFor() did. */
export const tidyNote = (done) => (done.length
  ? `Before the first key the simulator ${done.join(' and ')}, so that the keys count from a reset calculator, as in the exam.`
  : '');

/**
 * createPlayer({ bar, getCalc, onOpen, onClose }) → { play, stop, playing }
 *   bar      element that holds the caption, the chips and the buttons
 *   getCalc  () => calc | null
 *   onOpen   (job) called before playing (the shell shows the calculator)
 *   onClose  (job) called when the bar is dismissed
 */
export function createPlayer({ bar, getCalc, onOpen, onClose }) {
  let job = null;
  let run = 0;
  let speed = 0;
  let cancelTape = null;
  let chips = [];

  const chipAt = (i) => {
    let hit = null;
    for (const chip of chips) { if (Number(chip.dataset.at) <= i) hit = chip; else break; }
    return hit;
  };

  function mark(i) {
    const hit = chipAt(i);
    const strip = hit && $('.demo__keys', bar);
    const left = strip && hit.offsetLeft - (strip.clientWidth - hit.offsetWidth) / 2;
    for (const chip of $$('.key.is-now', bar)) if (chip !== hit) chip.classList.remove('is-now');
    hit?.classList.add('is-now', 'is-done');
    if (strip) strip.scrollTo({ left: Math.max(0, left), behavior: reducedMotion() ? 'auto' : 'smooth' });
    const count = $('.demo__count', bar);
    if (count && job) count.textContent = `Key ${Math.min(i + 1, job.ids.length)} of ${job.ids.length}`;
  }

  function setState(state, text) {
    bar.dataset.state = state;
    const status = $('.demo__status', bar);
    if (status && text != null) status.textContent = text;
    const toggle = $('[data-act="toggle"]', bar);
    if (toggle) toggle.textContent = state === 'playing' ? 'Stop' : 'Play again';
  }

  function render() {
    bar.hidden = false;
    bar.innerHTML = `
      <div class="demo__head">
        <p class="demo__title"><span class="demo__label">Show me</span> <span class="demo__name">${esc(job.title)}</span></p>
        <button type="button" class="btn btn--quiet btn--small demo__close" data-act="close">${job.back ? esc(job.backLabel ?? 'Back') : 'Close'}</button>
      </div>
      <div class="demo__keys" tabindex="0" aria-label="Keys in this demonstration">${chipsHtml(job.ids, { label: 'Keys pressed' })}</div>
      <div class="demo__foot">
        <p class="demo__meta"><span class="demo__count"></span> <span class="demo__status" role="status"></span></p>
        <div class="demo__btns">
          <button type="button" class="btn btn--small" data-act="speed">${SPEEDS[speed].label}</button>
          <button type="button" class="btn btn--small btn--primary" data-act="toggle">Stop</button>
        </div>
      </div>
      ${job.note ? `<p class="demo__note">${job.note}</p>` : ''}
      <p class="demo__note demo__tidy" hidden></p>`;
    chips = $$('.key', bar);
  }

  async function start() {
    const mine = ++run;
    const calc = getCalc();
    for (const chip of chips) chip.classList.remove('is-now', 'is-done');
    setState('playing', '');
    mark(-1);
    const delay = SPEEDS[speed].delay;
    if (calc && !job.tapeOnly) {
      try { await calc.ready; } catch { /* play anyway */ }
      if (mine !== run) return;
      if (job.scripts?.length) await installScripts(calc, job.scripts);
      if (mine !== run) return;
      const tidy = $('.demo__tidy', bar);
      const note = tidyNote(tidyFor(calc, job));
      if (tidy) { tidy.textContent = note; tidy.hidden = !note; }
      const finished = await calc.play(job.ids, { delay, onStep: (i) => { if (mine === run) mark(i); } });
      if (mine !== run) return;
      if (finished && job.python) {
        setState('playing', 'Waiting for Python…');
        try { await finishPython(calc, job.python); } catch { /* the keys have been shown */ }
        if (mine !== run) return;
      }
      setState('idle', finished ? 'Done. Now try it yourself.' : 'Stopped.');
    } else {
      await new Promise((resolve) => {
        let i = 0, timer;
        cancelTape = () => { clearTimeout(timer); resolve(); };
        const tick = () => {
          if (mine !== run) return resolve();
          if (i >= job.ids.length) return resolve();
          mark(i);
          i += 1;
          timer = setTimeout(tick, delay);
        };
        tick();
      });
      if (mine !== run) return;
      cancelTape = null;
      setState('idle', job.tapeOnly ? 'Done. These are the keys for a real calculator.' : 'Done. The simulator is not loaded, so only the keys are shown.');
    }
    for (const chip of chips) chip.classList.remove('is-now', 'is-done');
  }

  function halt() {
    run += 1;
    cancelTape?.();
    cancelTape = null;
    try { getCalc()?.stop?.(); } catch { /* ignore */ }
  }

  bar.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-act]')?.dataset.act;
    if (!act || !job) return;
    if (act === 'toggle') {
      if (bar.dataset.state === 'playing') { halt(); setState('idle', 'Stopped.'); } else start();
    } else if (act === 'speed') {
      speed = (speed + 1) % SPEEDS.length;
      ev.target.closest('[data-act]').textContent = SPEEDS[speed].label;
      if (bar.dataset.state === 'playing') { halt(); start(); }
    } else if (act === 'close') {
      const done = job;
      halt();
      job = null;
      chips = [];
      bar.hidden = true;
      bar.innerHTML = '';
      onClose?.(done);
    }
  });

  return {
    /** job: { title, ids, note?, scripts?, python?, tapeOnly?, back?, backLabel? } */
    play(next) {
      halt();
      job = next;
      render();
      onOpen?.(job);
      return start();
    },
    stop() { halt(); if (job) setState('idle', 'Stopped.'); },
    close() { halt(); job = null; chips = []; bar.hidden = true; bar.innerHTML = ''; },
    get playing() { return bar.dataset.state === 'playing'; },
    get job() { return job; },
  };
}
