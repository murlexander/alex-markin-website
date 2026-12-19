import { check } from './errors.js'
import { arity, asList } from './functions.js'
import { oneVar, twoVar, regress } from './stats.js'

// Frequency lists on two-variable commands repeat whole observations.
// Bound the expansion before allocating, including for pathological inputs.
function repeatPairs(xs, ys, freq) {
  check(xs.length === ys.length && xs.length === freq.length, 'DIM MISMATCH')
  check(freq.every(f => Number.isSafeInteger(f) && f >= 0), 'STAT')
  const n = freq.reduce((sum, f) => sum + f, 0)
  check(n <= 100000, 'INVALID DIM')
  const x = new Array(n), y = new Array(n)
  let start = 0
  freq.forEach((f, i) => {
    x.fill(xs[i], start, start + f)
    y.fill(ys[i], start, start + f)
    start += f
  })
  return [x, y]
}

function calculate(kind, args, state, evaluate) {
  const one = kind === '1-Var Stats', two = kind === '2-Var Stats'
  const last = args.at(-1)
  let slot
  if (!one && !two && last?.type === 'y' && !last.args && last.value !== 'RegEQ') {
    slot = last.value
    args = args.slice(0, -1)
  }
  arity(args, 0, one ? 2 : 3)
  const lists = args.map(arg => asList(evaluate(arg)))
  let [xs = state.lists.L1, ys = state.lists.L2, freq] = lists
  if (one) return { kind, ...oneVar(xs, lists[1]) }
  if (freq) [xs, ys] = repeatPairs(xs, ys, freq)
  if (two) return { kind, ...twoVar(xs, ys) }
  const { eq, ...result } = regress(kind, xs, ys)
  state.stat.RegEQ = result.eqSrc
  if (slot) state.y[slot] = { ...state.y[slot], src: result.eqSrc, on: true }
  return { ...result, n: xs.length }
}

export function command({ value: kind, args, pos }, state, evaluate) {
  try {
    if (kind === 'DiagnosticOn' || kind === 'DiagnosticOff') {
      arity(args, 0)
      state.mode.statDiagnostics = kind === 'DiagnosticOn'
    } else if (kind === 'ClrAllLists') {
      arity(args, 0)
      for (const key of Object.keys(state.lists)) state.lists[key] = []
    } else if (kind === 'ClrList') {
      arity(args, 1, 999)
      for (const arg of args) check(arg.type === 'list' && !arg.args, 'SYNTAX', arg.pos)
      for (const arg of args) state.lists[arg.value] = []
    } else {
      const result = calculate(kind, args, state, evaluate)
      state.stat.lastResult = result
      return { ok: true, value: { type: 'stat', kind, result }, text: '' }
    }
    return { ok: true, value: null, text: 'Done' }
  } catch (e) {
    e.pos ??= pos
    throw e
  }
}
