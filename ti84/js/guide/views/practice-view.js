// Practice: filters, instant feedback to the 3 s.f. rule, progress, a random mixed set and a
// timed paper 2 mini-set. State lives in this module, so a set in progress survives a visit to
// the calculator tab on a phone.

import { TASKS, TASK } from '../practice.js';
import { TOPICS, TOPIC, DIST } from '../topics.js';
import { HOME } from '../keyseq.js';
import { chipsHtml } from '../keys.js';
import { checkAnswer, checkState, expectedText } from '../checker.js';
import { taskProgress, recordAttempt, resetProgress, pref, setPref } from '../store.js';
import { esc, $, $$, shuffle, clock } from '../html.js';

const EXAM_TOPICS = TOPICS.filter((t) => t.id !== 'python').map((t) => t.id);
const TIMED_MARKS = 18;                 // about a mark a minute

const ui = {
  topic: 'all',
  set: null,                            // { kind, title, ids, back?, endsAt?, seconds?, startedAt?, finished?, used? }
  drafts: new Map(),                    // task id → [text, …]
  results: new Map(),                   // task id → { status, message }
  open: new Map(),                      // task id → Set of open panels
  confirmReset: false,
};
let ticker = null;
let host = null;                        // { root, getCalc, onPlay }

const isSolved = (id) => taskProgress(id)?.status === 'correct';
const hideDist = () => pref('hideDist', false);
const todoOnly = () => pref('todoOnly', false);

function pool({ needCalc = true } = {}) {
  return TASKS.filter((t) => EXAM_TOPICS.includes(t.topic) && !(hideDist() && t.dist) && (needCalc || t.answer !== null));
}

export function mixedSet(random = Math.random, hasCalc = true) {
  const tasks = pool({ needCalc: hasCalc });
  const picked = [];
  for (const topic of EXAM_TOPICS) {
    const one = shuffle(tasks.filter((t) => t.topic === topic), random)[0];
    if (one) picked.push(one);
  }
  for (const t of shuffle(tasks.filter((x) => !picked.includes(x)), random)) {
    if (picked.length >= 10) break;
    picked.push(t);
  }
  return shuffle(picked, random).map((t) => t.id);
}

export function timedSet(random = Math.random) {
  const tasks = shuffle(pool({ needCalc: false }).filter((t) => t.topic !== 'setup'), random);
  const picked = [];
  let marks = 0;
  for (const t of tasks) {
    if (marks >= TIMED_MARKS) break;
    if (marks + t.marks > TIMED_MARKS + 2) continue;
    picked.push(t);
    marks += t.marks;
  }
  picked.sort((a, b) => a.marks - b.marks);          // short questions first, as in section A → B
  return { ids: picked.map((t) => t.id), marks };
}

// ───────────────────────────── rendering ─────────────────────────────

function inputsHtml(t, locked) {
  const draft = ui.drafts.get(t.id) ?? [];
  const attrs = `type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false"${locked ? ' disabled' : ''}`;
  if (t.parts) {
    return t.parts.map((p, i) => `<label class="field"><span class="field__name">${esc(p)}</span><input ${attrs} name="a${i}" value="${esc(draft[i] ?? '')}"></label>`).join('');
  }
  const many = Array.isArray(t.answer);
  return `<label class="field field--wide"><span class="field__name">${many ? 'All answers, separated by commas' : 'Your answer'}</span><input ${attrs} name="a0" value="${esc(draft[0] ?? '')}" placeholder="${many ? 'for example 1.23, 4.56' : 'exact or 3 s.f.'}"></label>`;
}

function panelHtml(t, name) {
  if (name === 'hint') return `<p>${t.hint}</p>`;
  if (name === 'ms') {
    const answer = t.answer === null ? '' : `<p class="reveal__answer"><span class="label">Answer</span> ${esc(expectedText(t))}</p>`;
    return `${answer}<p>${t.markscheme}</p>`;
  }
  if (!t.solutionKeys.length) return '<p>No calculator needed for this one.</p>';
  return `${chipsHtml(t.solutionKeys, { label: 'Solution keys' })}
    <p><button type="button" class="btn btn--small btn--primary" data-act="play">Play on the calculator</button> <span class="fine">Starts from a clean home screen.</span></p>`;
}

function taskHtml(t, { timed = false, finished = false } = {}) {
  const result = ui.results.get(t.id);
  const open = ui.open.get(t.id) ?? new Set();
  const live = timed && !finished;
  const status = live ? '' : result?.status ?? '';
  const stateTask = t.answer === null;
  const panels = ['hint', 'keys', 'ms'].filter((p) => !(p === 'keys' && !t.solutionKeys.length));
  const names = { hint: 'Hint', keys: 'Show me the keys', ms: 'Markscheme' };
  return `<li class="task" id="task-${t.id}" data-task="${t.id}" data-status="${status}">
    <header class="task__head">
      <span class="ref">${esc(t.ref)}</span>
      <span class="task__topic">${esc(TOPIC[t.topic].short)}</span>
      <span class="task__marks">${t.marks} ${t.marks === 1 ? 'mark' : 'marks'}</span>
      ${isSolved(t.id) ? '<span class="done">Solved</span>' : ''}
    </header>
    <div class="task__prompt">${t.prompt}</div>
    ${stateTask
    ? `<p class="answer"><button type="button" class="btn btn--primary" data-act="check-state">Check my calculator</button></p>`
    : `<form class="answer" novalidate>${inputsHtml(t, timed && finished)}${live ? '' : `<button type="submit" class="btn btn--primary"${timed && finished ? ' disabled' : ''}>Check</button>`}</form>`}
    <p class="feedback" role="status" data-kind="${status}">${live ? '' : esc(result?.message ?? '')}</p>
    ${live ? '' : `<div class="task__more">${panels.map((p) => `<button type="button" class="btn btn--quiet btn--small" data-act="panel" data-panel="${p}" aria-expanded="${open.has(p)}">${names[p]}</button>`).join('')}</div>
    ${panels.map((p) => `<div class="reveal" data-reveal="${p}"${open.has(p) ? '' : ' hidden'}>${open.has(p) ? panelHtml(t, p) : ''}</div>`).join('')}`}
  </li>`;
}

function browseHtml() {
  const hide = hideDist();
  const visible = TASKS.filter((t) => !(hide && t.dist));
  const done = visible.filter((t) => isSolved(t.id)).length;
  const list = visible.filter((t) => (ui.topic === 'all' || t.topic === ui.topic) && !(todoOnly() && isSolved(t.id)));
  const pill = (id, label) => {
    const tasks = id === 'all' ? visible : visible.filter((t) => t.topic === id);
    return `<label class="pill"><input type="radio" name="topic" value="${id}"${ui.topic === id ? ' checked' : ''}><span>${esc(label)} <small>${tasks.filter((t) => isSolved(t.id)).length}/${tasks.length}</small></span></label>`;
  };
  return `
    <div class="page practice">
      <header class="practice__head">
        <h1>Practice</h1>
        <p class="lede">Exam-style questions for paper 2. An answer is accepted when it is exact or correct to 3 significant figures, as in IB markschemes.</p>
        <div class="meter" role="img" aria-label="${done} of ${visible.length} tasks solved"><span style="width:${visible.length ? (100 * done) / visible.length : 0}%"></span></div>
        <p class="meter__text"><b>${done}</b> of ${visible.length} solved</p>
      </header>
      <section class="sets" aria-label="Sets">
        <button type="button" class="btn btn--primary" data-act="mixed">Random mixed set (10)</button>
        <button type="button" class="btn" data-act="timed">Timed paper 2 mini-set</button>
        <p class="fine">The timed set gives about a minute a mark and marks everything at the end.</p>
      </section>
      <form class="filters" aria-label="Filters">
        <fieldset class="pills"><legend>Topic</legend>${pill('all', 'All')}${TOPICS.map((t) => pill(t.id, t.short)).join('')}</fieldset>
        <label class="switch"><input type="checkbox" name="hideDist"${hide ? ' checked' : ''}> <span>${esc(DIST.label)}</span></label>
        <label class="switch"><input type="checkbox" name="todoOnly"${todoOnly() ? ' checked' : ''}> <span>Hide solved tasks</span></label>
      </form>
      <p class="count" role="status">${list.length} ${list.length === 1 ? 'task' : 'tasks'}</p>
      <ol class="tasks">${list.map((t) => taskHtml(t)).join('')}</ol>
      ${list.length ? '' : '<p class="empty">Nothing left here. Change the filters, or try a mixed set.</p>'}
      <p class="reset">${ui.confirmReset
    ? '<span>Delete all saved progress?</span> <button type="button" class="btn btn--small btn--danger" data-act="reset-yes">Yes, delete it</button> <button type="button" class="btn btn--small btn--quiet" data-act="reset-no">Keep it</button>'
    : '<button type="button" class="btn btn--small btn--quiet" data-act="reset">Reset progress</button>'}</p>
    </div>`;
}

function setScore(set) {
  let got = 0;
  let total = 0;
  let right = 0;
  for (const id of set.ids) {
    const t = TASK[id];
    const status = ui.results.get(id)?.status;
    total += t.marks;
    if (status === 'correct') { got += t.marks; right += 1; } else if (status === 'few-sf') got += Math.max(0, t.marks - 1);
  }
  return { got, total, right };
}

function setHtml() {
  const set = ui.set;
  const timed = set.kind === 'timed';
  const { got, total, right } = setScore(set);
  let status;
  if (timed && !set.finished) {
    status = `<p class="set__status"><span class="timer" data-timer aria-label="Time left">${clock((set.endsAt - Date.now()) / 1000)}</span> <span>${total} marks, ${Math.round(set.seconds / 60)} minutes. Answers are marked when you finish.</span></p>
      <p><button type="button" class="btn btn--primary" data-act="finish">Finish and mark</button> <button type="button" class="btn btn--quiet" data-act="leave">Leave the set</button></p>`;
  } else if (timed) {
    status = `<p class="set__status"><b class="score">${got} / ${total} marks</b> <span>in ${clock(set.used)} of ${clock(set.seconds)}. An answer with too few significant figures loses its accuracy mark.</span></p>
      <p><button type="button" class="btn btn--primary" data-act="timed">New timed set</button> <button type="button" class="btn btn--quiet" data-act="leave">All tasks</button></p>`;
  } else {
    status = `<p class="set__status"><b class="score">${right} of ${set.ids.length} correct</b></p>
      <p>${set.kind === 'mixed' ? '<button type="button" class="btn btn--primary" data-act="mixed">New mixed set</button> ' : ''}${set.back ? `<a class="btn" href="${set.back}">Back to the lesson</a> ` : ''}<button type="button" class="btn btn--quiet" data-act="leave">All tasks</button></p>`;
  }
  return `
    <div class="page practice">
      <header class="set">
        <p class="set__kind">${timed ? 'Timed paper 2 mini-set' : set.kind === 'mixed' ? 'Random mixed set' : 'Lesson practice'}</p>
        <h1>${esc(set.title)}</h1>
        ${status}
      </header>
      <ol class="tasks tasks--set">${set.ids.map((id) => taskHtml(TASK[id], { timed, finished: !!set.finished })).join('')}</ol>
      ${timed && !set.finished ? '<p><button type="button" class="btn btn--primary" data-act="finish">Finish and mark</button></p>' : ''}
    </div>`;
}

// ───────────────────────────── behaviour ─────────────────────────────

function readDraft(card) {
  const values = $$('input[type="text"]', card).map((i) => i.value);
  ui.drafts.set(card.dataset.task, values);
  return values;
}

function attempt(t, inputs) {
  const result = checkAnswer(t, inputs);
  if (result.status !== 'invalid') recordAttempt(t.id, result.status);
  ui.results.set(t.id, result);
  return result;
}

function refreshCard(id) {
  const card = host?.root.querySelector(`[data-task="${id}"]`);
  if (!card) return;
  const set = ui.set;
  const focusName = document.activeElement?.closest?.('.task') === card ? document.activeElement.getAttribute('name') ?? document.activeElement.dataset.act : null;
  card.outerHTML = taskHtml(TASK[id], { timed: set?.kind === 'timed', finished: !!set?.finished });
  if (focusName) {
    const fresh = host.root.querySelector(`[data-task="${id}"]`);
    (fresh.querySelector(`[name="${focusName}"]`) ?? fresh.querySelector('button[type="submit"]') ?? fresh.querySelector(`[data-act="${focusName}"]`))?.focus({ preventScroll: true });
  }
}

/** Update the counts at the top after an attempt, without redrawing the list. */
function refreshSummary() {
  if (!host) return;
  if (ui.set) {
    if (ui.set.kind !== 'timed') {
      const score = host.root.querySelector('.set .score');
      if (score) score.textContent = `${setScore(ui.set).right} of ${ui.set.ids.length} correct`;
    }
    return;
  }
  const visible = TASKS.filter((t) => !(hideDist() && t.dist));
  const done = visible.filter((t) => isSolved(t.id)).length;
  const bar = host.root.querySelector('.meter span');
  if (bar) bar.style.width = `${visible.length ? (100 * done) / visible.length : 0}%`;
  host.root.querySelector('.meter')?.setAttribute('aria-label', `${done} of ${visible.length} tasks solved`);
  const text = host.root.querySelector('.meter__text');
  if (text) text.innerHTML = `<b>${done}</b> of ${visible.length} solved`;
  for (const input of $$('input[name="topic"]', host.root)) {
    const tasks = input.value === 'all' ? visible : visible.filter((t) => t.topic === input.value);
    const small = input.parentElement.querySelector('small');
    if (small) small.textContent = `${tasks.filter((t) => isSolved(t.id)).length}/${tasks.length}`;
  }
}

function finishTimed() {
  const set = ui.set;
  if (!set || set.kind !== 'timed' || set.finished) return;
  set.finished = true;
  set.used = Math.min(set.seconds, (Date.now() - set.startedAt) / 1000);
  clearInterval(ticker);
  for (const id of set.ids) {
    const t = TASK[id];
    const draft = ui.drafts.get(id) ?? [];
    if (draft.some((s) => String(s).trim())) attempt(t, t.parts ? draft : [draft[0]]);
    else ui.results.set(id, { status: 'wrong', message: 'No answer given.' });
    ui.open.set(id, new Set(['ms']));
  }
}

function tick() {
  const set = ui.set;
  if (!set || set.kind !== 'timed' || set.finished) return clearInterval(ticker);
  const left = (set.endsAt - Date.now()) / 1000;
  if (left <= 0) {
    if (host) for (const card of $$('.task', host.root)) readDraft(card);
    finishTimed();
    if (host) paint();
    return;
  }
  const timer = host?.root.querySelector('[data-timer]');
  if (timer) {
    timer.textContent = clock(left);
    timer.classList.toggle('is-low', left < 120);
  }
}

function paint({ top = false } = {}) {
  if (!host) return;
  const set = ui.set;
  if (set?.kind === 'timed' && !set.finished && Date.now() >= set.endsAt) finishTimed();
  host.root.innerHTML = ui.set ? setHtml() : browseHtml();
  clearInterval(ticker);
  if (ui.set?.kind === 'timed' && !ui.set.finished) ticker = setInterval(tick, 1000);
  if (top) window.scrollTo(0, 0);
}

function startSet(set) {
  for (const id of set.ids) { ui.results.delete(id); ui.drafts.delete(id); ui.open.delete(id); }
  ui.set = set;
  paint({ top: true });
  host?.root.querySelector('h1')?.focus?.();
}

function onClick(ev) {
  const btn = ev.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const card = btn.closest('.task');
  const t = card ? TASK[card.dataset.task] : null;
  const calc = host.getCalc();
  if (act === 'mixed') {
    startSet({ kind: 'mixed', title: 'Ten questions across the syllabus', ids: mixedSet(Math.random, !!calc) });
  } else if (act === 'timed') {
    const { ids, marks } = timedSet();
    startSet({ kind: 'timed', title: `${marks} marks in ${marks} minutes`, ids, seconds: marks * 60, startedAt: Date.now(), endsAt: Date.now() + marks * 60000 });
  } else if (act === 'finish') {
    for (const c of $$('.task', host.root)) readDraft(c);
    finishTimed();
    paint({ top: true });
  } else if (act === 'leave') {
    ui.set = null;
    paint({ top: true });
  } else if (act === 'reset') {
    ui.confirmReset = true;
    paint();
    host.root.querySelector('[data-act="reset-no"]')?.focus();
  } else if (act === 'reset-yes' || act === 'reset-no') {
    if (act === 'reset-yes') { resetProgress(); ui.results.clear(); }
    ui.confirmReset = false;
    paint();
  } else if (act === 'panel' && t) {
    const open = ui.open.get(t.id) ?? new Set();
    const name = btn.dataset.panel;
    if (open.has(name)) open.delete(name); else open.add(name);
    ui.open.set(t.id, open);
    readDraft(card);
    refreshCard(t.id);
    host.root.querySelector(`[data-task="${t.id}"] [data-panel="${name}"]`)?.focus({ preventScroll: true });
  } else if (act === 'play' && t) {
    host.onPlay?.({ title: `${t.ref}: solution keys`, ids: [...HOME, ...t.solutionKeys], needs: t.needs });
  } else if (act === 'check-state' && t) {
    const result = calc ? checkState(t, calc.state) : { status: 'invalid', message: 'The simulator is not loaded, so this task cannot be checked here.' };
    if (result.status !== 'invalid') recordAttempt(t.id, result.status);
    ui.results.set(t.id, result);
    refreshCard(t.id);
    refreshSummary();
  }
}

function onSubmit(ev) {
  const form = ev.target.closest('form.answer');
  if (!form) return;
  ev.preventDefault();
  const card = form.closest('.task');
  const t = TASK[card.dataset.task];
  const inputs = readDraft(card);
  attempt(t, t.parts ? inputs : [inputs[0]]);
  refreshCard(t.id);
  refreshSummary();
}

function onChange(ev) {
  const input = ev.target;
  if (input.name === 'topic') { ui.topic = input.value; paint(); host.root.querySelector(`input[name="topic"][value="${ui.topic}"]`)?.focus({ preventScroll: true }); }
  else if (input.name === 'hideDist' || input.name === 'todoOnly') { setPref(input.name, input.checked); paint(); host.root.querySelector(`input[name="${input.name}"]`)?.focus({ preventScroll: true }); }
}

function onInput(ev) {
  const card = ev.target.closest?.('.task');
  if (card) readDraft(card);
}

/** renderPractice(root, { getCalc, onPlay }) draws the practice view into root. */
export function renderPractice(root, options) {
  host = { root, ...options };
  root.classList.remove('hide-dist');
  root.onclick = onClick;
  root.onsubmit = onSubmit;
  root.onchange = onChange;
  root.oninput = onInput;
  paint();
}

/** Called when another view replaces the practice view. */
export function leavePractice() {
  if (host) { host.root.onsubmit = null; host.root.onchange = null; host.root.oninput = null; }
  host = null;
  clearInterval(ticker);
}

/** Open the tasks linked from a lesson. */
export function focusTasks(ids, title, back) {
  for (const id of ids) ui.open.delete(id);
  ui.set = { kind: 'lesson', title, ids: ids.filter((id) => TASK[id]), back };
}
