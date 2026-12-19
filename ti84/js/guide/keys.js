// Key ids and face labels for the guide's key chips. The ids are the ones in docs/SPEC.md
// ("Key ids"); the simulator's own table is js/ui/keys.js. A test keeps the three in step.

const key = (id, label, second = null, alpha = null, kind = 'fn') => ({ id, label, second, alpha, kind });

export const KEY_LIST = [
  key('y=', 'y=', 'stat plot', 'f1', 'top'),
  key('window', 'window', 'tblset', 'f2', 'top'),
  key('zoom', 'zoom', 'format', 'f3', 'top'),
  key('trace', 'trace', 'calc', 'f4', 'top'),
  key('graph', 'graph', 'table', 'f5', 'top'),
  key('2nd', '2nd', null, null, 'second'),
  key('mode', 'mode', 'quit'),
  key('del', 'del', 'ins'),
  key('up', '▲', null, null, 'arrow'),
  key('down', '▼', null, null, 'arrow'),
  key('left', '◀', null, null, 'arrow'),
  key('right', '▶', null, null, 'arrow'),
  key('alpha', 'alpha', 'A-lock', null, 'alpha'),
  key('xtn', 'X,T,θ,n', 'link'),
  key('stat', 'stat', 'list'),
  key('math', 'math', 'test', 'A'),
  key('apps', 'apps', 'angle', 'B'),
  key('prgm', 'prgm', 'draw', 'C'),
  key('vars', 'vars', 'distr'),
  key('clear', 'clear'),
  key('inv', 'x⁻¹', 'matrix', 'D'),
  key('sin', 'sin', 'sin⁻¹', 'E'),
  key('cos', 'cos', 'cos⁻¹', 'F'),
  key('tan', 'tan', 'tan⁻¹', 'G'),
  key('pow', '^', 'π', 'H'),
  key('sq', 'x²', '√', 'I'),
  key('comma', ',', 'EE', 'J'),
  key('lparen', '(', '{', 'K'),
  key('rparen', ')', '}', 'L'),
  key('div', '÷', 'e', 'M', 'op'),
  key('log', 'log', '10ˣ', 'N'),
  key('7', '7', 'u', 'O', 'num'),
  key('8', '8', 'v', 'P', 'num'),
  key('9', '9', 'w', 'Q', 'num'),
  key('mul', '×', '[', 'R', 'op'),
  key('ln', 'ln', 'eˣ', 'S'),
  key('4', '4', 'L4', 'T', 'num'),
  key('5', '5', 'L5', 'U', 'num'),
  key('6', '6', 'L6', 'V', 'num'),
  key('sub', '−', ']', 'W', 'op'),
  key('sto', 'sto→', 'rcl', 'X'),
  key('1', '1', 'L1', 'Y', 'num'),
  key('2', '2', 'L2', 'Z', 'num'),
  key('3', '3', 'L3', 'θ', 'num'),
  key('add', '+', 'mem', '"', 'op'),
  key('on', 'on', 'off'),
  key('0', '0', 'catalog', '␣', 'num'),
  key('dot', '.', 'i', ':', 'num'),
  key('neg', '(−)', 'ans', '?', 'num'),
  key('enter', 'enter', 'entry', 'solve', 'enter'),
];

export const KEYS = Object.fromEntries(KEY_LIST.map((k) => [k.id, k]));
export const KEY_IDS = KEY_LIST.map((k) => k.id);

/**
 * Turn a flat list of key ids into display items: the 2nd / alpha prefix stays its own chip and
 * the key after it shows the function it types; runs of the same key collapse to "×n".
 * Each item keeps `at`, the index of its first press in the flat list (used to highlight
 * the chip while the simulator plays).
 */
export function chipItems(ids) {
  const items = [];
  let shift = null;
  ids.forEach((id, at) => {
    const k = KEYS[id];
    if (!k) { items.push({ id, at, label: id, kind: 'unknown', count: 1 }); return; }
    if (id === '2nd' || id === 'alpha') {
      items.push({ id, at, label: k.label, kind: k.kind, count: 1 });
      shift = shift === id ? null : id;
      return;
    }
    const fn = shift === '2nd' ? k.second : shift === 'alpha' ? k.alpha : null;
    const item = { id, at, label: k.label, kind: k.kind, count: 1, shift: fn ? shift : null, fn };
    const last = items[items.length - 1];
    if (!fn && last && last.id === id && !last.shift && last.kind === k.kind && id !== '2nd' && id !== 'alpha'
      && (k.kind === 'arrow' || id === 'enter')) {
      last.count += 1;
    } else {
      items.push(item);
    }
    shift = null;
  });
  return items;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** HTML for a key sequence. Chips carry data-at / data-count so a player can light them up. */
export function chipsHtml(ids, { label = 'Key sequence' } = {}) {
  const parts = chipItems(ids).map((it) => {
    const cls = `key key--${it.kind}${it.shift ? ` key--as-${it.shift}` : ''}`;
    const face = it.shift
      ? `<span class="key__fn">${esc(it.fn)}</span><span class="key__base">${esc(it.label)}</span>`
      : `<span class="key__face">${esc(it.label)}</span>`;
    const times = it.count > 1 ? `<span class="key__times">×${it.count}</span>` : '';
    const name = it.shift ? `${it.fn} (${it.shift} ${it.label})` : it.label;
    return `<span class="${cls}" data-at="${it.at}" data-count="${it.count}" title="${esc(name)}">${face}</span>${times}`;
  });
  return `<span class="keys" role="img" aria-label="${esc(label)}: ${esc(spoken(ids))}">${parts.join('')}</span>`;
}

/** Plain-text reading of a sequence, e.g. "2nd trace (calc), 2". */
export function spoken(ids) {
  return chipItems(ids).map((it) => {
    const base = it.shift ? `${it.label} (${it.fn})` : it.label;
    return it.count > 1 ? `${base} ×${it.count}` : base;
  }).join(', ');
}
