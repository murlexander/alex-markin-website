// DRAW instructions (2nd prgm). Drawings sit on top of the graph and are temporary, as on the
// calculator: they stay until ClrDraw, or until something that replots the graph changes (a Y=
// function, the window, the format, a stat plot, the angle mode).
//
// state.draw = { key, items }, where key identifies the graph the items were drawn on and an item
// is one of
//   { type: 'tangent', m, b }                      y = mX + b across the window
//   { type: 'function' | 'inverse', src }          DrawF / DrawInv of an expression in X
//   { type: 'shade', lower, upper, left, right, pattern, res }
//   { type: 'line', x1, y1, x2, y2 } | { type: 'horizontal', y } | { type: 'vertical', x }
//   { type: 'circle', x, y, r }

import { parse } from '../engine/parse.js'
import { numberFrom } from './util.js'

const drawKey = s => JSON.stringify([s.y, s.window, s.format, s.plots, s.mode.angle, s.mode.graph])

/** The drawings that belong to the graph as it is now (read only). */
export function currentDrawings(state) {
  return state.draw?.key === drawKey(state) ? state.draw.items : []
}

/** The list to add a drawing to; drawings from an earlier graph are dropped first. */
export function drawings(state) {
  const key = drawKey(state)
  if (state.draw?.key !== key) state.draw = { key, items: [] }
  return state.draw.items
}

export function clearDrawings(state) { delete state.draw }

/** 'y=4X-4' as shown under the graph after Tangent(. */
export function tangentLabel(calc, m, b) {
  const fmt = v => calc.engine.format(v, calc.state)
  return 'y=' + fmt(m) + 'X' + (b < 0 ? '-' + fmt(-b) : '+' + fmt(b))
}

/** Slope and intercept of the tangent to f at x. Throws { error } when f is not smooth there. */
export function tangentAt(calc, f, x) {
  const y = f(x), m = calc.engine.numeric.derivative(f, x)
  if (!Number.isFinite(y) || !Number.isFinite(m)) throw { error: 'INVALID', pos: 0 }
  return { m, b: y - m * x }
}

// Arguments split at top-level commas: [{ text, pos }]. A call's closing paren ends the list.
function splitArgs(text, offset) {
  const args = []
  let depth = 0, start = 0, i = 0
  for (; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(' || ch === '{') depth++
    else if (ch === ')' || ch === '}') { if (--depth < 0) break }
    else if (ch === ',' && depth === 0) { args.push([start, i]); start = i + 1 }
  }
  if (text.slice(i + 1).trim()) throw { error: 'SYNTAX', pos: offset + i + 1 }
  if (text.slice(start, i).trim() || args.length) args.push([start, i])
  return args.map(([a, b]) => ({ text: text.slice(a, b).trim(), pos: offset + a }))
}

// An argument that is a function of X: it must be one expression.
function expression(arg) {
  try {
    const lines = parse(arg.text)
    if (lines.length !== 1 || lines[0].targets.length || lines[0].node.type === 'command') throw { pos: 0 }
  } catch (e) {
    throw { error: 'SYNTAX', pos: arg.pos + (e.pos ?? 0) }
  }
  return arg.text
}

function value(calc, arg) {
  try { return numberFrom(calc, arg.text) } catch (e) { throw { error: e.error ?? 'SYNTAX', pos: arg.pos + (e.pos ?? 0) } }
}

const count = (args, min, max, pos) => {
  if (args.length < min || args.length > max) throw { error: 'ARGUMENT', pos }
}

const COMMANDS = {
  'Tangent(': (calc, args, pos) => {
    count(args, 2, 2, pos)
    const src = expression(args[0]), x = value(calc, args[1])
    return { type: 'tangent', ...tangentAt(calc, calc.engine.compileExpr(src, calc.state, 'X'), x) }
  },
  'Shade(': (calc, args, pos) => {
    count(args, 2, 7, pos)
    const w = calc.state.window
    const [left = w.Xmin, right = w.Xmax, pattern = 1, res = 1] = args.slice(2, 6).map(a => value(calc, a))
    if (![1, 2, 3, 4].includes(pattern) || ![1, 2, 3, 4, 5, 6, 7, 8].includes(res)) throw { error: 'DOMAIN', pos }
    return { type: 'shade', lower: expression(args[0]), upper: expression(args[1]), left, right, pattern, res }
  },
  'Line(': (calc, args, pos) => {
    count(args, 4, 6, pos)
    const [x1, y1, x2, y2] = args.slice(0, 4).map(a => value(calc, a))
    return { type: 'line', x1, y1, x2, y2 }
  },
  'Circle(': (calc, args, pos) => {
    count(args, 3, 5, pos)
    const [x, y, r] = args.slice(0, 3).map(a => value(calc, a))
    if (r < 0) throw { error: 'DOMAIN', pos }
    return { type: 'circle', x, y, r }
  },
  DrawInv: (calc, args, pos) => { count(args, 1, 2, pos); return { type: 'inverse', src: expression(args[0]) } },
  DrawF: (calc, args, pos) => { count(args, 1, 2, pos); return { type: 'function', src: expression(args[0]) } },
  Horizontal: (calc, args, pos) => { count(args, 1, 3, pos); return { type: 'horizontal', y: value(calc, args[0]) } },
  Vertical: (calc, args, pos) => { count(args, 1, 3, pos); return { type: 'vertical', x: value(calc, args[0]) } }
}

/**
 * Run a DRAW instruction typed on the home screen. Returns null when the line is not one,
 * 'done' for ClrDraw, 'graph' when something was drawn (the caller then shows the graph).
 * Throws { error, pos } for a bad instruction.
 */
export function runDraw(calc, line) {
  if (line === 'ClrDraw') { clearDrawings(calc.state); return 'done' }
  const name = Object.keys(COMMANDS).find(k => line.startsWith(k) && (k.endsWith('(') || /^(\s|$)/.test(line.slice(k.length))))
  if (!name) return null
  const args = splitArgs(line.slice(name.length), name.length)
  const item = COMMANDS[name](calc, args, name.length)
  drawings(calc.state).push(item)
  return 'graph'
}
