import { registerApp } from './index.js'
import { Menu } from '../menu.js'
import { EditLine } from '../editline.js'
import { COLORS } from '../screen.js'
import { check } from '../../engine/errors.js'
import { parse } from '../../engine/parse.js'
import { boxRow, centered, changeWindow, clamp, cols, curves, dx, dy, isXY, number, plots, rows, tracePoints, validWindow, yAt } from './graph-math.js'
import { listLabel } from '../util.js'
import { drawings, tangentAt, tangentLabel } from '../draw.js'
import { drawGraph } from './graph-draw.js'

const limits = ['Left Bound?', 'Right Bound?', 'Guess?']
const prompts = {
  value: ['X='], zero: limits, minimum: limits, maximum: limits,
  intersect: ['First curve?', 'Second curve?', 'Guess?'], 'dy/dx': ['X='],
  '∫f(x)dx': ['Lower Limit?', 'Upper Limit?']
}

// DRAW 5:Tangent( on the graph: pick the point (arrows or a typed X), ENTER draws the tangent.
const drawPrompts = { 'Tangent(': ['X='] }

// The first lazy open must replace the loading screen. Subsequent opens
// behave as overlays so CLEAR returns to the previous app.
export function graphMenu(calc, id, tabs) {
  const menu = new Menu({ id, tabs })
  menu.id = id
  menu.overlay = !calc.app?.placeholder
  menu.enter = () => {
    menu.overlay = true
    menu.tab = menu.index = menu.top = 0
  }
  return menu
}

registerApp('calc', calc => graphMenu(calc, 'calc', [
  { name: 'CALCULATE', items: Object.keys(prompts).map(label => ({
    label, run(calc) {
      const current = calc.app
      // A new CALC search starts in Y= order, even after intersect finished on its second curve.
      const x = current?.id === 'graph' && current.cursor ? current.x : undefined
      calc.open('graph', { op: label, x })
    }
  })) }
]))

function zoomAt(calc, app) {
  const { zoom, x, y, anchor } = app
  const w = calc.state.window
  if (zoom === 'ZBox') {
    if (!anchor) { app.anchor = { x, y }; return }
    changeWindow(calc.state, { Xmin: Math.min(x, anchor.x), Xmax: Math.max(x, anchor.x),
      Ymin: Math.min(y, anchor.y), Ymax: Math.max(y, anchor.y) })
  } else if (zoom === 'ZInteger') {
    changeWindow(calc.state, { ...centered(Math.round(x), Math.round(y), cols, rows), Xscl: 10, Yscl: 10 })
  } else {
    const factor = zoom === 'Zoom In' ? 0.25 : 4
    changeWindow(calc.state, centered(x, y, (w.Xmax - w.Xmin) * factor, (w.Ymax - w.Ymin) * factor))
  }
  calc.open('graph')
}

// Snap round-off at the axes and edges. In particular 132 steps from
// center must reach Xmax exactly, and only the next step should pan.
function advance(value, delta, lo, hi) {
  const next = value + delta
  const tolerance = Math.abs(delta) * 1e-10
  for (const target of [lo, hi, 0]) {
    if (Math.abs(next - target) < tolerance) return target
  }
  return next
}

function coordinates(calc, x, y) {
  const fmt = v => Number.isFinite(v) ? calc.engine.format(v, calc.state) : ''
  if (calc.state.format.polar) {
    const angle = Math.atan2(y, x) * (calc.state.mode.angle === 'DEGREE' ? 180 / Math.PI : 1)
    return 'R=' + fmt(Math.hypot(x, y)) + ' θ=' + fmt(angle)
  }
  return 'X=' + fmt(x) + ' Y=' + fmt(y)
}

// A stat plot's label while tracing: P1:L₁,L₂ (Xlist, then Ylist or the Freq list).
const plotLabel = p => 'P' + p.n + ':' + listLabel(p.xlist) +
  (isXY(p.type) ? ',' + listLabel(p.ylist) : p.freqList ? ',' + listLabel(p.freqList) : '')

registerApp('graph', () => ({
  get description() {
    if (this.cursor) return ''
    return ['Graph', ...this.curves.map(c => 'Y' + c.n + '=' + c.src), ...this.plots.map(plotLabel)].join('\n')
  },
  get static() { return !this.editor || (this.editor.isEmpty && this.prompt !== 'X=') },
  invalidate() { this.paths = null },
  enter(calc, { trace, zoom, op, x, n }) {
    this.invalidate()
    const state = calc.state, w = state.window
    this.curves = curves(state)
    this.plots = []
    this.targets = this.curves
    this.selected = this.editor = null
    this.zoom = zoom
    this.cursor = !!zoom
    this.x = x ?? (w.Xmin + w.Xmax) / 2
    this.y = (w.Ymin + w.Ymax) / 2
    this.anchor = this.result = this.first = null
    this.bounds = []
    this.shade = false
    this.op = op
    this.stage = 0
    if (!validWindow(w)) return calc.error('WINDOW RANGE', { goto: () => calc.open('window') })
    if (op && (!this.curves.length || (op === 'intersect' && this.curves.length < 2))) return calc.error('INVALID')
    for (const curve of this.curves) {
      try {
        const lines = parse(curve.src)
        check(lines.length === 1 && !lines[0].targets.length, 'SYNTAX')
      } catch (e) {
        return calc.error(e, { goto: () => calc.open('yeditor', { n: curve.n, pos: e.pos }) })
      }
    }
    try {
      this.plots = plots(state)
      if (this.plots.some(p => p.type === 'HISTOGRAM')) check(w.Xscl > 0, 'WINDOW RANGE')
    } catch (e) { return calc.error(e, { goto: () => calc.open('statplot') }) }
    // TRACE visits the stat plots first, then the functions; CALC operations use functions only
    if (trace && !op) this.targets = [...this.plots, ...this.curves]
    if (op || trace) this.select(calc, this.curves.find(c => c.n === n) ?? this.targets[0])
    if (calc.screen.canvas && typeof requestAnimationFrame === 'function') {
      this.busy = true
      requestAnimationFrame(() => requestAnimationFrame(() => {
        this.busy = false
        if (calc.app === this) calc.render()
      }))
    }
  },

  get prompt() { return (prompts[this.op] ?? drawPrompts[this.op])?.[this.stage] },

  /** Put the trace cursor on a function or a stat plot (a plot starts at its first point; a box plot at Med). */
  select(calc, target) {
    this.selected = target ?? null
    this.cursor = !!(this.zoom || target)
    this.editor = target && !target.xs ? new EditLine() : null
    this.points = null
    if (!target) return
    if (!target.xs) { this.y = target.f(this.x); return }
    const w = calc.state.window
    const fmt = v => calc.engine.format(v, calc.state)
    this.points = tracePoints(target, w, yAt(w, boxRow(this.plots.indexOf(target), this.plots.length)), fmt)
    this.index = Math.max(0, this.points.findIndex(pt => pt.name === 'Med'))
    this.point()
  },

  point() {
    const pt = this.points[this.index]
    if (pt) { this.x = pt.x; this.y = pt.y }
  },

  move(calc, cmd) {
    const w = calc.state.window
    const horizontal = cmd === 'left' || cmd === 'right'
    const dir = cmd === 'left' || cmd === 'up' ? -1 : 1
    this.cursor = true
    if (this.result) {
      this.result = null
      this.shade = false
      this.bounds = []
    }
    if (!this.selected) {
      if (horizontal) this.x = clamp(advance(this.x, dir * dx(w), w.Xmin, w.Xmax), w.Xmin, w.Xmax)
      else this.y = clamp(advance(this.y, -dir * dy(w), w.Ymin, w.Ymax), w.Ymin, w.Ymax)
      return
    }
    if (!horizontal && !this.op) {
      const index = this.targets.indexOf(this.selected)
      return this.select(calc, this.targets[(index + dir + this.targets.length) % this.targets.length])
    }
    if (this.points) {
      this.index = clamp(this.index + dir, 0, this.points.length - 1)
      return this.point()
    }
    if (horizontal) {
      this.x = advance(this.x, dir * (w.TraceStep ?? dx(w)), w.Xmin, w.Xmax)
      if (this.x < w.Xmin || this.x > w.Xmax) {
        const shift = dir * Math.max((w.Xmax - w.Xmin) / 2, w.TraceStep ?? 0)
        w.Xmin += shift
        w.Xmax += shift
      }
    } else if (!this.stage || this.prompt === 'Second curve?') {
      const index = this.curves.indexOf(this.selected)
      this.selected = this.curves[(index + dir + this.curves.length) % this.curves.length]
    }
    this.y = this.selected.f(this.x)
  },

  accept(calc) {
    if (this.points) return                       // a stat plot: ENTER has nothing to accept
    const w = calc.state.window, numeric = calc.engine.numeric
    const { f } = this.selected
    if (!this.editor.isEmpty) {
      const v = number(this.editor.text(), calc.state)
      check(v >= w.Xmin && v <= w.Xmax, this.prompt === 'Guess?' ? 'BAD GUESS' : 'INVALID')
      this.x = v
      this.editor.clear()
    }
    if (this.result) {
      this.shade = false
      this.bounds = []
    }
    let x = this.x, y = f(x)
    this.y = y
    if (this.prompt === 'First curve?') {
      this.first = this.selected
      this.move(calc, 'down')
      this.stage++
      return
    }
    if (this.prompt === 'Second curve?') {
      check(this.first !== this.selected, 'INVALID')
      this.stage++
      return
    }
    if (this.prompt?.endsWith('Bound?') || this.prompt?.endsWith('Limit?')) {
      if (this.prompt === 'Right Bound?') check(x > this.bounds[0], 'WINDOW RANGE')
      this.bounds.push(x)
      this.stage++
      if (this.prompt) return
    }
    const [a, b] = this.bounds
    const fmt = value => calc.engine.format(value, calc.state)
    let label = '', coords
    switch (this.op) {
      case 'Tangent(': {
        const line = tangentAt(calc, f, x)
        drawings(calc.state).push({ type: 'tangent', ...line })
        label = tangentLabel(calc, line.m, line.b)
        coords = 'X=' + fmt(x)                    // the CE shows X and the equation, not Y
        break
      }
      case 'zero':
        x = numeric.findZero(f, a, b, x)
        y = 0
        label = 'Zero'
        break
      case 'minimum': case 'maximum': {
        check(x >= a && x <= b && Number.isFinite(y), 'BAD GUESS')
        const min = this.op === 'minimum'
        const point = min ? numeric.findMin(f, a, b) : numeric.findMax(f, a, b)
        x = point.x
        y = point.y
        label = min ? 'Minimum' : 'Maximum'
        break
      }
      case 'intersect': {
        const point = numeric.intersect(this.first.f, f, w.Xmin, w.Xmax, x)
        x = point.x
        y = point.y
        label = 'Intersection'
        break
      }
      case 'dy/dx':
        label = 'dy/dx=' + fmt(numeric.derivative(f, x))
        break
      case '∫f(x)dx':
        label = '∫f(x)dx=' + fmt(numeric.integrate(f, a, b))
        this.shade = true
        break
    }
    check(Number.isFinite(y) || this.shade, 'INVALID')
    this.x = calc.state.vars.X = x
    if (Number.isFinite(y)) calc.state.vars.Y = y
    this.y = y
    this.result = { label, x, y, coords }
    this.op = null
    this.stage = 0
  },

  key(calc, { cmd }) {
    if (cmd === 'clear') {
      if (this.editor && !this.editor.isEmpty) this.editor.clear()
      else calc.open('graph')
    } else if (cmd === 'enter') {
      if (this.zoom) zoomAt(calc, this)
      else if (this.selected) this.accept(calc)
    } else if (['up', 'down', 'left', 'right'].includes(cmd)) {
      if (this.editor && !this.editor.isEmpty) return false
      this.move(calc, cmd)
    } else return false
    return true
  },

  render(calc, s) {
    drawGraph(s, calc.state, this)
    const f = calc.state.format
    if (this.busy) s.fillRect(303, 35, 9, 9)
    if (this.selected && f.expr) {
      const { n, src, color } = this.selected
      s.graphText(-1, (this.points ? plotLabel(this.selected) : 'Y' + n + '=' + src).slice(0, 33), { color })
    }
    if (!this.cursor) return
    if (this.points) {
      const text = this.points[this.index]?.text ?? ''
      if (f.coords) s.textPx(4, 219, text, { font: text.length > 26 ? 'small' : 'large', color: COLORS.BLACK })
      return
    }
    const message = this.result?.label || this.prompt || this.zoom
    if (message && message !== 'X=') s.textPx(4, 204, message, { font: 'small' })
    if (this.editor && (!this.editor.isEmpty || this.prompt === 'X=')) {
      s.editLine(this.editor, { x: 4, y: 219, prefix: 'X=', cols: 26 })
    } else if (!this.shade && (f.coords || this.result)) {
      const text = this.result?.coords ?? coordinates(calc, this.x, this.y)
      s.textPx(4, 219, text, { font: text.length > 26 ? 'small' : 'large', color: COLORS.BLACK })
    }
  }
}))
