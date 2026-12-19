import { check, real } from './errors.js'

const statFields = {
  'x̄': 'mean', 'Σx': 'sumX', 'Σx²': 'sumX2', Sx: 'Sx', 'σx': 'sx', n: 'n',
  minX: 'minX', maxX: 'maxX', 'Q₁': 'Q1', Med: 'Med', 'Q₃': 'Q3',
  'ȳ': 'meanY', 'Σy': 'sumY', 'Σy²': 'sumY2', Sy: 'Sy', 'σy': 'sy', 'Σxy': 'sumXY',
  minY: 'minY', maxY: 'maxY', x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2', x3: 'x3', y3: 'y3',
  a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', r: 'r', 'r²': 'r2', 'R²': 'R2'
}
const windowFields = ['Xmin', 'Xmax', 'Xscl', 'Ymin', 'Ymax', 'Yscl', 'Xres', 'TraceStep']
const tableFields = { TblStart: 'TblStart', 'ΔTbl': 'dTbl' }
// Graph dimensions are 265 × 165 pixels, including both endpoints.
const deltas = { 'ΔX': ['X', 264], 'ΔY': ['Y', 164] }
const names = [...Object.keys(statFields), ...windowFields, ...Object.keys(tableFields), ...Object.keys(deltas)]
export const systemPattern = new RegExp(names.sort((a, b) => b.length - a.length).join('|'), 'y')

export function readSystem(state, name) {
  const { window: win, table, stat } = state
  if (name in tableFields) return table[tableFields[name]]
  if (name in deltas) {
    const [axis, count] = deltas[name]
    return (win[axis + 'max'] - win[axis + 'min']) / count
  }
  if (name === 'TraceStep') return win.TraceStep ?? readSystem(state, 'ΔX')
  if (windowFields.includes(name)) return win[name]
  const r = stat.lastResult, key = statFields[name]
  const value = r?.[key] ?? r?.params?.[key] ?? (name === 'x̄' ? r?.meanX : undefined)
  check(value != null, 'UNDEFINED')
  return value
}

export function storeSystem(state, name, value) {
  check(typeof value === 'number', 'DATA TYPE')
  if (name in tableFields) state.table[tableFields[name]] = value
  else if (name in deltas) {
    const [axis, count] = deltas[name]
    state.window[axis + 'max'] = real(state.window[axis + 'min'] + count * value)
  } else {
    check(windowFields.includes(name), 'INVALID')
    state.window[name] = value
  }
}
