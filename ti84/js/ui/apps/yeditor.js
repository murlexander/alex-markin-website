import { registerApp } from './index.js'
import { EditLine } from '../editline.js'
import { YS, yColor, yLabel, clamp } from './graph-math.js'

registerApp('yeditor', () => ({
  enter(calc, { n = 1, pos = 0 }) {
    this.lines = YS.map(i => new EditLine(calc.state.y[i].src).home())
    this.row = YS.indexOf(n)
    this.lines[this.row].seek(pos)
    this.equals = false
    this.plot = 1
  },
  get editor() { return this.equals ? null : this.lines[this.row] },
  edited(calc) {
    const y = calc.state.y[YS[this.row]]
    if (y.src !== this.editor.text()) {
      y.src = this.editor.text()
      y.on = true
    }
  },
  key(calc, { cmd }) {
    if (cmd === 'up' || cmd === 'down' || (cmd === 'enter' && this.editor)) {
      this.row = clamp(this.row + (cmd === 'up' ? -1 : 1), -1, 9)
      this.equals = false
      this.editor?.home()
    } else if (this.row < 0) {
      if (cmd === 'left' || cmd === 'right') this.plot = (this.plot + (cmd === 'left' ? 1 : 3)) % 3 + 1
      else if (cmd === 'enter') {
        const p = calc.state.plots[this.plot]
        p.on = !p.on
      } else return false
    } else if (cmd === 'clear') {
      this.equals = false
      this.editor.clear()
      this.edited(calc)
    } else if (cmd === 'left' && this.editor?.cursor === 0) this.equals = true
    else if (this.equals && cmd === 'right') this.equals = false
    else if (this.equals && cmd === 'enter') {
      const y = calc.state.y[YS[this.row]]
      y.on = !y.on
    } else return false
    return true
  },
  render({ state }, s) {
    for (let i = 1; i <= 3; i++) {
      const c = 1 + (i - 1) * 8
      s.text(c, 0, 'Plot' + i, { inverse: state.plots[i].on })
      if (this.row < 0 && this.plot === i) s.strokeRect(2 + 12 * c, 30, 64, 21)
    }
    const start = Math.max(0, this.row - 8)
    YS.slice(start, start + 9).forEach((n, i) => {
      const line = i + 1, active = i + start === this.row
      const color = yColor(n)
      s.line(4, 40 + line * 21, 12, 40 + line * 21, color, 3)
      s.text(1, line, yLabel(n))
      s.text(3, line, '=', { inverse: state.y[n].on })
      if (active && this.equals) s.strokeRect(39, 31 + line * 21, 14, 19, color, 2)
      s.editLine(this.lines[start + i], { row: line, col: 4, wrap: false, focused: active && !this.equals })
    })
  }
}))
