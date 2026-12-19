// "Key finder": a one-page key reference, shown beside (or under) the calculator at #sim.

import { REFERENCE } from '../reference.js';
import { chipsHtml } from '../keys.js';
import { pref } from '../store.js';
import { esc } from '../html.js';

export function renderReference(root, { hasCalc }) {
  const hide = pref('hideDist', false);
  root.classList.remove('hide-dist');
  root.onclick = null;
  root.innerHTML = `
    <div class="page reference">
      <header>
        <h1>Key finder</h1>
        <p class="lede">The keys for each paper 2 job. ${hasCalc ? 'Try them on the calculator. It keeps your work for next time.' : 'The calculator did not load, so this page only lists the keys.'}</p>
        ${hasCalc ? '<p class="fine">You can type too. Click the calculator, then use the number keys, Enter, Backspace and the arrows.</p>' : ''}
      </header>
      ${REFERENCE.filter((g) => !(hide && g.dist)).map((g) => `
        <section class="refgroup">
          <h2>${esc(g.title)}</h2>
          <dl class="reflist">${g.rows.map((r) => `
            <div class="refrow">
              <dt>${esc(r.what)}</dt>
              <dd>${chipsHtml(r.keys, { label: r.what })}${r.note ? `<p class="fine">${esc(r.note)}</p>` : ''}
                ${r.lesson ? `<a class="reflink" href="#lesson-${r.lesson}">Open the lesson<span class="sr"> on ${esc(r.what)}</span></a>` : ''}</dd>
            </div>`).join('')}
          </dl>
        </section>`).join('')}
    </div>`;
}
