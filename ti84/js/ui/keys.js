// Key table: the single source of truth for key ids, face labels, the token each key types and
// the 2nd / alpha functions. Pure data + resolution logic (runs in Node).

const k = (id, label, token, second, alpha, cls = 'fn') => ({ id, label, token, second, alpha, cls })
const S = (label, token) => ({ label, token })   // a 2nd / alpha function: face label + token (or none)

// Rows as on the keypad. `null` leaves a grid cell empty (the arrow pad takes the place).
export const LAYOUT = [
  [
    k('y=', 'y=', null, S('stat plot'), S('f1'), 'top'),
    k('window', 'window', null, S('tblset'), S('f2'), 'top'),
    k('zoom', 'zoom', null, S('format'), S('f3'), 'top'),
    k('trace', 'trace', null, S('calc'), S('f4'), 'top'),
    k('graph', 'graph', null, S('table'), S('f5'), 'top')
  ],
  [
    k('2nd', '2nd', null, null, null, 'second'),
    k('mode', 'mode', null, S('quit')),
    k('del', 'del', null, S('ins')),
    'arrows', null
  ],
  [
    k('alpha', 'alpha', null, S('A-lock'), null, 'alpha'),
    k('xtn', 'X,T,θ,n', 'X', S('link')),
    k('stat', 'stat', null, S('list')),
    null, null
  ],
  [
    k('math', 'math', null, S('test'), S('A', 'A')),
    k('apps', 'apps', null, S('angle'), S('B', 'B')),
    k('prgm', 'prgm', null, S('draw'), S('C', 'C')),
    k('vars', 'vars', null, S('distr')),
    k('clear', 'clear', null)
  ],
  [
    k('inv', 'x⁻¹', '⁻¹', S('matrix'), S('D', 'D')),
    k('sin', 'sin', 'sin(', S('sin⁻¹', 'sin⁻¹('), S('E', 'E')),
    k('cos', 'cos', 'cos(', S('cos⁻¹', 'cos⁻¹('), S('F', 'F')),
    k('tan', 'tan', 'tan(', S('tan⁻¹', 'tan⁻¹('), S('G', 'G')),
    k('pow', '^', '^', S('π', 'π'), S('H', 'H'))
  ],
  [
    k('sq', 'x²', '²', S('√', '√('), S('I', 'I')),
    k('comma', ',', ',', S('EE', 'ᴇ'), S('J', 'J')),
    k('lparen', '(', '(', S('{', '{'), S('K', 'K')),
    k('rparen', ')', ')', S('}', '}'), S('L', 'L')),
    k('div', '÷', '/', S('e', 'ℯ'), S('M', 'M'), 'op')
  ],
  [
    k('log', 'log', 'log(', S('10ˣ', '10^('), S('N', 'N')),
    k('7', '7', '7', S('u', 'u'), S('O', 'O'), 'num'),
    k('8', '8', '8', S('v', 'v'), S('P', 'P'), 'num'),
    k('9', '9', '9', S('w', 'w'), S('Q', 'Q'), 'num'),
    k('mul', '×', '*', S('[', '['), S('R', 'R'), 'op')
  ],
  [
    k('ln', 'ln', 'ln(', S('eˣ', 'ℯ^('), S('S', 'S')),
    k('4', '4', '4', S('L4', 'L₄'), S('T', 'T'), 'num'),
    k('5', '5', '5', S('L5', 'L₅'), S('U', 'U'), 'num'),
    k('6', '6', '6', S('L6', 'L₆'), S('V', 'V'), 'num'),
    k('sub', '−', '-', S(']', ']'), S('W', 'W'), 'op')
  ],
  [
    k('sto', 'sto→', '→', S('rcl'), S('X', 'X')),
    k('1', '1', '1', S('L1', 'L₁'), S('Y', 'Y'), 'num'),
    k('2', '2', '2', S('L2', 'L₂'), S('Z', 'Z'), 'num'),
    k('3', '3', '3', S('L3', 'L₃'), S('θ', 'θ'), 'num'),
    k('add', '+', '+', S('mem'), S('"', '"'), 'op')
  ],
  [
    k('on', 'on', null, S('off')),
    k('0', '0', '0', S('catalog'), S('␣', ' '), 'num'),
    k('dot', '.', '.', S('i', 'i'), S(':', ':'), 'num'),
    k('neg', '(−)', '⁻', S('ans', 'Ans'), S('?', '?'), 'num'),
    k('enter', 'enter', null, S('entry'), S('solve'), 'enter')
  ]
]

export const ARROWS = ['up', 'left', 'right', 'down'].map(id => k(id, { up: '▲', down: '▼', left: '◀', right: '▶' }[id], null, null, null, 'arrow'))

export const KEYS = Object.fromEntries(
  [...LAYOUT.flat().filter(c => c && typeof c === 'object'), ...ARROWS].map(key => [key.id, key]))

export const KEY_IDS = Object.keys(KEYS)

// The X,T,θ,n key follows the graph mode.
const XTN = { FUNCTION: 'X', PARAMETRIC: 'T', POLAR: 'θ', SEQ: 'n' }

/**
 * Turn a key id plus the pending modifier into a key event.
 * `shift` is null | '2nd' | 'alpha'. Returns { id, shift, cmd, token } where token is the text
 * the key types (or null when the key is a command).
 */
export function resolveKey(id, shift, mode) {
  const key = KEYS[id]
  if (!key) return null
  const arrow = key.cls === 'arrow'
  if (shift === 'alpha' && !key.alpha && !arrow) shift = null     // no alpha function: plain key
  const fn = shift === '2nd' ? key.second : shift === 'alpha' ? key.alpha : null
  let token = shift ? fn?.token ?? null : key.token
  if (id === 'xtn' && !shift) token = XTN[mode?.graph] ?? 'X'
  return { id, shift, cmd: shift ? `${shift}+${id}` : id, token }
}

/**
 * Modifier state machine. `mods` is { shift, alock }. Returns the next mods when `id` is a
 * modifier key, or null when it is an ordinary key.
 */
export function nextMods(id, { shift, alock }) {
  if (id === '2nd') return { shift: shift === '2nd' ? (alock ? 'alpha' : null) : '2nd', alock }
  if (id === 'alpha') {
    if (shift === '2nd') return { shift: 'alpha', alock: true }      // 2nd alpha = A-LOCK
    if (shift === 'alpha') return { shift: null, alock: false }
    return { shift: 'alpha', alock: false }
  }
  return null
}

/** Modifiers after an ordinary key was pressed. */
export function modsAfterKey({ alock }) {
  return { shift: alock ? 'alpha' : null, alock }
}

// Physical keyboard → key id sequences.
const LETTER_KEYS = Object.fromEntries(
  Object.values(KEYS).filter(key => key.alpha?.token && /^[A-Zθ]$/.test(key.alpha.token))
    .map(key => [key.alpha.token.toLowerCase(), key.id]))

const DIRECT = {
  Enter: ['enter'], Backspace: ['del'], Delete: ['del'], Escape: ['clear'],
  ArrowUp: ['up'], ArrowDown: ['down'], ArrowLeft: ['left'], ArrowRight: ['right'],
  Home: ['2nd', 'left'], End: ['2nd', 'right'], Insert: ['2nd', 'del'],
  '+': ['add'], '-': ['sub'], '*': ['mul'], '/': ['div'], '^': ['pow'], '(': ['lparen'], ')': ['rparen'],
  ',': ['comma'], '.': ['dot'], '{': ['2nd', 'lparen'], '}': ['2nd', 'rparen'], '[': ['2nd', 'mul'],
  ']': ['2nd', 'sub'], ' ': ['alpha', '0'], ':': ['alpha', 'dot'], '?': ['alpha', 'neg'],
  '"': ['alpha', 'add'], '=': ['enter'], F1: ['y='], F2: ['window'], F3: ['zoom'], F4: ['trace'], F5: ['graph']
}

/** Map a keyboard event's `key` to the key ids to press; `mods` avoids a double alpha. */
export function keyboardToIds(key, mods = {}) {
  if (/^[0-9]$/.test(key)) return [key]
  if (DIRECT[key]) return DIRECT[key]
  const lower = key.length === 1 ? key.toLowerCase() : ''
  if (lower === 'x' && mods.shift !== 'alpha') return ['xtn']
  if (LETTER_KEYS[lower]) return mods.shift === 'alpha' ? [LETTER_KEYS[lower]] : ['alpha', LETTER_KEYS[lower]]
  return null
}
