// TVM Solver (apps ► 1:Finance… ► 1:TVM Solver…). Seven values and the payment timing:
//
//    N=24            ◄ type a value, ENTER moves down
//    I%=6
//    PV=⁻1000        money paid out is negative, money received is positive
//    PMT=0
//   ▪FV=1127.159776  ◄ cursor on the unknown, alpha enter (SOLVE); ▪ marks the solved value
//    P/Y=12          entering P/Y also sets C/Y
//    C/Y=12
//    PMT:END BEGIN
//
// The values live in state.tvm ({ N, I, PV, PMT, FV, PY, CY, begin }); the maths is
// ../../engine/tvm.js, which the home-screen tvm_ functions share.

import { EditLine } from '../editline.js'
import { TEXT } from '../screen.js'
import { solveTvm, TVM_DEFAULTS } from '../../engine/tvm.js'
import { numberFrom } from '../util.js'

export const TVM_ROWS = [['N', 'N'], ['I', 'I%'], ['PV', 'PV'], ['PMT', 'PMT'], ['FV', 'FV'], ['PY', 'P/Y'], ['CY', 'C/Y']]
const TIMING = TVM_ROWS.length                     // the PMT: END BEGIN row

/** The stored TVM variables (created with the calculator's defaults on first use). */
export function tvmVars(state) {
  const vars = (state.tvm ??= {})
  for (const [key, value] of Object.entries(TVM_DEFAULTS)) vars[key] ??= value
  return vars
}

export default calc => ({
  id: 'tvm',
  status: 'ALPHA [SOLVE] ON THE UNKNOWN',

  enter() {
    this.solved = null
    this.focus(0)
  },

  get vars() { return tvmVars(calc.state) },
  text(key) { return calc.engine.format(this.vars[key], calc.state) },

  focus(row) {
    this.row = Math.max(0, Math.min(TIMING, row))
    this.editing = false
    this.editor = this.row < TIMING ? new EditLine(this.text(TVM_ROWS[this.row][0])).focusField() : null
    this.choice = this.vars.begin ? 1 : 0
  },

  // Typing starts a new value, as in the WINDOW editor.
  type(calc, token) {
    if (!this.editor) return
    this.editing = true
    this.editor.type(token)
  },
  edited() { this.editing = true },

  /** Store the value being typed. Returns false (and shows the error) when it is not a number. */
  commit() {
    if (!this.editing || !this.editor) return true
    const text = this.editor.text()
    this.editing = false
    if (!text) return true
    const key = TVM_ROWS[this.row][0]
    try {
      const value = numberFrom(calc, text)
      if ((key === 'PY' || key === 'CY') && !(value > 0)) throw { error: 'DOMAIN', pos: 0 }
      this.vars[key] = value
      if (key === 'PY') this.vars.CY = value
      this.solved = null
      return true
    } catch (e) {
      this.editing = true
      calc.error(e.error ?? e.code ?? 'SYNTAX', { goto: () => this.editor.seek(e.pos ?? 0) })
      return false
    }
  },

  solve() {
    const key = TVM_ROWS[this.row]?.[0]
    if (!key || key === 'PY' || key === 'CY') return
    this.vars[key] = solveTvm(key, this.vars)       // errors go to the ERROR screen
    this.solved = key
    this.focus(this.row)
  },

  key(calc, ev) {
    switch (ev.cmd) {
      case 'alpha+enter': this.editing = false; this.solve(); return true
      case 'up': if (this.commit()) this.focus(this.row - 1); return true
      case 'down': if (this.commit()) this.focus(this.row + 1); return true
      case 'enter':
        if (this.row === TIMING) this.vars.begin = this.choice === 1
        else if (this.commit()) this.focus(this.row + 1)
        return true
      case 'left': case 'right':
        if (this.row !== TIMING) return false
        this.choice = ev.cmd === 'left' ? 0 : 1
        return true
    }
    return false
  },

  render(calc, s) {
    s.clear()
    TVM_ROWS.forEach(([key, label], i) => {
      if (this.solved === key) s.text(0, i, '▪')
      if (i === this.row) s.editLine(this.editor, { col: 1, row: i, prefix: label + '=', wrap: false })
      else s.text(1, i, (label + '=' + this.text(key)).slice(0, TEXT.cols - 1))
    })
    s.text(1, TIMING, 'PMT:')
    ;['END', 'BEGIN'].forEach((name, j) => {
      const col = 5 + j * 4
      s.text(col, TIMING, name, { inverse: (this.vars.begin ? 1 : 0) === j })
      if (this.row === TIMING && this.choice === j && s.cursorState.on) {
        s.fillRect(TEXT.x + col * TEXT.cw, TEXT.y + (TIMING + 1) * TEXT.ch - 3, name.length * TEXT.cw, 2, '#4ba3e3')
      }
    })
  }
})
