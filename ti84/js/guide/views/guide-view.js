// Guide: the contents page (#guide) and one lesson per page (#lesson-<id>).

import { LESSONS, LESSON, lessonsByTopic } from '../lessons.js';
export { LESSON };
import { TOPICS, TOPIC, DIST } from '../topics.js';
import { chipsHtml } from '../keys.js';
import { taskProgress, pref, setPref } from '../store.js';
import { esc, el, $ } from '../html.js';

const solved = (ids) => ids.filter((id) => taskProgress(id)?.status === 'correct').length;

const screenHtml = (text) => `<figure class="lcd"><figcaption>Screen</figcaption><pre>${esc(text)}</pre></figure>`;

const plain = (html) => String(html).replace(/<[^>]+>/g, ' ');

let query = '';                 // the lesson search, kept while the page is open

function lessonRow(l) {
  const done = solved(l.practice);
  const all = done === l.practice.length;
  const state = all ? 'All practice solved' : done ? `${done} of ${l.practice.length} practice tasks solved` : `${l.practice.length} practice tasks`;
  const find = `${l.title} ${l.ref} ${TOPIC[l.topic].label} ${plain(l.why)}`.toLowerCase();
  return `<li${l.dist ? ' data-dist' : ''} data-find="${esc(find)}">
    <a class="row" href="#lesson-${l.id}" title="${esc(state)}">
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

export function renderGuide(root) {
  const hide = pref('hideDist', false);
  root.innerHTML = `
    <div class="page page--wide">
      <header class="intro">
        <h1>${LESSONS.length} lessons, in syllabus order</h1>
        <p class="lede">Each lesson gives the keys, the screen you should see, a worked example and the traps. Show me plays the keys on the calculator.</p>
        <p class="intro__go">
          <a class="btn btn--primary" href="#lesson-exam-checklist">Start with the exam checklist</a>
          <a class="btn" href="#practice">Practise exam questions</a>
        </p>
      </header>
      <div class="controls">
        <label class="find"><span>Find a lesson</span><input type="search" id="find-lesson" value="${esc(query)}" placeholder="normalcdf, tangent, SL 4.9" autocomplete="off" spellcheck="false"></label>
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
      <p class="nomatch" role="status" hidden>No lesson matches. Try a command name such as intersect, or a syllabus point such as SL 5.5.</p>
      <section class="about">
        <h2>About this guide</h2>
        <p>Key sequences follow Texas Instruments' guidebook for the TI-84 Plus CE (OS 5.x) and were played on the simulator on this page. Exam rules follow the IB document "Use of calculators in examinations". Every worked example and practice answer is recomputed by an automated test.</p>
        <p>The simulator uses Classic entry. A real calculator in MathPrint shows templates for fractions, integrals, sums and logs; lessons give both key orders where they differ.</p>
        <p class="fine">Unofficial study aid; not affiliated with or endorsed by Texas Instruments or the International Baccalaureate.</p>
      </section>
    </div>`;
  root.classList.toggle('hide-dist', hide);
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
  const mp = s.mp ? `<details class="mp"><summary>In MathPrint (a calculator straight after a reset)</summary>${chipsHtml(s.mp, { label: 'MathPrint keys' })}<p class="fine">Fill each box of the template, moving on with ▶.</p></details>` : '';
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

/**
 * renderLesson(root, id, { onShowMe, onPractice, onInstall, hasCalc })
 * Returns false when the lesson id is unknown.
 */
export function renderLesson(root, id, actions) {
  const l = LESSON[id];
  if (!l) return false;
  const at = LESSONS.indexOf(l);
  const prev = LESSONS[at - 1];
  const next = LESSONS[at + 1];
  const topic = TOPIC[l.topic];
  root.classList.remove('hide-dist');
  root.innerHTML = `
    <article class="lesson page">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="#guide">Guide</a> <span aria-hidden="true">/</span> <span>${esc(topic.label)}</span></nav>
      <header class="lesson__head">
        <p class="lesson__ref"><span class="ref">${esc(l.ref)}</span>${l.dist ? ` <span class="tag">${esc(DIST.tag)}</span>` : ''}${l.topic === 'python' ? ' <span class="tag">Practice only</span>' : ''}${l.needs === 'finance' ? ' <span class="tag">Finance app</span>' : ''}</p>
        <h1>${esc(l.title)}</h1>
        <p class="lesson__why">${l.why}</p>
        <div class="lesson__go">
          <button type="button" class="btn btn--primary btn--big" data-act="show">Show me on the calculator</button>
          <a class="btn" href="#lesson-${l.id}" data-act="practice">Practise this (${l.practice.length})</a>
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
        <p><button type="button" class="btn" data-act="install">Put the scripts in the simulator</button> <span class="fine" role="status" data-install></span></p>
        ${l.scripts.map(scriptHtml).join('')}
      </section>` : ''}

      <section class="example">
        <h2>Worked example</h2>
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
          const t = actions.TASK[pid];
          const ok = taskProgress(pid)?.status === 'correct';
          return `<li><span class="ref">${esc(t.ref)}</span> ${esc(plainPrompt(t.prompt))} ${ok ? '<span class="done">Solved</span>' : ''}</li>`;
        }).join('')}</ul>
        <p><a class="btn btn--primary" href="#lesson-${l.id}" data-act="practice">Open these ${l.practice.length} tasks</a></p>
      </section>

      <nav class="pager" aria-label="Lessons">
        ${prev ? `<a href="#lesson-${prev.id}" rel="prev"><span>Previous</span>${esc(prev.title)}</a>` : '<span></span>'}
        ${next ? `<a href="#lesson-${next.id}" rel="next"><span>Next</span>${esc(next.title)}</a>` : '<span></span>'}
      </nav>
    </article>`;

  root.onclick = async (ev) => {
    const act = ev.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'show') actions.onShowMe?.(l);
    else if (act === 'practice') { ev.preventDefault(); actions.onPractice?.(l); }
    else if (act === 'install') {
      const out = $('[data-install]', root);
      const result = await actions.onInstall?.(l);
      if (!out) return;
      if (!result) out.textContent = 'The simulator is not loaded.';
      else if (result.added.length) out.textContent = `Added ${result.added.join(', ')}. Open the Python app: apps, 6.${result.kept.length ? ` Kept your own ${result.kept.join(', ')}.` : ''}`;
      else if (result.kept.length) out.textContent = `Kept your own version of ${result.kept.join(', ')}.`;
      else out.textContent = 'Already there. Open the Python app: apps, 6.';
    }
  };
  return true;
}

/** First sentence of a prompt as plain text, for the short practice list. */
function plainPrompt(html) {
  const text = el(`<div>${html.replace(/<(table|pre)[\s\S]*?<\/\1>/g, ' ')}</div>`).textContent.replace(/\s+/g, ' ').trim();
  return text.length > 110 ? `${text.slice(0, 107).trimEnd()}…` : text;
}
