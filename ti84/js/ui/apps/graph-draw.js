import { COLORS, GRAPH } from '../screen.js'
import { boxRow, boxStats, clamp, col, cols, histogram, isXY, row, rows, xAt, yAt } from './graph-math.js'
import { compileExpr } from '../../engine/index.js'
import { currentDrawings } from '../draw.js'

const { x: left, y: top, w: width, h: height } = GRAPH
const right = left + cols, bottom = top + rows
const px = (w, x) => left + Math.round(col(w, x))
const py = (w, y) => top + Math.round(row(w, y))

// Thin out ticks when a large zoom would put several at the same pixel.
function ticks(lo, hi, scale, size) {
  if (!scale || !Number.isFinite((hi - lo) / scale)) return []
  const step = scale * Math.max(1, Math.ceil(3 * (hi - lo) / scale / size))
  const start = Math.ceil(lo / step)
  const count = clamp(Math.floor(hi / step) - start + 1, 0, size)
  return Array.from({ length: count }, (_, i) => (start + i) * step)
}

function axes(s, { window: w, format: f }) {
  const x = px(w, 0), y = py(w, 0)
  const xs = ticks(w.Xmin, w.Xmax, w.Xscl, cols).map(t => px(w, t))
  const ys = ticks(w.Ymin, w.Ymax, w.Yscl, rows).map(t => py(w, t))
  if (f.grid === 'line') {
    for (const i of xs) s.line(i, top, i, bottom, COLORS.LTGRAY)
    for (const j of ys) s.line(left, j, right, j, COLORS.LTGRAY)
  } else if (f.grid) {
    for (const i of xs) for (const j of ys) s.pixel(i, j, COLORS.GRAY)
  }
  if (!f.axes) return
  if (x >= left && x <= right) {
    s.line(x, top, x, bottom)
    for (const j of ys) s.line(x - 2, j, x + 2, j)
    if (f.labels) s.textPx(Math.min(x + 4, right - 8), top, 'Y', { font: 'small' })
  }
  if (y >= top && y <= bottom) {
    s.line(left, y, right, y)
    for (const i of xs) s.line(i, y - 2, i, y + 2)
    if (f.labels) s.textPx(right - 9, Math.max(top, y - 15), 'X', { font: 'small' })
  }
}

// A pole may fall between samples. A steep straight line still passes through
// its midpoint, whereas a pole moves away from both endpoints or is undefined.
function crossesPole(f, a, b, u, v, span) {
  if (Math.sign(u) === Math.sign(v) || Math.abs(u - v) < span) return false
  const mid = f((a + b) / 2)
  return !Number.isFinite(mid) || mid < Math.min(u, v) || mid > Math.max(u, v)
}

export function segments(w, f) {
  const paths = []
  let path = [], lastX, lastY
  for (let i = 0; ; i = Math.min(cols, i + w.Xres)) {
    const x = xAt(w, i), y = f(x)
    if (!Number.isFinite(y) || (path.length && crossesPole(f, lastX, x, lastY, y, w.Ymax - w.Ymin))) {
      if (path.length) paths.push(path)
      path = []
    }
    if (Number.isFinite(y)) path.push([left + i, clamp(py(w, y), -1e5, 1e5)])
    lastX = x
    lastY = y
    if (i === cols) break
  }
  if (path.length) paths.push(path)
  return paths
}

function mark(s, x, y, { mark, color }) {
  if (mark === '□') s.strokeRect(x - 2, y - 2, 5, 5, color)
  else if (mark === '+') {
    s.line(x - 2, y, x + 2, y, color)
    s.line(x, y - 2, x, y + 2, color)
  } else s.circle(x, y, 1.5, color, { fill: true })
}

function plot(s, w, p, boxY) {
  const { type, xs, ys, color } = p
  if (isXY(type)) {
    const points = xs.map((x, i) => [px(w, x), py(w, ys[i])])
    if (type === 'XYLINE') s.polyline(points, color)
    for (const [x, y] of points) mark(s, x, y, p)
  } else if (type === 'HISTOGRAM') {
    for (const [x, n] of histogram(xs, w, p.freq)) {
      const l = px(w, x), r = px(w, x + w.Xscl), y = py(w, n)
      s.strokeRect(l, y, r - l + 1, py(w, 0) - y + 1, color)
    }
  } else {
    const { low, Q1, Med, Q3, high, outliers } = boxStats(p)
    const [l, a, m, b, r] = [low, Q1, Med, Q3, high].map(x => px(w, x))
    s.line(l, boxY, a, boxY, color)
    s.line(b, boxY, r, boxY, color)
    s.strokeRect(a, boxY - 12, b - a + 1, 25, color)
    for (const i of [l, m, r]) s.line(i, boxY - 12, i, boxY + 12, color)
    for (const x of outliers) mark(s, px(w, x), boxY, p)
  }
}

// Compiled DRAW expressions, per state and angle mode.
const compiled = new WeakMap()
function fn(state, src) {
  if (!compiled.has(state)) compiled.set(state, new Map())
  const cache = compiled.get(state), key = state.mode.angle + '|' + src
  if (!cache.has(key)) cache.set(key, compileExpr(src, state, 'X'))
  return cache.get(key)
}

const SHADE = '#a9c4f5'

// Shade(lower,upper,Xleft,Xright,pattern,patres): only where lower < upper. Pattern 1 is
// vertical lines, 2 horizontal, 3 and 4 the two diagonals; patres is the spacing in pixels.
function shadeBetween(s, state, { lower, upper, left: a, right: b, pattern, res }) {
  const w = state.window, lo = fn(state, lower), hi = fn(state, upper)
  for (let i = 0; i <= cols; i++) {
    const x = xAt(w, i)
    if (x < a || x > b) continue
    const u = lo(x), v = hi(x)
    if (!(u < v)) continue
    const j1 = clamp(py(w, v), top, bottom), j2 = clamp(py(w, u), top, bottom)
    if (pattern === 1) { if (i % res === 0) s.line(left + i, j1, left + i, j2, SHADE) } else {
      for (let j = j1; j <= j2; j++) {
        const t = pattern === 2 ? j : pattern === 3 ? left + i - j : left + i + j
        if (((t % res) + res) % res === 0) s.pixel(left + i, j, SHADE)
      }
    }
  }
}

// Everything drawn with the DRAW instructions; shading goes under the axes and curves.
function drawings(s, state, under) {
  const w = state.window, color = COLORS.BLUE
  const far = v => clamp(v, -1e5, 1e5)
  for (const d of currentDrawings(state)) {
    if ((d.type === 'shade') !== under) continue
    switch (d.type) {
      case 'shade': shadeBetween(s, state, d); break
      case 'tangent':
        s.line(left, far(py(w, d.m * w.Xmin + d.b)), right, far(py(w, d.m * w.Xmax + d.b)), color)
        break
      case 'function':
        for (const path of segments(w, fn(state, d.src))) s.polyline(path, color)
        break
      case 'inverse': {                       // X values on the y-axis, Y values on the x-axis
        const f = fn(state, d.src)
        let path = []
        for (let j = 0; j <= rows; j++) {
          const x = f(yAt(w, j))
          if (Number.isFinite(x)) path.push([far(px(w, x)), top + j])
          else { if (path.length > 1) s.polyline(path, color); path = [] }
        }
        if (path.length > 1) s.polyline(path, color)
        break
      }
      case 'line': s.line(far(px(w, d.x1)), far(py(w, d.y1)), far(px(w, d.x2)), far(py(w, d.y2)), color); break
      case 'horizontal': s.line(left, py(w, d.y), right, py(w, d.y), color); break
      case 'vertical': s.line(px(w, d.x), top, px(w, d.x), bottom, color); break
      case 'circle':
        s.polyline(Array.from({ length: 73 }, (_, k) => [far(px(w, d.x + d.r * Math.cos(k * Math.PI / 36))),
          far(py(w, d.y + d.r * Math.sin(k * Math.PI / 36)))]), color)
        break
    }
  }
}

export function drawGraph(s, state, app) {
  const { window: w, mode } = state
  const { x, y, bounds, shade, anchor, result, zoom, selected } = app
  s.setClip(left, top, width, height)
  if (shade) {
    const [a, b] = bounds
    for (let i = 0; i <= cols; i++) {
      const t = xAt(w, i)
      if (t < Math.min(a, b) || t > Math.max(a, b)) continue
      const value = selected.f(t)
      if (Number.isFinite(value)) s.line(left + i, py(w, 0), left + i, py(w, value), '#c1d6fa')
    }
  }
  drawings(s, state, true)
  axes(s, state)
  const style = mode.lineStyle ?? 'THICK', size = style.endsWith('THICK') ? 2 : 1
  // Sampling a nested nDeriv or fnInt is expensive. Reuse paths while moving the cursor.
  // Panning changes the window, and accepting a result can update variables used by a curve.
  const key = JSON.stringify([w, state.vars])
  if (!app.paths || app.pathKey !== key) {
    app.paths = app.curves.map(curve => segments(w, curve.f))
    app.pathKey = key
  }
  for (const [index, curve] of app.curves.entries()) {
    for (const path of app.paths[index]) {
      if (style.startsWith('DOT') || path.length === 1) {
        for (const [i, j] of path) s.pixel(i, j, curve.color, size)
      } else s.polyline(path, curve.color, size)
    }
  }
  app.plots.forEach((p, i) => plot(s, w, p, top + boxRow(i, app.plots.length)))
  drawings(s, state, false)
  if (!result) bounds.forEach((v, i) => {
    const j = py(w, selected.f(v))
    s.textPx(clamp(px(w, v) - 4, left, right - 7), Number.isFinite(j) && j > top + 24 ? top : bottom - 14,
      i ? '◄' : '►', { font: 'small', bg: COLORS.WHITE })
  })
  const cx = px(w, x), cy = py(w, y)
  if (anchor) {
    const ax = px(w, anchor.x), ay = py(w, anchor.y)
    s.strokeRect(Math.min(ax, cx), Math.min(ay, cy), Math.abs(cx - ax) + 1, Math.abs(cy - ay) + 1)
  }
  if (app.cursor && !shade && Number.isFinite(cy)) {
    const d = zoom ? 6 : 4
    s.line(cx - d, cy, cx + d, cy)
    s.line(cx, cy - d, cx, cy + d)
    if (selected) s.strokeRect(cx - 2, cy - 2, 5, 5)
  }
  s.setClip()
}
