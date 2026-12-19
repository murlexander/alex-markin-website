// Guide: the contents page (#guide) and one lesson per page (#lesson-<id>).

import { LESSONS, LESSON, lessonsByTopic } from '../lessons.js';
export { LESSON };
import { TOPICS, TOPIC, DIST } from '../topics.js';
import { chipsHtml } from '../keys.js';
import { taskProgress, pref, setPref } from '../store.js';
import { esc, textOf, $ } from '../html.js';

const solved = (ids) => ids.filter((id) => taskProgress(id)?.status === 'correct').length;

const screenHtml = (text) => `<figure class="lcd"><figcaption>Screen</figcaption><pre>${esc(text)}</pre></figure>`;

const plain = (html) => String(html).replace(/<[^>]+>/g, ' ');

let query = '';                 // the lesson search, kept while the page is open

function lessonRow(l) {
  const done = solved(l.practice);
  const all = done === l.practice.length;
  const state = all ? 'All questions solved' : done ? `${done} of ${l.practice.length} questions solved` : `${l.practice.length} questions`;
  const find = `${l.title} ${l.ref} ${TOPIC[l.topic].label} ${plain(l.why)}`.toLowerCase();
  return `<li${l.dist ? ' data-dist' : ''} data-find="${esc(find)}">
    <a class="row" href="lessons/${l.id}/" data-lesson="${l.id}" title="${esc(state)}">
      <span class="row__mark" data-state="${all ? 'all' : done ? 'some' : 'none'}"></span>
      <span class="row__title">${esc(l.title)}<span class="sr">. ${esc(state)}.</span></span>
      <span class="row__dots" aria-hidden="true"></span>
      <span class="row__tag">${esc(l.ref)}</span>
    </a>
  </li>`;
}

/** Show the lessons that match the search box; hide topics left empty. */
function applyFind(root) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const topic of root.querySelectorAll('.topic')) {
    let here = 0;
    for (const li of topic.querySelectorAll('li[data-find]')) {
      const hit = words.every((w) => li.dataset.find.includes(w));
      li.hidden = !hit;
      if (hit && !(li.hasAttribute('data-dist') && root.classList.contains('hide-dist'))) here += 1;
    }
    topic.hidden = here === 0;
    shown += here;
  }
  const none = $('.nomatch', root);
  if (none) none.hidden = shown > 0;
}

/**
 * The contents page as HTML. Needs no DOM, so tools/prerender.mjs can write it into index.html
 * for search engines and first paint (with no saved progress); renderGuide then redraws it with
 * the visitor's progress.
 */
export function guideHtml({ hide = false, find = '' } = {}) {
  return `
    <div class="page page--wide">
      <header class="intro">
        <h1>TI-84 keys for IB Math paper 2</h1>
        <p class="lede">${LESSONS.length} short lessons. Each shows the keys to press and the screen you should get. Show me presses them for you.</p>
        <p class="intro__go">
          <a class="btn btn--primary" href="lessons/exam-checklist/" data-lesson="exam-checklist">Start with the exam checklist</a>
          <a class="btn" href="#practice">Practise questions</a>
        </p>
      </header>
      <div class="controls">
        <label class="find"><span>Find a lesson</span><input type="search" id="find-lesson" value="${esc(find)}" placeholder="tangent, normalcdf, SL 4.9" autocomplete="off" spellcheck="false"></label>
        <label class="switch"><input type="checkbox" id="hide-dist"${hide ? ' checked' : ''}> <span>${esc(DIST.label)}</span></label>
      </div>
      <div class="topics">
      ${TOPICS.map((t) => `
        <section class="topic" id="topic-${t.id}">
          <header class="topic__head">
            <h2>${esc(t.label)}</h2>
            <p class="topic__ref">${esc(t.ref)}</p>
          </header>
          <p class="topic__blurb">${esc(t.blurb)}</p>
          <ol class="toc">${lessonsByTopic(t.id).map(lessonRow).join('')}</ol>
        </section>`).join('')}
      </div>
      <p class="nomatch" role="status" hidden>No lesson found. Try a word like intersect or a code like SL 5.5.</p>
      <section class="about">
        <h2>About</h2>
        <p>The calculator here is a free online TI-84 Plus CE simulator. It is not an emulator, so there is no ROM and nothing to install.</p>
        <p>The keys follow the Texas Instruments guidebook for the TI-84 Plus CE. Each lesson was run on this calculator, and a test rechecks every answer. Exam rules follow the IB guide “Use of calculators in examinations”.</p>
        <p>This calculator types maths on one line (Classic mode). A real one in MathPrint mode shows boxes for fractions and integrals. Lessons give both key orders when they differ.</p>
        <p class="fine">Unofficial. Not made or approved by Texas Instruments or the IB. A project from <a href="../">alex-markin.com</a>.</p>
      </section>
    </div>`;
}

export function renderGuide(root) {
  const hide = pref('hideDist', false);
  root.innerHTML = guideHtml({ hide, find: query });
  root.classList.toggle('hide-dist', hide);
  root.classList.add('hide-dist-set');
  applyFind(root);
  $('#hide-dist', root).addEventListener('change', (ev) => {
    setPref('hideDist', ev.target.checked);
    root.classList.toggle('hide-dist', ev.target.checked);
    applyFind(root);
  });
  $('#find-lesson', root).addEventListener('input', (ev) => {
    query = ev.target.value.trim();
    applyFind(root);
  });
  root.onclick = null;
}

function stepHtml(s) {
  const mp = s.mp ? `<details class="mp"><summary>Keys in MathPrint mode</summary>${chipsHtml(s.mp, { label: 'MathPrint keys' })}<p class="fine">Fill each box, then press ▶ to move on.</p></details>` : '';
  return `<li class="step">
    <p>${s.text}</p>
    ${s.keys ? chipsHtml(s.keys, { label: 'Keys' }) : ''}
    ${mp}
    ${s.screen ? screenHtml(s.screen) : ''}
  </li>`;
}

function scriptHtml(sc) {
  return `<article class="script">
    <h4><code>${esc(sc.name)}</code> ${esc(sc.title)}</h4>
    <p>${sc.explain}</p>
    <pre class="code"><code>${esc(sc.source)}</code></pre>
  </article>`;
}

/** Browser tab and search title of a lesson (main.js and the prerendered lesson pages). */
export const lessonTitle = (l) => `${l.title} | TI-84 for IB Math AA SL`;

/**
 * renderLesson(root, id, { onShowMe, onPractice, onInstall, hasCalc })
 * Returns false when the lesson id is unknown.
 */
export function renderLesson(root, id, actions) {
  const l = LESSON[id];
  if (!l) return false;
  root.classList.remove('hide-dist');
  root.innerHTML = lessonHtml(l, actions.TASK);
  wireLesson(root, l, actions);
  return true;
}

/** One lesson as HTML. Needs no DOM: tools/prerender.mjs writes it into the lesson pages. */
export function lessonHtml(l, TASK) {
  const at = LESSONS.indexOf(l);
  const prev = LESSONS[at - 1];
  const next = LESSONS[at + 1];
  const topic = TOPIC[l.topic];
  return `
    <article class="lesson page">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="#guide">Guide</a> <span aria-hidden="true">/</span> <span>${esc(topic.label)}</span></nav>
      <header class="lesson__head">
        <p class="lesson__ref"><span class="ref">${esc(l.ref)}</span>${l.dist ? ` <span class="tag">${esc(DIST.tag)}</span>` : ''}${l.topic === 'python' ? ' <span class="tag">Not in the exam</span>' : ''}${l.needs === 'finance' ? ' <span class="tag">Finance app</span>' : ''}</p>
        <h1>${esc(l.title)}</h1>
        <p class="lesson__why">${l.why}</p>
        <div class="lesson__go">
          <button type="button" class="btn btn--primary btn--big" data-act="show">Show me</button>
          <a class="btn" href="#lesson-${l.id}" data-act="practice">Practise (${l.practice.length})</a>
        </div>
        ${l.showMeNote ? `<p class="fine">${l.showMeNote}</p>` : ''}
      </header>

      <section>
        <h2>Steps</h2>
        <ol class="steps">${l.steps.map(stepHtml).join('')}</ol>
        ${l.note ? `<p class="note">${l.note}</p>` : ''}
      </section>

      ${l.scripts ? `<section>
        <h2>Scripts</h2>
        <p><button type="button" class="btn" data-act="install">Add the scripts to the calculator</button> <span class="fine" role="status" data-install></span></p>
        ${l.scripts.map(scriptHtml).join('')}
      </section>` : ''}

      <section class="example">
        <h2>Example</h2>
        <p class="example__q">${l.example.prompt}</p>
        <ol class="example__work">${l.example.working.map((w) => `<li>${w}</li>`).join('')}</ol>
        <p class="example__a"><span class="label">Answer</span> ${l.example.answer}</p>
      </section>

      <section class="traps">
        <h2>Traps</h2>
        <ul>${l.traps.map((t) => `<li>${t}</li>`).join('')}</ul>
      </section>

      <section>
        <h2>Practice</h2>
        <ul class="plist">${l.practice.map((pid) => {
          const t = TASK[pid];
          const ok = taskProgress(pid)?.status === 'correct';
          return `<li><span class="ref">${esc(t.ref)}</span> ${esc(plainPrompt(t.prompt))} ${ok ? '<span class="done">Solved</span>' : ''}</li>`;
        }).join('')}</ul>
        <p><a class="btn btn--primary" href="#lesson-${l.id}" data-act="practice">Practise these ${l.practice.length}</a></p>
      </section>

      <nav class="pager" aria-label="Lessons">
        ${prev ? `<a href="lessons/${prev.id}/" data-lesson="${prev.id}" rel="prev"><span>Previous</span>${esc(prev.title)}</a>` : '<span></span>'}
        ${next ? `<a href="lessons/${next.id}/" data-lesson="${next.id}" rel="next"><span>Next</span>${esc(next.title)}</a>` : '<span></span>'}
      </nav>
    </article>`;
}

function wireLesson(root, l, actions) {
  root.onclick = async (ev) => {
    const act = ev.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'show') actions.onShowMe?.(l);
    else if (act === 'practice') { ev.preventDefault(); actions.onPractice?.(l); }
    else if (act === 'install') {
      const out = $('[data-install]', root);
      const result = await actions.onInstall?.(l);
      if (!out) return;
      if (!result) out.textContent = 'The calculator did not load.';
      else if (result.added.length) out.textContent = `Added ${result.added.join(', ')}. Open the Python app: apps, 6.${result.kept.length ? ` Kept your own ${result.kept.join(', ')}.` : ''}`;
      else if (result.kept.length) out.textContent = `Kept your own version of ${result.kept.join(', ')}.`;
      else out.textContent = 'Already there. Open the Python app: apps, 6.';
    }
  };
}

/** First sentence of a prompt as plain text, for the short practice list. */
function plainPrompt(html) {
  const text = textOf(html.replace(/<(table|pre)[\s\S]*?<\/\1>/g, ' ')).replace(/\s+/g, ' ').trim();
  return text.length > 110 ? `${text.slice(0, 107).trimEnd()}…` : text;
}
