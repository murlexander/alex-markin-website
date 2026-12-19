// Numeric Solver (MATH C): enter E1 and E2 (E1=E2), OK, then put the cursor on the unknown and
// SOLVE. Soft keys sit on the graph-row keys: [graph] is OK / SOLVE, [trace] is EDIT.

import { EditLine, tokenize } from '../editline.js'
import { evaluateQuietly } from '../util.js'
import { TEXT } from '../screen.js'

const BOUND = '{⁻1ᴇ99,1ᴇ99}'

/** Variables used in an expression, in order of first appearance. */
export function variablesIn(text) {
  return [...new Set(tokenize(text).filter(t => /^[A-Zθ]$/.test(t)))]
}

export default calc => ({
  id: 'solver',
  enter(calc) {
    const saved = calc.state.solver ?? {}
    this.stage = 'edit'
    this.focus = 0
    this.eq = [new EditLine(saved.e1 ?? ''), new EditLine(saved.e2 ?? '0')]
    this.editor.focusField()
    this.rows = []
    this.solved = null
    this.diff = null
  },

  get editor() { return this.stage === 'edit' ? this.eq[this.focus] : this.rows[this.focus]?.editor ?? null },
  get status() { return this.stage === 'edit' ? 'ENTER EQUATION E1=E2' : 'SELECT VARIABLE; PRESS SOLVE' },
  expr() { return `(${this.eq[0].text()})-(${this.eq[1].text() || '0'})` },

  ok() {
    const e1 = this.eq[0].text(), e2 = this.eq[1].text() || '0'
    if (!e1) return
    calc.state.solver = { e1, e2 }
    this.stage = 'vars'
    this.focus = 0
    this.solved = this.diff = null
    this.rows = variablesIn(e1 + e2).map(name =>
      ({ name, editor: new EditLine(calc.engine.format(calc.state.vars[name] ?? 0, calc.state)) }))
    this.rows.push({ name: 'bound', editor: new EditLine(BOUND) })
    this.editor.focusField()
  },

  /** Store what is typed in the variable rows. Throws { error } on a bad value. */
  commit() {
    for (const row of this.rows) {
      if (row.name === 'bound') continue
      const res = evaluateQuietly(calc, row.editor.text() || '0')
      if (!res.ok || typeof res.value !== 'number') throw { error: res.ok ? 'DATA TYPE' : res.error }
      calc.state.vars[row.name] = res.value
    }
  },

  solve() {
    const row = this.rows[this.focus]?.name === 'bound' ? this.rows[0] : this.rows[this.focus]
    if (!row || row.name === 'bound') return
    try {
      this.commit()
      const bound = evaluateQuietly(calc, this.rows.at(-1).editor.text())
      if (!bound.ok || !Array.isArray(bound.value) || bound.value.length !== 2) throw { error: 'BOUND' }
      const check = evaluateQuietly(calc, this.expr())
      if (!check.ok) throw check
      const f = calc.engine.compileExpr(this.expr(), calc.state, row.name)
      const x = calc.engine.numeric.solve(f, calc.state.vars[row.name], bound.value[0], bound.value[1])
      calc.state.vars[row.name] = x
      row.editor.set(calc.engine.format(x, calc.state))
      this.solved = row.name
      this.diff = f(x)
      this.focus = this.rows.indexOf(row)
      this.editor.focusField()
    } catch (e) {
      calc.error(e, { goto() {} })
    }
  },

  key(calc, ev) {
    const n = this.stage === 'edit' ? 2 : this.rows.length
    if (this.stage === 'edit') {
      if (ev.cmd === 'graph' || (ev.cmd === 'enter' && this.focus === 1)) { this.ok(); return true }
    } else {
      if (ev.cmd === 'graph' || ev.cmd === 'alpha+enter') { this.solve(); return true }
      if (ev.cmd === 'trace' || (ev.cmd === 'up' && this.focus === 0)) { this.stage = 'edit'; this.focus = 0; this.editor.focusField(); return true }
    }
    if (ev.cmd === 'up') this.focus = Math.max(0, this.focus - 1)
    else if (ev.cmd === 'down' || ev.cmd === 'enter') this.focus = Math.min(n - 1, this.focus + 1)
    else return ['y=', 'window', 'zoom', 'trace'].includes(ev.cmd)      // unused soft keys do nothing
    this.editor?.focusField()
    return true
  },

  render(calc, s) {
    s.clear()
    if (this.stage === 'edit') {
      this.eq.forEach((ed, i) => {
        const row = i * 3
        if (i === this.focus) s.editLine(ed, { col: 0, row, prefix: `E${i + 1}:` })
        else s.text(0, row, (`E${i + 1}:` + ed.text()).slice(0, TEXT.cols))
      })
      return s.softKeys([null, null, null, null, 'OK'])
    }
    s.text(0, 0, (this.eq[0].text() + '=' + (this.eq[1].text() || '0')).slice(0, TEXT.cols))
    this.rows.forEach((row, i) => {
      const prefix = (row.name === this.solved ? '▪' : ' ') + row.name + '='
      if (i === this.focus) s.editLine(row.editor, { col: 0, row: 1 + i, prefix, wrap: false })
      else s.text(0, 1 + i, (prefix + row.editor.text()).slice(0, TEXT.cols))
    })
    if (this.solved) s.text(0, 2 + this.rows.length, ' E1-E2=' + calc.engine.format(this.diff, calc.state))
    s.softKeys([null, null, null, 'EDIT', 'SOLVE'])
  }
})
