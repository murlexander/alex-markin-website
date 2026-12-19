// "Where is it?": a one-page key reference, shown beside (or under) the calculator at #sim.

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
        <h1>Where is it?</h1>
        <p class="lede">The keys for everything paper 2 asks of the calculator. ${hasCalc ? 'Try each one on the calculator; your work is kept between visits.' : 'The simulator could not be loaded, so this page shows the keys only.'}</p>
        ${hasCalc ? '<p class="fine">A keyboard works too: click the calculator, then type digits and operators; Enter, Backspace and the arrow keys do what you expect.</p>' : ''}
      </header>
      ${REFERENCE.filter((g) => !(hide && g.dist)).map((g) => `
        <section class="refgroup">
          <h2>${esc(g.title)}</h2>
          <dl class="reflist">${g.rows.map((r) => `
            <div class="refrow">
              <dt>${esc(r.what)}</dt>
              <dd>${chipsHtml(r.keys, { label: r.what })}${r.note ? `<p class="fine">${esc(r.note)}</p>` : ''}
                ${r.lesson ? `<a class="reflink" href="#lesson-${r.lesson}">Open lesson on ${esc(r.what)}</a>` : ''}</dd>
            </div>`).join('')}
          </dl>
        </section>`).join('')}
    </div>`;
}
