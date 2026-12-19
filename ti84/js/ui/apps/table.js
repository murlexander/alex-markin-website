import { registerApp } from './index.js'
import { EditLine } from '../editline.js'
import { TEXT, COLORS } from '../screen.js'
import { fit } from './stat-edit.js'
import { form, choice, numericField } from './graph-form.js'
import { clamp, curves, number, yColor } from './graph-math.js'
import { check } from '../../engine/errors.js'

registerApp('tblset', () => form('TABLE SETUP', calc => {
  const t = calc.state.table
  return [
    numericField(calc, t, 'TblStart'),
    numericField(calc, t, 'dTbl', 'ΔTbl', v => check(v !== 0)),
    choice(t, 'indpnt', ['Auto', 'Ask'], ['AUTO', 'ASK'], 'Indpnt:'),
    choice(t, 'depend', ['Auto', 'Ask'], ['AUTO', 'ASK'], 'Depend:')
  ]
}))

const rows = 8, width = 8

registerApp('table', () => ({
  get static() { return !this.editor },
  invalidate() { this.cells = new Map() },
  enter(calc) {
    this.invalidate()
    this.table = calc.state.table
    this.ask = this.table.indpnt === 'ASK'
    this.functions = curves(calc.state)
    this.row = this.col = this.top = this.left = 0
    this.input = new EditLine()
    this.revealed = new Set()
    if (this.ask) this.table.values ??= []
  },
  get editor() { return this.ask && !this.col ? this.input : null },
  value(i, col) {
    const { values, TblStart, dTbl, depend } = this.table
    const x = this.ask ? values[i] : TblStart + i * dTbl
    if (!col || x == null) return x
    if (depend === 'ASK' && !this.revealed.has(i + ',' + col)) return
    const key = i + ',' + col
    if (!this.cells.has(key)) this.cells.set(key, this.functions[col - 1].f(x))
    return this.cells.get(key)
  },
  key(calc, { cmd }) {
    const { values } = this.table
    if (this.editor && !this.input.isEmpty) {
      if (!['enter', 'down', 'up'].includes(cmd)) return false
      values[this.row] = number(this.input.text(), calc.state)
      this.input.clear()
      this.invalidate()
      for (let i = 1; i <= this.functions.length; i++) this.revealed.delete(this.row + ',' + i)
    }
    switch (cmd) {
      case 'left': this.col = Math.max(0, this.col - 1); break
      case 'right': this.col = Math.min(this.functions.length, this.col + 1); break
      case 'up': this.row--; break
      case 'enter':
        if (this.col && this.table.depend === 'ASK') {
          this.revealed.add(this.row + ',' + this.col)
          break
        }
        this.row++
        break
      case 'down': this.row++; break
      case 'del':
        if (this.editor) { values.splice(this.row, 1); this.revealed.clear(); this.invalidate() }
        break
      default: return false
    }
    if (this.ask) this.row = clamp(this.row, 0, values.length)
    this.top = clamp(this.top, this.row - rows + 1, this.row)
    if (this.col) this.left = clamp(this.left, this.col - 2, this.col - 1)
    else this.left = 0
    return true
  },
  render(calc, s) {
    const shown = [0, ...this.functions.slice(this.left, this.left + 2).map((_, i) => this.left + i + 1)]
    // Retain just the visible rows. Scrolling by one row computes only the incoming cells.
    for (const key of this.cells.keys()) {
      const row = parseInt(key, 10)
      if (row < this.top || row >= this.top + rows) this.cells.delete(key)
    }
    const label = col => col ? 'Y' + this.functions[col - 1].n : 'X'
    let full = ''
    shown.forEach((col, c) => {
      const start = c * (width + 1)
      if (c) {
        const x = TEXT.x + start * TEXT.cw - 6
        s.line(x, TEXT.y, x, TEXT.y + 9 * TEXT.ch, COLORS.GRAY)
      }
      s.text(start + 3, 0, label(col), { color: col ? yColor(this.functions[col - 1].n) : COLORS.BLACK })
      for (let r = 0; r < rows; r++) {
        const i = this.top + r
        const value = this.value(i, col)
        const here = this.col === col && this.row === i
        const valid = Number.isFinite(value)
        const text = value == null ? '' : valid ? fit(calc, value, width) : 'ERROR'
        s.text(start, r + 1, text.padStart(width), { inverse: here })
        if (here) full = valid ? calc.engine.format(value, calc.state) : text
      }
    })
    for (const r of [1, 9]) s.line(0, TEXT.y + r * TEXT.ch, s.W, TEXT.y + r * TEXT.ch, COLORS.GRAY)
    const prefix = label(this.col) + '='
    if (this.editor && (!this.input.isEmpty || !full)) s.editLine(this.input, { row: 9, prefix, wrap: false })
    else s.text(0, 9, prefix + full)
  }
}))
