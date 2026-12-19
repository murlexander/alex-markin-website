// Screen pieces of the Python app: the 32×11 text grid, its own status bar, and the modal
// screens (menus, prompts, the character palette). A modal has key(ev) and render(s); it closes
// by setting app.modal.

import { COLORS, W, STATUS_H } from '../ui/screen.js'
import { KEYS } from '../ui/keys.js'
import { TextBuf } from './textbuf.js'

export const FONT = 'medium'
export const CW = 10, CH = 17, COLS = 32, ROWS = 11, TOP = STATUS_H
const SOFT = ['y=', 'window', 'zoom', 'trace', 'graph']
const SHORTCUTS = '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Text on the Python app's grid (medium font, 32 columns × 11 rows below the status bar). */
export const put = (s, col, row, str, opts = {}) => s.textPx(col * CW, TOP + row * CH, str, { font: FONT, ...opts })

/** 1…5 when the event is a soft key (y= … graph, also with alpha held), else 0. */
export const softKey = ev => (ev.shift === '2nd' ? 0 : SOFT.indexOf(ev.id) + 1)

/** The letter an alpha key carries (A–Z), or null. */
export const alphaLetter = ev => {
  const t = ev.shift === 'alpha' ? KEYS[ev.id]?.alpha?.token : null
  return t && /^[A-Z]$/.test(t) ? t : null
}

/** The app's own status bar: title, a second line, battery, and the 2nd / alpha indicator. */
export function statusBar(calc, s, title, sub, lower) {
  s.fillRect(0, 0, W, STATUS_H, COLORS.STATUS)
  const white = { font: 'small', color: COLORS.WHITE, status: true }
  s.textPx(4, 1, title, white)
  if (sub) s.textPx(4, 15, String(sub).slice(0, 30), white)
  s.strokeRect(294, 4, 20, 9, COLORS.WHITE)
  s.fillRect(314, 6, 2, 5, COLORS.WHITE)
  s.fillRect(296, 6, 13, 5, '#7ddc6f')
  const letter = lower ? 'a' : 'A'
  const mark = calc.shift === '2nd' ? ['2nd', '#4ba3e3'] : calc.alock ? [letter + '-LOCK', '#5cb85c']
    : calc.shift === 'alpha' ? [letter, '#5cb85c'] : null
  if (mark) s.textPx(316, 15, mark[0], { ...white, align: 'right', color: mark[1], inverse: true, bg: '#101010' })
}

/** A blinking insertion bar before column `col` of grid row `row`. */
export function caret(calc, s, col, row) {
  if (calc.blinkOn) s.fillRect(Math.min(col * CW, W - 2), TOP + row * CH + 1, 2, CH - 2, COLORS.CURSOR)
}

const wrapIndex = (i, n) => (n ? (i + n) % n : 0)

/**
 * A tabbed menu in the Python app's font. def: { tabs: [{ name, items }], cursor? }.
 * item: { label, text } pastes text; { menu } opens a submenu; { run(app) }; { na } is greyed.
 * items may be a function of the app. `cursor` menus (the catalog) have no numbers: an alpha
 * letter jumps to the first entry that starts with it.
 */
export class PyMenu {
  constructor(app, def, tab = 0, index = 0) {
    this.app = app
    this.def = def
    this.tab = Math.max(0, Math.min(tab, def.tabs.length - 1))
    this.index = index
    this.top = 0
    this.parent = app.modal instanceof PyMenu ? app.modal : null
  }

  items() {
    const items = this.def.tabs[this.tab].items
    return typeof items === 'function' ? items(this.app) : items
  }

  key(ev) {
    const items = this.items()
    const n = items.length
    switch (ev.cmd) {
      case 'up': this.index = wrapIndex(this.index - 1, n); return
      case 'down': this.index = wrapIndex(this.index + 1, n); return
      case 'alpha+up': this.index = Math.max(0, this.index - (ROWS - 1)); return
      case 'alpha+down': this.index = Math.max(0, Math.min(n - 1, this.index + ROWS - 1)); return
      case 'left': case 'right':
        this.tab = wrapIndex(this.tab + (ev.cmd === 'left' ? -1 : 1), this.def.tabs.length)
        this.index = this.top = 0
        return
      case 'clear': this.app.modal = this.parent; return
      case 'enter': return this.pick(items[this.index])
    }
    if (softKey(ev) === 5) { this.app.modal = null; return }
    const letter = alphaLetter(ev)
    if (this.def.cursor) {
      const hit = letter ? items.findIndex(it => it.label.replace(/^\./, '').toUpperCase().startsWith(letter)) : -1
      if (hit >= 0) this.index = this.top = hit
      return
    }
    const char = !ev.shift && /^\d$/.test(ev.id) ? ev.id : letter
    const hit = char ? SHORTCUTS.indexOf(char) : -1
    if (hit >= 0 && hit < n) {
      this.index = hit
      this.pick(items[hit])
    }
  }

  pick(item) {
    if (!item || item.na) return
    if (item.menu) { this.app.modal = new PyMenu(this.app, item.menu); return }
    this.app.modal = null
    if (item.run) item.run(this.app)
    else this.app.paste(item.text)
  }

  render(s) {
    s.clear()
    const items = this.items()
    const rows = ROWS - 1
    this.index = Math.max(0, Math.min(this.index, items.length - 1))
    if (this.index < this.top) this.top = this.index
    if (this.index >= this.top + rows) this.top = this.index - rows + 1
    // tab names; scroll them when they do not all fit
    const starts = []
    let width = 0
    for (const tab of this.def.tabs) { starts.push(width); width += tab.name.length + 1 }
    const shift = Math.max(0, starts[this.tab] + this.def.tabs[this.tab].name.length - COLS)
    this.def.tabs.forEach((tab, i) => {
      const col = starts[i] - shift
      if (col >= 0 && col + tab.name.length <= COLS) put(s, col, 0, tab.name, { inverse: i === this.tab })
    })
    for (let r = 0; r < rows && this.top + r < items.length; r++) {
      const i = this.top + r
      const item = items[i]
      const more = r === 0 && this.top > 0 ? '↑' : r === rows - 1 && i < items.length - 1 ? '↓' : ':'
      const lead = this.def.cursor ? (i === this.index ? '►' : ' ') : (SHORTCUTS[i] ?? ' ') + more
      put(s, 0, r + 1, lead, { inverse: !this.def.cursor && i === this.index })
      put(s, lead.length, r + 1, item.label.slice(0, COLS - lead.length), { color: item.na ? COLORS.GRAY : COLORS.BLACK })
    }
    s.softKeys(['', '', '', '', 'Esc'])
  }
}

/**
 * A one-line question. opts: { title, lines?, label?, value?, upper?, max?, onOk(text) }.
 * Without `label` it is a plain confirmation. onOk returns an error message to stay open.
 * [Esc] is y=, [Ok] is graph or enter.
 */
export class Prompt {
  constructor(app, opts) {
    this.app = app
    this.opts = opts
    this.buf = opts.label == null ? null : new TextBuf(opts.value ?? '').end()
    this.error = ''
    if (opts.upper) Object.assign(app.calc, { shift: 'alpha', alock: true })   // names are typed in A-LOCK
  }

  close() {
    if (this.opts.upper) Object.assign(this.app.calc, { shift: null, alock: false })
    this.app.modal = null
  }

  insert(text) {
    if (!this.buf) return
    const room = (this.opts.max ?? COLS) - this.buf.line.length
    const t = this.opts.upper ? text.toUpperCase() : text
    if (room > 0) this.buf.insert(t.replace(/\n.*/s, '').slice(0, room))
    this.error = ''
  }

  ok() {
    this.error = this.opts.onOk(this.buf ? this.buf.text() : true) || ''
    if (!this.error) this.close()
  }

  key(ev) {
    const soft = softKey(ev)
    if (soft === 1) return this.close()
    if (soft === 5 || ev.cmd === 'enter') return this.ok()
    if (soft) return
    const b = this.buf
    switch (ev.cmd) {
      case 'clear': if (!b || b.isEmpty) this.close(); else { b.set(''); this.error = '' } return
      case 'del': b?.backspace(); this.error = ''; return
      case 'left': b?.left(); return
      case 'right': b?.right(); return
    }
    const text = this.app.charOf(ev)
    if (text != null) this.insert(text.replace('‸', ''))
  }

  render(s) {
    const { title, lines = [], label } = this.opts
    s.clear()
    put(s, 0, 0, title, { inverse: true })
    lines.forEach((line, i) => put(s, 0, 2 + i, line))
    const row = 2 + lines.length + (lines.length ? 1 : 0)
    if (this.buf) {
      put(s, 0, row, label + this.buf.text())
      caret(this.app.calc, s, label.length + this.buf.col, row)
    }
    if (this.error) put(s, 0, row + 2, this.error, { color: COLORS.RED })
    s.softKeys(['Esc', '', '', '', 'Ok'])
  }
}

/** [a A #] character palette: arrows move, enter types the character, clear or [Esc] closes. */
export class Palette {
  constructor(app, rows) {
    this.app = app
    this.rows = rows
    this.r = 0
    this.c = 0
  }

  key(ev) {
    const soft = softKey(ev)
    if (ev.cmd === 'clear' || soft === 5) { this.app.modal = null; return }
    if (soft === 2) { this.app.modal = null; return }
    const n = this.rows.length
    switch (ev.id) {
      case 'up': this.r = wrapIndex(this.r - 1, n); break
      case 'down': this.r = wrapIndex(this.r + 1, n); break
      case 'left': this.c = wrapIndex(this.c - 1, this.rows[this.r].length); break
      case 'right': this.c = wrapIndex(this.c + 1, this.rows[this.r].length); break
      case 'enter': this.app.paste(this.rows[this.r][this.c]); break
    }
    this.c = Math.min(this.c, this.rows[this.r].length - 1)
  }

  render(s) {
    s.clear()
    put(s, 0, 0, 'CHARACTERS', { inverse: true })
    put(s, 11, 0, 'enter types, clear ends', { font: 'small', color: COLORS.DARKGRAY })
    const cell = W / 16
    this.rows.forEach((row, r) => [...row].forEach((ch, c) => {
      const on = r === this.r && c === this.c
      const x = c * cell, y = TOP + (r + 2) * CH
      if (on) s.fillRect(x, y, cell, CH, COLORS.BLACK)
      s.textPx(x + (cell - CW) / 2, y, ch === ' ' ? '␣' : ch, { font: FONT, color: on ? COLORS.WHITE : COLORS.BLACK })
    }))
    const line = this.app.targetLine()
    if (line != null) put(s, 0, 9, line.slice(-COLS), { color: COLORS.DARKGRAY })
    s.softKeys(['', 'a A #', '', '', 'Esc'])
  }
}
