import { GRAPH, COLORS } from '../screen.js'
import { compileExpr, evaluateLine, stats } from '../../engine/index.js'
import { check } from '../../engine/errors.js'

export const YS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]
export const palette = ['BLUE', 'RED', 'BLACK', 'MAGENTA', 'GREEN', 'ORANGE', 'BROWN', 'NAVY', 'LTBLUE', 'YELLOW']
export const yColor = n => COLORS[palette[YS.indexOf(n)]]
export const yLabel = n => 'Y' + '₀₁₂₃₄₅₆₇₈₉'[n]
export const cols = GRAPH.w - 1, rows = GRAPH.h - 1
export const dx = w => (w.Xmax - w.Xmin) / cols
export const dy = w => (w.Ymax - w.Ymin) / rows
export const xAt = (w, i) => w.Xmin + i * dx(w)
export const yAt = (w, j) => w.Ymax - j * dy(w)
export const col = (w, x) => (x - w.Xmin) / dx(w)
export const row = (w, y) => (w.Ymax - y) / dy(w)
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

export function validWindow(w) {
  return [dx(w), dy(w)].every(v => Number.isFinite(v) && v > 0) &&
    w.Xscl >= 0 && w.Yscl >= 0 && Number.isInteger(w.Xres) && w.Xres >= 1 && w.Xres <= 8
}

export function changeWindow(state, values) {
  const next = { ...state.window, ...values }
  check(validWindow(next), 'WINDOW RANGE')
  if (next.TraceStep == null) delete next.TraceStep
  state.previousWindow = { ...state.window }
  state.window = next
}

// Field expressions must leave Ans, stored variables and lists alone.
export function number(text, state) {
  const res = evaluateLine(text, { ...state, vars: { ...state.vars }, y: { ...state.y },
    lists: structuredClone(state.lists) })
  if (!res.ok) throw res
  check(Number.isFinite(res.value), 'DATA TYPE')
  return res.value
}

const cache = new WeakMap()
export function curves(state) {
  if (!cache.has(state)) cache.set(state, {})
  const byId = cache.get(state)
  const mode = JSON.stringify(state.mode)
  return YS.filter(n => state.y[n].on && state.y[n].src).map(n => {
    const src = state.y[n].src
    if (byId[n]?.src !== src || byId[n].mode !== mode) {
      byId[n] = { n, src, mode, color: yColor(n), f: compileExpr(src, state, 'X') }
    }
    return byId[n]
  })
}

export const isXY = type => type === 'SCATTER' || type === 'XYLINE'

// The plots that are On, with their data: xs, ys (XY types) and freq (the others: the
// frequencies, undefined when Freq is 1; freqList keeps the list's name).
export function plots(state) {
  return Object.entries(state.plots).filter(([, p]) => p.on).map(([n, p]) => {
    const xs = state.lists[p.xlist], ys = state.lists[p.ylist]
    check(xs?.length, 'INVALID DIM')
    let freq
    if (isXY(p.type)) check(xs.length === ys?.length, 'DIM MISMATCH')
    else if (p.freq) {
      freq = state.lists[p.freq]
      check(freq?.length === xs.length, 'DIM MISMATCH')
      check(freq.every(f => f >= 0), 'STAT')
    }
    return { ...p, n: Number(n), xs, ys, freq, freqList: freq && p.freq, color: COLORS[p.color ?? palette[n - 1]] }
  })
}

/** Bins of width Xscl from Xmin: [[left edge, count], …] in order; freq weights each value. */
export function histogram(xs, w, freq) {
  check(w.Xscl > 0, 'WINDOW RANGE')
  const bins = new Map()
  xs.forEach((x, i) => {
    const index = Math.floor((x - w.Xmin) / w.Xscl)
    const f = freq?.[i] ?? 1
    if (f && x >= w.Xmin && x <= w.Xmax) bins.set(index, (bins.get(index) ?? 0) + f)
  })
  return [...bins].sort(([a], [b]) => a - b).map(([i, count]) => [w.Xmin + i * w.Xscl, count])
}

export function boxStats({ xs, type, freq }) {
  const { Q1, Med, Q3 } = stats.oneVar(xs, freq)
  const used = freq ? xs.filter((_, i) => freq[i]) : xs
  const fence = type === 'MODBOX' ? 1.5 * (Q3 - Q1) : Infinity
  const inside = x => x >= Q1 - fence && x <= Q3 + fence
  const points = used.filter(inside)
  return { low: Math.min(...points), Q1, Med, Q3, high: Math.max(...points),
    outliers: [...new Set(used.filter(x => !inside(x)))].sort((a, b) => a - b) }
}

/**
 * The points TRACE visits on a stat plot, left to right, each { x, y, text }: scatter and xyLine
 * in list order; a histogram bar by bar (top centre); a box plot minX, Q1, Med, Q3, maxX (and a
 * modified box plot's outliers). `boxY` is the y of the box's centre line.
 */
export function tracePoints(p, w, boxY, fmt = String) {
  if (isXY(p.type)) return p.xs.map((x, i) => ({ x, y: p.ys[i], text: 'X=' + fmt(x) + ' Y=' + fmt(p.ys[i]) }))
  if (p.type === 'HISTOGRAM') {
    return histogram(p.xs, w, p.freq).map(([left, n]) => ({ x: left + w.Xscl / 2, y: n,
      text: 'min=' + fmt(left) + ' max<' + fmt(left + w.Xscl) + ' n=' + fmt(n) }))
  }
  const b = boxStats(p)
  const at = (x, name) => ({ x, y: boxY, text: name + '=' + fmt(x), name })
  return [...b.outliers.filter(x => x < b.Q1).map(x => at(x, 'X')), at(b.low, 'minX'), at(b.Q1, 'Q1'), at(b.Med, 'Med'),
    at(b.Q3, 'Q3'), at(b.high, 'maxX'), ...b.outliers.filter(x => x > b.Q3).map(x => at(x, 'X'))]
}

/** Row (in graph pixels from the top) of plot i's box when n plots are on. */
export const boxRow = (i, n) => Math.round(rows * (i + 1) / (n + 1))

function extent(data, margin = 0.1) {
  check(data.length, 'INVALID')
  const min = Math.min(...data), max = Math.max(...data)
  const pad = (max - min) * margin || (max === min ? Math.max(1, Math.abs(min) / 10) : 0)
  return [min - pad, max + pad]
}

function zoomStat(state) {
  const selected = plots(state)
  const [Xmin, Xmax] = extent(selected.flatMap(p => p.freq ? p.xs.filter((_, i) => p.freq[i]) : p.xs))
  const Xscl = (Xmax - Xmin) / 10
  const data = selected.flatMap(p => {
    if (isXY(p.type)) return p.ys
    if (p.type === 'HISTOGRAM') return [0, ...histogram(p.xs, { Xmin, Xmax, Xscl }, p.freq).map(b => b[1])]
    return []
  })
  const [Ymin, Ymax] = data.length ? extent(data) : [-1, 1]
  return { Xmin, Xmax, Xscl, Ymin, Ymax, Yscl: (Ymax - Ymin) / 10 }
}

export function centered(x, y, width, height) {
  return { Xmin: x - width / 2, Xmax: x + width / 2, Ymin: y - height / 2, Ymax: y + height / 2 }
}

export function zoomWindow(name, state) {
  const w = state.window
  const x = (w.Xmin + w.Xmax) / 2, y = (w.Ymin + w.Ymax) / 2
  switch (name) {
    case 'ZStandard': return { ...centered(0, 0, 20, 20), Xscl: 1, Yscl: 1, Xres: 1, TraceStep: null }
    case 'ZDecimal': return { ...centered(0, 0, 13.2, 8.2), Xscl: 1, Yscl: 1 }
    case 'ZTrig': {
      const unit = state.mode.angle === 'DEGREE' ? 1 : Math.PI / 180
      return { ...centered(0, 0, 705 * unit, 8), Xscl: 90 * unit, Yscl: 1 }
    }
    case 'ZSquare': {
      const unit = Math.max(dx(w), dy(w))
      return centered(x, y, cols * unit, rows * unit)
    }
    case 'ZQuadrant1': return { ...centered(5, 5, 10, 10), Xscl: 1, Yscl: 1 }
    case 'ZFrac1/2': return { ...centered(0, 0, cols / 2, rows / 2), Xscl: 5, Yscl: 5 }
    case 'ZoomStat': return zoomStat(state)
    case 'ZoomFit': {
      const values = curves(state).flatMap(({ f }) =>
        Array.from({ length: cols + 1 }, (_, i) => f(xAt(w, i))).filter(Number.isFinite))
      const [Ymin, Ymax] = extent(values, 0)
      return { Ymin, Ymax }
    }
    case 'ZPrevious': case 'ZoomRcl': {
      const saved = name === 'ZPrevious' ? state.previousWindow : state.storedWindow
      check(saved, 'INVALID')
      return { TraceStep: null, ...saved }
    }
    default: check(false, 'INVALID')
  }
}
