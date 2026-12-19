// STAT EDIT: the list editor. Three columns are visible; the bottom line shows the selected
// element (`L₁(3)=`) and is where values are typed.
//
// The columns are L₁…L₆ unless state.statEditor names others. On a list name, DEL removes that
// column from the editor (the list keeps its data) and 2nd INS opens `Name=` for a new column;
// SetUpEditor (STAT EDIT 5) puts L₁…L₆ back.

import { EditLine } from '../editline.js'
import { TEXT, COLORS } from '../screen.js'
import { listKey, listLabel, evaluateQuietly, fit as fitNumber } from '../util.js'

const DEFAULT_LISTS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']
const COL_W = 8, SHOWN = 3, ROWS = 7

/** Format a number to fit a column (default: the list editor's 8 characters). */
export const fit = (calc, value, width = COL_W) => fitNumber(calc, value, width)
export { evaluateQuietly }

/** The list keys shown as columns, in order. */
export const editorLists = state => (Array.isArray(state.statEditor) ? state.statEditor : DEFAULT_LISTS)

/** SetUpEditor: show these lists (creating missing ones); with none, L₁…L₆ again. */
export function setUpEditor(state, keys = []) {
  if (!keys.length) { delete state.statEditor; return }
  state.statEditor = [...new Set(keys)]
  for (const key of state.statEditor) state.lists[key] ??= []
}

export default calc => ({
  id: 'stat-edit',
  editor: new EditLine(),

  enter(calc, params = {}) {
    this.col = params.col ?? 0        // which column
    this.row = params.row ?? 0        // -1 is the name row; list.length is the empty slot
    this.left = 0
    this.top = 0
    this.editing = false
    this.naming = false
    this.editor.clear()
    this.moveTo(this.col, this.row)
  },

  leave() { if (this.naming) this.stopNaming() },

  get lists() { return editorLists(calc.state) },
  get key_() { return this.lists[this.col] },
  list() { return this.key_ ? (calc.state.lists[this.key_] ??= []) : [] },

  type(calc, token) {
    if (!this.editing) { this.editing = true; this.editor.clear() }
    this.editor.type(token)
  },

  moveTo(col, row) {
    this.col = Math.max(0, Math.min(this.lists.length - 1, col))
    this.row = Math.max(-1, Math.min(this.list().length, row))
  },

  // Name= for a new column at the cursor; letters are typed in A-LOCK, as on the calculator.
  startNaming() {
    this.naming = this.editing = true
    this.row = -1
    this.editor.clear()
    Object.assign(calc, { shift: 'alpha', alock: true })
  },
  stopNaming() {
    this.naming = this.editing = false
    this.editor.clear()
    Object.assign(calc, { shift: null, alock: false })
  },

  /** Store the typed value. Returns false (and shows the error screen) when it is not valid. */
  commit() {
    const text = this.editor.text()
    const list = this.list()
    if (this.naming) {
      const key = listKey(text)
      if (!text) { this.stopNaming(); return true }
      if (!key) return this.fail({ error: 'SYNTAX', pos: 0 })
      this.stopNaming()
      const shown = this.lists
      if (shown.includes(key)) this.col = shown.indexOf(key)
      else {
        calc.state.lists[key] ??= []
        calc.state.statEditor = [...shown.slice(0, this.col), key, ...shown.slice(this.col)]
      }
      return true
    }
    this.editing = false
    if (this.row === -1) {
      if (!text) { calc.state.lists[this.key_] = []; return true }
      const res = evaluateQuietly(calc, text)
      if (res.ok && Array.isArray(res.value)) { calc.state.lists[this.key_] = res.value.slice(); return true }
      return this.fail(res.ok ? { error: 'DATA TYPE', pos: 0 } : res)
    }
    if (!text) return true
    const res = evaluateQuietly(calc, text)
    if (!res.ok || typeof res.value !== 'number') return this.fail(res.ok ? { error: 'DATA TYPE', pos: 0 } : res)
    list[this.row] = res.value
    return true
  },

  fail(res) {
    this.editing = true
    calc.error(res.error, { goto: () => this.editor.seek(res.pos ?? 0) })
    return false
  },

  key(calc, ev) {
    if (!this.lists.length && !this.naming) this.startNaming()      // no columns left: ask for a name
    const list = this.list()
    if (this.naming) {
      if (ev.id === 'enter') { this.commit(); return true }             // also with A-LOCK on
      if (ev.id === 'up' || ev.id === 'down') { if (this.lists.length) this.stopNaming(); return true }
      return false
    }
    if (this.editing) {
      if (ev.cmd === 'enter' || ev.cmd === 'down') {
        if (this.commit() && this.row >= 0) this.moveTo(this.col, this.row + 1)
        return true
      }
      if (ev.cmd === 'up') { if (this.commit()) this.moveTo(this.col, this.row - 1); return true }
      return false                     // the edit line takes del, ◄ ►, clear and tokens
    }
    switch (ev.cmd) {
      case 'up': this.moveTo(this.col, this.row - 1); return true
      case 'down': this.moveTo(this.col, this.row + 1); return true
      case 'left': this.moveTo(this.col - 1, this.row); return true
      case 'right': this.moveTo(this.col + 1, this.row); return true
      case 'enter':
        this.editing = true
        this.editor.set(this.row >= 0 && this.row < list.length ? calc.engine.format(list[this.row], calc.state) : '')
        return true
      case 'clear': this.editing = true; this.editor.clear(); return true
      case 'del':
        if (this.row === -1) {         // remove the column; the list itself stays in memory
          calc.state.statEditor = this.lists.filter((_, i) => i !== this.col)
          this.moveTo(this.col, -1)
          if (!this.lists.length) this.startNaming()
        } else if (this.row < list.length) list.splice(this.row, 1)
        return true
      case '2nd+del':
        if (this.row === -1) this.startNaming()
        else list.splice(this.row, 0, 0)
        return true
    }
    return false
  },

  render(calc, s) {
    s.clear()
    const lists = this.lists
    if (this.col < this.left) this.left = this.col
    if (this.col >= this.left + SHOWN) this.left = this.col - SHOWN + 1
    this.left = Math.max(0, Math.min(this.left, lists.length - SHOWN))
    if (this.row < this.top) this.top = Math.max(0, this.row)
    if (this.row >= this.top + ROWS) this.top = this.row - ROWS + 1
    for (let c = 0; c < SHOWN; c++) {
      const key = lists[this.left + c]
      const col = c * (COL_W + 1)
      if (c) s.line(TEXT.x + col * TEXT.cw - 6, TEXT.y, TEXT.x + col * TEXT.cw - 6, TEXT.y + 8 * TEXT.ch + 6, COLORS.GRAY)
      if (!key) continue
      const list = calc.state.lists[key] ?? []
      const here = this.left + c === this.col
      s.text(col, 0, listLabel(key).padEnd(COL_W), { inverse: here && this.row === -1 && !this.naming })
      for (let r = 0; r < ROWS; r++) {
        const i = this.top + r
        if (i > list.length) break
        const text = i === list.length ? '------' : fit(calc, list[i])
        s.text(col, 1 + r, text.padEnd(COL_W), { inverse: here && this.row === i })
      }
    }
    s.line(0, TEXT.y + TEXT.ch, s.W, TEXT.y + TEXT.ch, COLORS.GRAY)
    s.line(0, TEXT.y + 8 * TEXT.ch + 6, s.W, TEXT.y + 8 * TEXT.ch + 6, COLORS.GRAY)
    if (this.naming || !lists.length) return s.editLine(this.editor, { col: 0, row: 9, prefix: 'Name=', wrap: false })
    const list = this.list()
    const prefix = listLabel(this.key_) + (this.row === -1 ? '=' : `(${this.row + 1})=`)
    if (this.editing) return s.editLine(this.editor, { col: 0, row: 9, prefix, wrap: false })
    const value = this.row === -1
      ? (list.length ? '{' + list.map(v => calc.engine.format(v, calc.state)).join(',') + '}' : '')
      : this.row < list.length ? calc.engine.format(list[this.row], calc.state) : ''
    s.text(0, 9, (prefix + value).slice(0, TEXT.cols))
  }
})
