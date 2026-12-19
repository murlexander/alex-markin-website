// MODE screen (TI-84 Plus CE, OS 5.x: 15 lines, no GO TO 2ND FORMAT GRAPH line). Arrow to a
// value, ENTER selects it. The cursor starts on NORMAL, as on the CE; ▲ reaches MATHPRINT.
// Lines that are not in the engine's mode object (line style, simultaneous, split screen) are
// kept in state.mode too.

import { COLORS } from '../screen.js'
import { cells } from '../font.js'

const L = (key, options, label = '', values = options) => ({ key, options, label, values })

export const MODE_LINES = [
  L('print', ['MATHPRINT', 'CLASSIC']),
  L('notation', ['NORMAL', 'SCI', 'ENG']),
  L('float', ['FLOAT', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
  L('angle', ['RADIAN', 'DEGREE']),
  L('graph', ['FUNCTION', 'PARAMETRIC', 'POLAR', 'SEQ']),
  L('lineStyle', ['THICK', 'DOT-THICK', 'THIN', 'DOT-THIN']),
  L('simul', ['SEQUENTIAL', 'SIMUL']),
  L('complex', ['REAL', 'a+bi', 're^(θi)'], '', ['REAL', 'a+bi', 're^θi']),
  L('split', ['FULL', 'HORIZONTAL', 'GRAPH-TABLE']),
  L('fracType', ['n/d', 'Un/d'], 'FRACTION TYPE: '),
  L('answers', ['AUTO', 'DEC', 'FRAC-APPROX'], 'ANSWERS: '),
  L('statDiagnostics', ['OFF', 'ON'], 'STAT DIAGNOSTICS: ', [false, true]),
  L('statWizards', ['ON', 'OFF'], 'STAT WIZARDS: ', [true, false]),
  L(null, ['01/01/15 12:00AM'], 'SET CLOCK '),
  L(null, ['ENGLISH'], 'LANGUAGE: ')
]

const ROW_H = 14, X0 = 6, ADV = 8

/** Index of the option currently set on a line (the first one when the state has no value yet). */
export function currentIndex(line, mode) {
  const i = line.values.indexOf(mode[line.key])
  return i < 0 ? 0 : i
}

export default () => ({
  id: 'mode',
  enter() { this.row = 1; this.col = 0; this.notice = false },
  key(calc, ev) {
    this.notice = false
    const line = MODE_LINES[this.row]
    switch (ev.cmd) {
      case 'up': case 'down': {
        this.row = Math.max(0, Math.min(MODE_LINES.length - 1, this.row + (ev.cmd === 'up' ? -1 : 1)))
        this.col = Math.min(this.col, MODE_LINES[this.row].options.length - 1)
        return true
      }
      case 'left': this.col = Math.max(0, this.col - 1); return true
      case 'right': this.col = Math.min(line.options.length - 1, this.col + 1); return true
      case 'enter':
        if (line.key) calc.state.mode[line.key] = line.values[this.col]
        if (line.key === 'print' && line.values[this.col] === 'MATHPRINT' && !calc.mathPrintExplained) {
          this.notice = calc.mathPrintExplained = true
        }
        return true
      case 'clear': calc.home(); return true
    }
    return false
  },
  render(calc, s) {
    s.clear()
    if (this.notice) {
      s.text(0, 0, 'MATHPRINT', { inverse: true })
      s.text(0, 2, 'This simulator always')
      s.text(0, 3, 'uses Classic entry.')
      s.text(0, 5, 'Type expressions on one')
      s.text(0, 6, 'line without templates.')
      s.text(0, 9, '2nd QUIT returns home.')
      return
    }
    MODE_LINES.forEach((line, r) => {
      const y = s.STATUS_H + r * ROW_H
      let x = X0 + s.textPx(X0, y, line.label, { font: 'small' })
      const current = line.key ? currentIndex(line, calc.state.mode) : -1
      line.options.forEach((opt, c) => {
        const text = String(opt)
        const w = cells(text).length * ADV
        s.textPx(x, y, text, { font: 'small', inverse: c === current })
        if (r === this.row && c === this.col && s.cursorState.on) s.strokeRect(x - 2, y, w + 4, ROW_H, COLORS.BLUE, 2)
        x += w + ADV
      })
    })
  }
})
