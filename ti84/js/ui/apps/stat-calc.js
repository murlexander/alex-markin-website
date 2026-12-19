// STAT CALC: the wizard (List / FreqList … Calculate), the calculation itself and the results
// screen. runStatCalc is also used by the home-screen commands (`LinReg(ax+b) L₁,L₂,Y₁`).

import { Form } from '../form.js'
import { listKey, yKey, evaluateQuietly } from '../util.js'

const MODELS = {
  'Med-Med': 'y=ax+b', 'LinReg(ax+b)': 'y=ax+b', 'LinReg(a+bx)': 'y=a+bx', QuadReg: 'y=ax²+bx+c',
  CubicReg: 'y=ax³+bx²+cx+d', QuartReg: 'y=ax⁴+bx³+cx²+dx+e', LnReg: 'y=a+blnx', ExpReg: 'y=a*b^x',
  PwrReg: 'y=a*x^b', Logistic: 'y=c/(1+ae^(⁻bx))', SinReg: 'y=a*sin(bx+c)+d'
}

/** The numbers of a list named or written in `text` ('L₁', '∟ABC', '{1,2,3}', 'L₁*2'). */
export function listFrom(calc, text) {
  const key = listKey(text)
  if (key && calc.state.lists[key]) return calc.state.lists[key]
  const res = evaluateQuietly(calc, text)
  if (!res.ok) throw { error: key ? 'UNDEFINED' : res.error }
  if (!Array.isArray(res.value)) throw { error: 'DATA TYPE' }
  return res.value
}

/** Repeat each data pair by its whole-number frequency (regressions take no freq argument). */
function expand(xs, ys, freq) {
  if (freq.length !== xs.length) throw { error: 'DIM MISMATCH' }
  const X = [], Y = []
  freq.forEach((f, i) => {
    if (!Number.isInteger(f) || f < 0) throw { error: 'STAT' }
    for (let k = 0; k < f; k++) { X.push(xs[i]); Y.push(ys[i]) }
  })
  return [X, Y]
}

/**
 * Run a STAT CALC command and show its results screen. args are field texts:
 * { xlist, ylist, freq, store } (store is 'Y₁'…'Y₀' or ''). Throws { error } on bad data.
 */
export function runStatCalc(calc, kind, { xlist = 'L₁', ylist = 'L₂', freq = '', store = '' } = {}) {
  const { stats, format } = calc.engine
  const state = calc.state
  const f = v => format(v, state)
  const freqs = freq ? listFrom(calc, freq) : undefined
  let xs = listFrom(calc, xlist)
  let lines, title = kind
  if (kind === '1-Var Stats') {
    const r = stats.oneVar(xs, freqs)
    state.stat.lastResult = { kind, ...r }
    lines = [`x̄=${f(r.mean)}`, `Σx=${f(r.sumX)}`, `Σx²=${f(r.sumX2)}`, `Sx=${f(r.Sx)}`, `σx=${f(r.sx)}`, `n=${f(r.n)}`,
      `minX=${f(r.minX)}`, `Q₁=${f(r.Q1)}`, `Med=${f(r.Med)}`, `Q₃=${f(r.Q3)}`, `maxX=${f(r.maxX)}`]
  } else {
    let ys = listFrom(calc, ylist)
    if (freqs) [xs, ys] = expand(xs, ys, freqs)
    if (kind === '2-Var Stats') {
      const r = stats.twoVar(xs, ys)
      state.stat.lastResult = { kind, ...r }
      lines = [`x̄=${f(r.meanX)}`, `Σx=${f(r.sumX)}`, `Σx²=${f(r.sumX2)}`, `Sx=${f(r.Sx)}`, `σx=${f(r.sx)}`, `n=${f(r.n)}`,
        `ȳ=${f(r.meanY)}`, `Σy=${f(r.sumY)}`, `Σy²=${f(r.sumY2)}`, `Sy=${f(r.Sy)}`, `σy=${f(r.sy)}`, `Σxy=${f(r.sumXY)}`,
        `minX=${f(r.minX)}`, `maxX=${f(r.maxX)}`, `minY=${f(r.minY)}`, `maxY=${f(r.maxY)}`]
    } else {
      const { eq, ...r } = stats.regress(kind, xs, ys)
      state.stat.lastResult = { ...r, n: xs.length }
      state.stat.RegEQ = r.eqSrc
      title = kind.replace(/\(.*/, '')
      lines = [MODELS[kind] ?? '', ...Object.entries(r.params).map(([k, v]) => `${k}=${f(v)}`)]
      if (state.mode.statDiagnostics) {
        if (r.r2 != null) lines.push(`r²=${f(r.r2)}`, `r=${f(r.r)}`)
        if (r.R2 != null) lines.push(`R²=${f(r.R2)}`)
      }
      const slot = yKey(store)
      if (slot) state.y[slot] = { ...state.y[slot], src: r.eqSrc, on: true }
    }
  }
  calc.open('stat-results', { title, lines })
}

/** The home-screen text of a command, e.g. `LinReg(ax+b) L₁,L₂,Y₁`. */
export function statCommand(kind, { xlist, ylist, freq, store }) {
  const args = kind === '1-Var Stats' ? [xlist, freq] : [xlist, ylist, freq, store]
  return kind + ' ' + args.filter(Boolean).join(',')
}

const FIELDS = {
  one: [{ name: 'xlist', label: 'List:', text: 'L₁' }, { name: 'freq', label: 'FreqList:' }],
  two: [{ name: 'xlist', label: 'Xlist:', text: 'L₁' }, { name: 'ylist', label: 'Ylist:', text: 'L₂' },
    { name: 'freq', label: 'FreqList:' }],
  reg: [{ name: 'xlist', label: 'Xlist:', text: 'L₁' }, { name: 'ylist', label: 'Ylist:', text: 'L₂' },
    { name: 'freq', label: 'FreqList:' }, { name: 'store', label: 'Store RegEQ:' }]
}

/** Wizard. params: { kind } — one of STAT_CALC_KINDS. */
export default calc => ({
  id: 'stat-calc',
  get editor() { return this.form?.editor ?? null },
  enter(calc, { kind = '1-Var Stats' } = {}) {
    this.kind = kind
    const fields = kind === '1-Var Stats' ? FIELDS.one : kind === '2-Var Stats' ? FIELDS.two : FIELDS.reg
    this.form = new Form({
      title: kind.replace(/\(.*/, ''),
      fields: [...fields, { name: 'go', action: 'Calculate' }],
      onAction: () => this.calculate()
    })
  },
  calculate() {
    const args = this.form.values()
    try {
      runStatCalc(calc, this.kind, args)
      calc.state.history.push({ input: statCommand(this.kind, args), output: '' })
      calc.state.history.splice(0, Math.max(0, calc.state.history.length - 30))
    } catch (e) {
      calc.error(e, { goto() {} })
    }
  },
  key(calc, ev) {
    return this.form.key(ev)
  },
  render(calc, s) {
    s.clear()
    this.form.render(s)
  }
})

/** Results screen. params: { title, lines }. ↑ ↓ scroll; any other key goes home. */
export const statResults = () => ({
  id: 'stat-results',
  enter(calc, params) { this.title = params.title; this.lines = params.lines; this.top = 0 },
  key(calc, ev) {
    const max = Math.max(0, this.lines.length - 9)
    if (ev.cmd === 'down') { this.top = Math.min(max, this.top + 1); return true }
    if (ev.cmd === 'up') { this.top = Math.max(0, this.top - 1); return true }
    calc.home()
    return ev.cmd === 'enter' || ev.cmd === 'clear' ? true : calc.dispatch(ev)
  },
  render(calc, s) {
    s.clear()
    s.text(0, 0, this.title)
    const shown = this.lines.slice(this.top, this.top + 9)
    shown.forEach((line, i) => {
      const more = i === 0 && this.top > 0 ? '↑' : i === shown.length - 1 && this.top + 9 < this.lines.length ? '↓' : ' '
      s.text(0, 1 + i, more + line)
    })
  }
})
