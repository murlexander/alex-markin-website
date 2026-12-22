// The computer keyboard. One rule for the person typing: type what you mean, or the name printed
// on the key. `sin(pi/6)`, `sqrt(5)`, `y=`, `graph` and `normalcdf` all work; Enter, Esc, Backspace
// and the arrows are the keys they look like.
//
// Everything ends in calc.press(), so the calculator behaves exactly as if the keys were clicked.
// Letters appear as they are typed; when they complete a word, the entry goes back to what it was
// before the word and the real keys are pressed instead. No DOM here: handle() takes anything
// shaped like a KeyboardEvent (runs in Node).

import { KEYS } from './keys.js'

const keys = text => text.split(' ')
const PROB = 'math right right right '
const LIST_MATH = '2nd stat right right '

/** Typed name → the keys it stands for. */
export const WORDS = Object.fromEntries(Object.entries({
  // functions and constants
  sin: 'sin', cos: 'cos', tan: 'tan',
  asin: '2nd sin', acos: '2nd cos', atan: '2nd tan', arcsin: '2nd sin', arccos: '2nd cos', arctan: '2nd tan',
  ln: 'ln', log: 'log', exp: '2nd ln', sqrt: '2nd sq', cbrt: 'math 4', abs: 'math right 1', round: 'math right 2',
  pi: '2nd pow', theta: 'alpha 3', ans: '2nd neg', sto: 'sto', ee: '2nd comma',
  frac: 'math 1', dec: 'math 2', nderiv: 'math 8', fnint: 'math 9', sigma: 'math 0',
  npr: PROB + '2', ncr: PROB + '3', min: LIST_MATH + '1', max: LIST_MATH + '2', mean: LIST_MATH + '3',
  median: LIST_MATH + '4', sum: LIST_MATH + '5', stddev: LIST_MATH + '7',
  normalpdf: '2nd vars 1', normalcdf: '2nd vars 2', invnorm: '2nd vars 3',
  binompdf: '2nd vars alpha math', binomcdf: '2nd vars alpha apps',
  // screens and menus
  window: 'window', zoom: 'zoom', trace: 'trace', graph: 'graph', table: '2nd graph', tblset: '2nd window',
  calc: '2nd trace', mode: 'mode', quit: '2nd mode', math: 'math', stat: 'stat', vars: 'vars', apps: 'apps',
  distr: '2nd vars', list: '2nd stat', solver: 'math alpha prgm', catalog: '2nd 0'
}).map(([word, ids]) => [word, keys(ids)]))

// Y1…Y9 and L1…L6, in either case
const NAMES = Object.fromEntries([
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ['y' + n, ['vars', 'right', '1', String(n)]]),
  ...[1, 2, 3, 4, 5, 6].map(n => ['l' + n, ['2nd', String(n)]])
])
const LONGEST = Math.max(...Object.keys(WORDS).map(w => w.length))

const LETTERS = Object.fromEntries(
  Object.values(KEYS).filter(key => key.alpha?.token && /^[A-Z]$/.test(key.alpha.token))
    .map(key => [key.alpha.token.toLowerCase(), key.id]))

// Characters other than letters and digits ('-' and '−' are worked out from the context).
const CHARS = Object.fromEntries(Object.entries({
  '+': 'add', '*': 'mul', '×': 'mul', '·': 'mul', '/': 'div', '÷': 'div', '^': 'pow', '(': 'lparen', ')': 'rparen',
  ',': 'comma', '.': 'dot', '=': 'enter', '{': '2nd lparen', '}': '2nd rparen', '[': '2nd mul', ']': '2nd sub',
  ':': 'alpha dot', '?': 'alpha neg', '"': 'alpha add', '!': PROB + '4',
  '≠': '2nd math 2', '>': '2nd math 3', '≥': '2nd math 4', '<': '2nd math 5', '≤': '2nd math 6',
  '²': 'sq', '³': 'math 3', '√': '2nd sq', 'π': '2nd pow', 'θ': 'alpha 3', '°': '2nd apps 1', '→': 'sto',
  '∑': 'math 0', 'Σ': 'math 0', '∫': 'math 9'
}).map(([ch, ids]) => [ch, keys(ids)]))

const NAMED = {
  Enter: ['enter'], Delete: ['del'], Escape: ['clear'], Insert: ['2nd', 'del'],
  ArrowUp: ['up'], ArrowDown: ['down'], ArrowLeft: ['left'], ArrowRight: ['right'],
  Home: ['2nd', 'left'], End: ['2nd', 'right']
}
const TOP_ROW = ['y=', 'window', 'zoom', 'trace', 'graph']
const SOLVES = new Set(['tvm', 'solver'])                 // screens where alpha enter is SOLVE
const APP_FIELDS = ['editing', 'sel', 'recall']           // what typing changes besides the edit line

const TEXT_FIELD = 'input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]'
const startsTyping = e =>
  !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9a-z.(+*√π-]$/i.test(e.key)

/**
 * May the calculator have a key pressed while the focus is elsewhere on the page? Yes, except in a
 * text field. tabbed: the focus was moved there with Tab. text: the app on the screen takes text.
 */
export function takesFromPage(e, { tabbed = false, text = false } = {}) {
  if (e.target?.closest?.(TEXT_FIELD)) return false
  // someone moving through the page with Tab needs Enter, Space and the arrows on what they reach
  if (tabbed && !startsTyping(e)) return false
  // Tab moves through the page; Space scrolls it, unless it is text for the app
  return e.key !== 'Tab' && (e.key !== ' ' || text)
}

export function createKeyboard(calc) {
  let typed = ''             // letters and digits just typed, which may become a word
  let before = []            // before[i]: the entry as it was before typed[i]
  let own = false            // our own presses, as opposed to a click or a demonstration
  let paren = false          // a function just brought its own "(": ignore a typed one
  let dead = false           // ^ came from a dead key; the next event may carry a leftover accent

  const forget = () => { typed = ''; before = [] }
  const off = calc.on('key', () => { if (!own) { forget(); paren = false } })

  function press(ids) {
    own = true
    try {
      for (const id of ids) { calc.press(id); calc.emit('typed', id) }
    } finally { own = false }
  }

  const unshift = () => Object.assign(calc, { shift: null, alock: false })

  /** Press keys that mean the same whatever 2nd or alpha is waiting. */
  function send(ids) {
    // a waiting 2nd or alpha belongs to a single key: 2nd then 1 is L₁, alpha then F1 is a menu
    const command = KEYS[ids[0]].token == null
    if (calc.shift === '2nd' ? ids.length > 1 : calc.shift && !(ids.length === 1 && command)) unshift()
    press(ids)
  }

  // ---- the entry before a word ----
  function snapshot() {
    const { app } = calc
    const ed = app.editor
    return {
      app, ed,
      line: ed && { tokens: ed.tokens.slice(), cursor: ed.cursor, insert: ed.insert, replaceOnType: ed.replaceOnType },
      fields: APP_FIELDS.filter(name => name in app).map(name => [name, app[name]]),
      y: Object.entries(calc.state.y).map(([n, { src, on }]) => [n, { src, on }])
    }
  }

  function restore({ app, ed, line, fields, y }) {
    if (calc.app !== app) return
    if (ed) Object.assign(ed, line, { tokens: line.tokens.slice() })
    for (const [name, value] of fields) app[name] = value
    for (const [n, saved] of y) Object.assign(calc.state.y[n], saved)
  }

  /** Replace the last `length` typed characters by the keys `ids`. */
  function replace(length, ids) {
    restore(before[typed.length - length])
    forget()
    unshift()
    press(ids)
    const ed = calc.app.editor
    paren = !!ed && (calc.app.id === 'distr-wizard' || !!ed.tokens[ed.cursor - 1]?.endsWith('('))
    return true
  }

  /** `ch` ends a word that is being typed: press the word's keys. */
  function completes(ch) {
    const text = typed + ch
    for (let n = Math.min(LONGEST, text.length); n > 1; n--) {
      const tail = text.slice(-n)
      const ids = Object.hasOwn(WORDS, tail) ? WORDS[tail] : NAMES[tail.toLowerCase()]
      if (ids) return replace(n - 1, ids)
    }
    return false
  }

  // ---- letters, digits, minus ----
  function letter(ch) {
    const lower = ch.toLowerCase()
    const { app } = calc
    // menus, the catalog and Python use letters to pick a line; a list name is only letters
    if (app.isMenu || app.keyboard || app.naming || calc.shift === 'alpha') {
      forget()
      press(calc.shift === 'alpha' ? [LETTERS[lower]] : (unshift(), ['alpha', LETTERS[lower]]))
      return
    }
    unshift()
    if (completes(ch)) return
    before.push(snapshot())
    typed += ch
    // lowercase e and i are the constants, uppercase the variables; x is the X,T,θ,n key
    press(lower === 'x' ? ['xtn'] : ch === 'e' ? ['2nd', 'div'] : ch === 'i' ? ['2nd', 'dot'] : ['alpha', LETTERS[lower]])
  }

  function digit(ch) {
    if (calc.shift === '2nd') { forget(); press([ch]); return }
    if (typed && completes(ch)) return
    if (/[\d.]e$/.test(typed)) replace(1, ['2nd', 'comma'])      // 2e5
    else if (typed) { before.push(null); typed += ch } else { before = [null]; typed = ch }
    send([ch])
  }

  /** One minus key for two on the calculator: (−) where a value starts, − after a value. */
  function minus() {
    if (calc.shift === '2nd') return 'sub'
    const { app } = calc
    const ed = app.editor
    if (!ed || ed.replaceOnType || app.editing === false || !ed.cursor) return 'neg'
    return /[-+*/^(,{[=≠<>≤≥→ᴇ⁻: ]$/.test(ed.tokens[ed.cursor - 1]) ? 'neg' : 'sub'
  }

  /** Backspace takes the character before the cursor (the calculator's DEL takes the one under it). */
  function backspace() {
    const { app } = calc
    const ed = app.editor
    typed = typed.slice(0, -1)
    before.length = typed.length
    if (!ed || app.editing === false && !ed.replaceOnType || ed.cursor >= ed.length) return send(['del'])
    if (ed.replaceOnType) return send(['clear'])
    if (ed.cursor > 0) send(['left', 'del'])
  }

  /** Characters and named keys that are not letters or digits → key ids, [] to ignore, null if unused. */
  function lookup(e, key) {
    const { app } = calc
    const alt = e.altKey && !e.ctrlKey && !e.getModifierState?.('AltGraph')
    if (e.code === 'NumpadDecimal') return ['dot']                 // a comma on many layouts
    if (key === '-' || key === '−') return [minus()]
    if (key === '=' && typed.toLowerCase() === 'y' && (app.id !== 'home' || !before[0].line.tokens.length)) return ['y=']
    if (Object.hasOwn(CHARS, key)) return CHARS[key]
    // the top row: F1…F5, or Option/Alt 1…5 where the F keys are media keys. Shift is 2nd.
    const top = alt ? /^Digit([1-5])$/.exec(e.code) : /^F([1-5])$/.exec(key)
    if (top) return [...(e.shiftKey ? ['2nd'] : []), TOP_ROW[top[1] - 1]]
    if (e.altKey || e.ctrlKey) return null
    if (key === ' ') return []
    if (key === 'Enter' && e.shiftKey && SOLVES.has(app.id)) return ['alpha', 'enter']
    if (Object.hasOwn(NAMED, key)) return NAMED[key]
    if (app.isMenu && key === 'PageUp') return ['alpha', 'up']
    if (app.isMenu && key === 'PageDown') return ['alpha', 'down']
    // the key left of 1, whatever its label on this layout
    if (/^(Backquote|IntlBackslash)$/.test(e.code) && /^[`~§½±$]$/.test(key)) return e.repeat ? [] : ['2nd']
    return null
  }

  /** Use a keydown. Returns true when the calculator took it. */
  function handle(e) {
    let { key } = e
    if (e.metaKey || (e.ctrlKey && !e.altKey)) return false        // browser shortcuts; AltGr is Ctrl+Alt
    if (/^(Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/.test(key)) return false
    if (dead) {                                                    // ^ then 2 can arrive as "²", ^ then a as "â"
      if (key === ' ' || key === '^' || key === 'Dead') { dead = false; return true }
      const plain = key.normalize('NFKD').replace(/\p{M}/gu, '').replace(/^\^(?=.)/, '')
      if (plain.length === 1) key = plain
      dead = false
    } else if (key === 'Dead' && !e.altKey) { dead = true; key = '^' }     // Danish, German, French … layouts

    if (calc.off) {
      if (key.length > 1 && key !== 'Enter' && key !== 'Escape') return false
      calc.stop()
      press(['on'])
      return true
    }

    const opened = paren
    paren = false
    if (!e.altKey && !e.ctrlKey && /^[a-z]$/i.test(key)) {
      calc.stop()
      letter(e.getModifierState?.('CapsLock') ? (e.shiftKey ? key.toUpperCase() : key.toLowerCase()) : key)
      return true
    }
    if (!e.altKey && !e.ctrlKey && /^\d$/.test(key)) { calc.stop(); digit(key); return true }
    if (key === 'Backspace' && !e.altKey && !e.ctrlKey) { calc.stop(); backspace(); return true }
    if (key === '(' && opened) return true

    const ids = lookup(e, key)
    if (!ids) return false
    calc.stop()
    if (ids[0] === 'y=' && key === '=') return replace(1, ids)
    forget()
    if (ids[0] === '2nd' && ids.length === 1) press(ids)
    else if (ids.length) send(ids)
    const ed = calc.app.editor
    if (key === '√' || key === '∫' || key === '∑' || key === 'Σ') paren = !!ed
    return true
  }

  return { handle, destroy: off }
}
