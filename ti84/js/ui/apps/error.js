// ERROR screen (1:Quit 2:Goto) and a plain notice screen.

import { COLORS } from '../screen.js'

const MESSAGES = {
  SYNTAX: ['Check the entry for a', 'missing or extra symbol.'],
  DOMAIN: ['Argument out of domain.'],
  'DIVIDE BY 0': ['Attempted to divide by 0.'],
  'NONREAL ANSWERS': ['Result is not a real', 'number.'],
  'DIM MISMATCH': ['List dimensions differ.'],
  'INVALID DIM': ['Dimension is not valid', 'here.'],
  'NO SIGN CHANGE': ['No solution found near', 'the guess / in the bounds.'],
  'BAD GUESS': ['Guess is outside the', 'bounds or undefined there.'],
  'DATA TYPE': ['Value or variable is the', 'wrong data type.'],
  STAT: ['Not enough data, or a', 'frequency is not valid.'],
  UNDEFINED: ['Variable is not defined.'],
  ARGUMENT: ['Wrong number of arguments.'],
  BOUND: ['Use bound={lower,upper}', 'with lower < upper.'],
  'WINDOW RANGE': ['Check the window / bounds.']
}

/**
 * params: { error, quit?(), goto?() }. 1:Quit runs quit() then goes home; 2:Goto (only offered
 * when goto is given) goes back to the app underneath, or home, then runs goto().
 */
export default () => ({
  id: 'error',
  overlay: true,
  enter(calc, params) { this.params = params; this.index = 0 },
  choose(calc, n) {
    const { quit, goto } = this.params
    if (n === 1 && !goto) return
    calc.pop()
    if (n === 0) { calc.home(); quit?.() } else { if (!calc.stack.length) calc.home(); goto() }
    calc.render()
  },
  key(calc, ev) {
    const n = this.params.goto ? 2 : 1
    if (ev.cmd === 'up' || ev.cmd === 'down') this.index = (this.index + 1) % n
    else if (ev.cmd === 'enter') this.choose(calc, this.index)
    else if (ev.cmd === '1' || ev.cmd === 'clear' || ev.cmd === '2nd+mode') this.choose(calc, 0)
    else if (ev.cmd === '2') this.choose(calc, 1)
    return true
  },
  render(calc, s) {
    s.clear()
    s.text(0, 0, 'ERROR: ' + this.params.error)
    s.text(0, 1, '1:', { inverse: this.index === 0 })
    s.text(2, 1, 'Quit')
    if (this.params.goto) {
      s.text(0, 2, '2:', { inverse: this.index === 1 })
      s.text(2, 2, 'Goto')
    }
    const lines = MESSAGES[this.params.error] ?? []
    lines.forEach((line, i) => s.text(0, 4 + i, line, { color: COLORS.DARKGRAY }))
  }
})

/** params: { title, lines }. Any key returns to the previous screen. */
export const notice = () => ({
  id: 'notice',
  overlay: true,
  enter(calc, params) { this.params = params },
  key(calc, ev) {
    calc.close()
    return ev.cmd === 'enter' || ev.cmd === 'clear'      // other keys still do their job
  },
  render(calc, s) {
    s.clear()
    s.text(0, 0, this.params.title ?? '', { inverse: true })
    ;(this.params.lines ?? []).forEach((line, i) => s.text(0, 2 + i, line))
  }
})
