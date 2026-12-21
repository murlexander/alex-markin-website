// "Key finder": a one-page key reference, shown beside (or under) the calculator at #sim.

import { REFERENCE } from '../reference.js';
import { chipsHtml } from '../keys.js';
import { pref } from '../store.js';
import { esc } from '../html.js';

// Option + digit types nothing useful on a Mac, where F1–F5 are media keys.
const isMac = () => /Mac/.test(globalThis.navigator?.platform ?? '');

/** What the computer keyboard does (js/ui/keyboard.js). CSS shows it only with a mouse or trackpad. */
export function keyboardHtml(mac = isMac()) {
  const kbd = (...names) => names.map((n) => `<kbd>${esc(n)}</kbd>`).join(' ');
  const top = mac ? ['⌥1', '⌥5'] : ['F1', 'F5'];
  const rows = [
    ['Maths', `${kbd('sin(pi/6)', 'sqrt(5)', 'e^x', '5ncr2', '2ee5')}`, 'Type it as you would write it. Small e and i are the constants, capitals are variables, and ee is ×10 to a power.'],
    ['Screens', `${kbd('y=', 'graph', 'table', 'calc', 'window', 'stat', 'mode', 'quit')}`, 'Type the name on the key.'],
    ['Statistics', `${kbd('normalcdf', 'invnorm', 'binompdf', 'l1', 'y1')}`],
    ['enter, clear, del', kbd('Enter', 'Esc', 'Backspace')],
    ['(−) and −', kbd('-'), 'The calculator gets the right one. After an answer, type ans-3 to subtract from it.'],
    ['Top row, y= to graph', `${kbd(top[0])} to ${kbd(top[1])}`, 'With Shift: stat plot, tblset, format, calc, table.'],
    ['2nd', 'the key left of 1', 'Then the next key, like 2nd 0 for the catalog.'],
    ['solve (TVM and Solver)', kbd('Shift Enter')],
  ];
  return `
      <section class="refgroup typing" id="typing">
        <h2>On your keyboard</h2>
        <dl class="reflist">${rows.map(([what, how, note]) => `
          <div class="refrow"><dt>${what}</dt><dd><p class="typing__keys">${how}</p>${note ? `<p class="fine">${note}</p>` : ''}</dd></div>`).join('')}
        </dl>
      </section>`;
}

export function renderReference(root, { hasCalc }) {
  const hide = pref('hideDist', false);
  root.classList.remove('hide-dist');
  root.onclick = null;
  root.innerHTML = `
    <div class="page reference">
      <header>
        <h1>Key finder</h1>
        <p class="lede">The keys for each paper 2 job. ${hasCalc ? 'Try them on the calculator. It keeps your work for next time.' : 'The calculator did not load, so this page only lists the keys.'}</p>
      </header>
      ${hasCalc ? keyboardHtml() : ''}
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
