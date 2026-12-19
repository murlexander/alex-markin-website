// Home screen: history above, the entry line below it, newest at the bottom.

import { EditLine } from '../editline.js'
import { cells } from '../font.js'
import { TEXT } from '../screen.js'
import { runLine } from '../commands.js'

// Starting a line with one of these works on the previous answer.
const NEEDS_ANS = new Set(['+', '-', '*', '/', '^', '²', '³', '⁻¹', '!', '→', ' nPr ', ' nCr ', '►Frac', '►Dec',
  '►F◄►D', '►n/d◄►Un/d', '►DMS', 'ˣ√'])
const MAX_HISTORY = 30

const wrap = text => {
  const cs = cells(text)
  const rows = []
  for (let i = 0; i < cs.length || !rows.length; i += TEXT.cols) rows.push(cs.slice(i, i + TEXT.cols).join(''))
  return rows
}

export default calc => ({
  id: 'home',
  editor: new EditLine(),
  sel: null,          // index into items() while browsing history with ↑
  recall: 0,          // how far back 2nd ENTRY has gone
  hidden: 0,          // history entries scrolled away by CLEAR on an empty line

  enter(calc, params = {}) {
    this.sel = null
    this.recall = 0
    if (params.text != null) {
      this.editor.set(params.text)
      if (params.pos != null) this.editor.seek(params.pos)
    }
  },

  history() { return calc.state.history.slice(Math.min(this.hidden, calc.state.history.length)) },

  /** Selectable things in history order: each input, then its output if it has one. */
  items() {
    return this.history().flatMap(h => [{ text: h.input, right: false },
      ...(h.output ? [{ text: h.output, right: true }] : [])])
  },

  type(calc, token) {
    this.sel = null
    this.recall = 0
    if (this.editor.isEmpty && NEEDS_ANS.has(token)) this.editor.type('Ans')
    this.editor.type(token)
  },

  push(entry) {
    const h = calc.state.history
    h.push(entry)
    if (h.length > MAX_HISTORY) {
      this.hidden = Math.max(0, this.hidden - (h.length - MAX_HISTORY))
      h.splice(0, h.length - MAX_HISTORY)
    }
  },

  run() {
    const input = this.editor.text() || calc.state.history.at(-1)?.input
    if (!input) return
    const res = runLine(calc, input)
    this.recall = 0
    if (res.command === 'Clear Entries') { this.hidden = 0; this.editor.clear(); return }
    if (!res.ok) {
      const home = this
      return calc.error(res.error, {
        quit() { home.push({ input, output: '', error: res.error }); home.editor.clear() },
        goto() { home.editor.set(input).seek(res.pos ?? 0) }
      })
    }
    this.push({ input, output: res.text })
    this.editor.clear()
  },

  key(calc, ev) {
    if (this.sel != null) {
      const items = this.items()
      const sel = this.sel
      this.sel = null
      switch (ev.cmd) {
        case 'up': this.sel = Math.max(0, sel - 1); return true
        case 'down': this.sel = sel + 1 < items.length ? sel + 1 : null; return true
        case 'enter': for (const t of new EditLine(items[sel].text).tokens) this.editor.type(t); return true
        case 'clear': return true
      }
    }
    switch (ev.cmd) {
      case 'enter': this.run(); return true
      case '2nd+enter': {
        const h = calc.state.history
        if (!h.length) return true
        this.recall = this.recall % h.length + 1
        this.editor.set(h[h.length - this.recall].input)
        return true
      }
      case 'clear':
        if (this.editor.isEmpty) this.hidden = calc.state.history.length
        else this.editor.clear()
        this.recall = 0
        return true
      case 'up': case 'down': {
        const offset = this.editor.offsetOf() + (ev.cmd === 'up' ? -TEXT.cols : TEXT.cols)
        if (offset >= 0 && offset <= this.editor.text().length) this.editor.seek(offset)
        else if (ev.cmd === 'up') {
          const n = this.items().length
          if (n) this.sel = n - 1
        }
        return true
      }
    }
    return false
  },

  render(calc, s) {
    s.clear()
    const items = this.items()
    const rows = []                                  // { text, right, item }
    items.forEach((it, i) => {
      for (const text of wrap(it.text)) rows.push({ text, right: it.right, item: i })
    })
    const entryRow = rows.length
    const chars = this.editor.tokens.reduce((n, t) => n + cells(t).length, 0)
    const total = entryRow + Math.ceil((chars + 1) / TEXT.cols)
    let top = Math.max(0, total - TEXT.rows)
    if (this.sel != null) {
      const first = rows.findIndex(r => r.item === this.sel)
      const last = rows.findLastIndex(r => r.item === this.sel)
      top = Math.max(Math.min(top, first), last - TEXT.rows + 1)
    }
    rows.forEach((r, i) => {
      const y = i - top
      if (y < 0 || y >= TEXT.rows) return
      const opts = { inverse: r.item === this.sel }
      if (r.right) s.textRight(y, r.text, opts)
      else s.text(0, y, r.text, opts)
    })
    if (entryRow - top < TEXT.rows) s.editLine(this.editor, { row: entryRow - top, focused: this.sel == null })
  }
})
