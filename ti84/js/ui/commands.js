// Home-screen commands the maths engine does not own: mode setters, history, stat plots and the
// stat editor's columns, the DRAW instructions, and the STAT CALC commands (which show a results
// screen). Everything else goes to the engine.

import { STAT_CALC_KINDS } from './apps/menus.js'
import { runStatCalc } from './apps/stat-calc.js'
import { setUpEditor } from './apps/stat-edit.js'
import { runDraw } from './draw.js'
import { listKey } from './util.js'

export { listKey, listLabel } from './util.js'

const setMode = (key, value) => calc => { calc.state.mode[key] = value }
const allY = on => calc => { for (const y of Object.values(calc.state.y)) y.on = on }
const payments = begin => calc => { (calc.state.tvm ??= {}).begin = begin }

const SIMPLE = {
  Radian: setMode('angle', 'RADIAN'), Degree: setMode('angle', 'DEGREE'),
  Normal: setMode('notation', 'NORMAL'), Sci: setMode('notation', 'SCI'), Eng: setMode('notation', 'ENG'),
  Float: setMode('float', 'FLOAT'), Func: setMode('graph', 'FUNCTION'), Real: setMode('complex', 'REAL'),
  ClrAllLists: calc => { for (const k of Object.keys(calc.state.lists)) calc.state.lists[k] = [] },
  'Clear Entries': calc => { calc.state.history = [] },
  FnOn: allY(true), FnOff: allY(false), Pmt_End: payments(false), Pmt_Bgn: payments(true)
}

const done = { ok: true, value: null, text: 'Done' }
const fail = (error, pos = 0) => ({ ok: false, error, pos })
const after = (line, name) => line === name || line.startsWith(name + ' ')

/** Run one home-screen line. Returns the engine's result shape; `screen:true` means a result screen opened. */
export function runLine(calc, src) {
  const line = src.trim()
  if (SIMPLE[line]) { SIMPLE[line](calc); return { ...done, command: line } }
  if (line.startsWith('Fix')) {
    const n = Number(line.slice(3))
    if (!Number.isInteger(n) || n < 0 || n > 9 || line.length < 4) return fail('DOMAIN', 3)
    calc.state.mode.float = n
    return done
  }
  if (line.startsWith('ClrList')) {
    const keys = line.slice(7).split(',').map(listKey)
    if (keys.some(k => !k)) return fail('SYNTAX', 7)
    for (const k of keys) calc.state.lists[k] = []
    return done
  }
  // PlotsOff / PlotsOn [1,2,3]: with no plot number, every stat plot
  const plots = ['PlotsOff', 'PlotsOn'].find(name => after(line, name))
  if (plots) {
    const rest = line.slice(plots.length).trim()
    const which = rest ? rest.split(',').map(t => t.trim()) : ['1', '2', '3']
    if (which.some(n => !calc.state.plots[n])) return fail('DOMAIN', plots.length)
    for (const n of which) calc.state.plots[n].on = plots === 'PlotsOn'
    return done
  }
  // SetUpEditor [list,…]: the stat editor's columns; with no list, L₁…L₆ again
  if (line.startsWith('SetUpEditor')) {
    const rest = line.slice(11).trim()
    const keys = rest ? rest.split(',').map(listKey) : []
    if (keys.some(k => !k)) return fail('SYNTAX', 11)
    setUpEditor(calc.state, keys)
    return done
  }
  try {
    const drawn = runDraw(calc, line)
    if (drawn === 'done') return done
    if (drawn) {
      calc.open('graph')
      return { ok: true, value: null, text: '', screen: true }
    }
  } catch (e) {
    return fail(e.error ?? e.code ?? 'SYNTAX', e.pos ?? 0)
  }
  const kind = STAT_CALC_KINDS.find(k => line === k || line.startsWith(k + ' '))
  if (kind) {
    const args = line.slice(kind.length).trim().split(',').map(a => a.trim()).filter(Boolean)
    const store = /^Y[₀-₉]$/.test(args.at(-1) ?? '') ? args.pop() : ''
    const one = kind === '1-Var Stats'
    try {
      runStatCalc(calc, kind, { xlist: args[0] ?? 'L₁', ylist: one ? '' : args[1] ?? 'L₂', freq: (one ? args[1] : args[2]) ?? '', store })
    } catch (e) {
      return fail(e.error ?? e.code ?? 'INVALID', kind.length)
    }
    return { ok: true, value: null, text: '', screen: true }
  }
  try {
    // statistics, window, table and finance variables are engine tokens
    return calc.engine.evaluateLine(src, calc.state)
  } catch (e) {
    return fail(e.error ?? 'SYNTAX', e.pos ?? 0)
  }
}
