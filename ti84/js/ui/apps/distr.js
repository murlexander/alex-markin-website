// DISTR wizards and the LIST OPS seq( wizard (STAT WIZARDS ON): fill the fields, then Paste puts
// the whole call on the line underneath, e.g. normalcdf(⁻1ᴇ99,1.5,1,.5) or seq(X²,X,1,5).

import { Form } from '../form.js'
import { tokenize } from '../editline.js'

const F = (name, label, text = '') => ({ name, label, text })
const MU = F('mu', 'μ:', '0'), SIGMA = F('sigma', 'σ:', '1')
const X = F('x', 'x value:')

export const DISTR_FIELDS = {
  'normalpdf(': [X, MU, SIGMA],
  'normalcdf(': [F('lower', 'lower:', '⁻1ᴇ99'), F('upper', 'upper:', '1ᴇ99'), MU, SIGMA],
  'invNorm(': [F('area', 'area:'), MU, SIGMA, { name: 'tail', label: 'Tail: ', options: ['LEFT', 'CENTER', 'RIGHT'], value: 'LEFT' }],
  'binompdf(': [F('n', 'trials:'), F('p', 'p:'), X],
  'binomcdf(': [F('n', 'trials:'), F('p', 'p:'), X],
  'poissonpdf(': [F('lambda', 'λ:'), X],
  'poissoncdf(': [F('lambda', 'λ:'), X],
  'geometpdf(': [F('p', 'p:'), X],
  'geometcdf(': [F('p', 'p:'), X],
  'seq(': [F('expr', 'Expr:'), F('var', 'Variable:'), F('start', 'start:'), F('end', 'end:'), F('step', 'step:')]
}

/** Tokens of the finished call from the field texts (trailing empty arguments are left out). */
export function distrCall(fn, values) {
  const args = Object.values(values).map(v => String(v))
  while (args.length && !args.at(-1)) args.pop()
  return [fn, ...args.flatMap((a, i) => [...(i ? [','] : []), ...tokenize(a)]), ')']
}

/** params: { fn } — a token such as 'normalcdf('. Overlay: Paste goes to the app underneath. */
export default calc => ({
  id: 'distr-wizard',
  overlay: true,
  get editor() { return this.form?.editor ?? null },
  enter(calc, { fn = 'normalcdf(' } = {}) {
    this.fn = fn
    this.form = new Form({
      title: fn.slice(0, -1),
      fields: [...DISTR_FIELDS[fn], { name: 'paste', action: 'Paste' }],
      onAction: () => {
        const call = distrCall(fn, this.form.values())
        calc.close()
        calc.paste(call)
      }
    })
  },
  key(calc, ev) {
    return this.form.key(ev)
  },
  render(calc, s) {
    s.clear()
    this.form.render(s)
  }
})
