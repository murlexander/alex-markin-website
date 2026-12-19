import { parse } from './parse.js'
import { command } from './commands.js'
import { readSystem, storeSystem } from './system.js'
import { check, dimension, fail, real } from './errors.js'
import { apply, arity, asList, elementwise } from './functions.js'
import { format } from './format.js'
import * as numeric from './numeric.js'

const bindings = {
  fnInt: [4, 5], nDeriv: [3, 4], fMin: [4], fMax: [4], solve: [3, 4], 'Σ': [4], seq: [4, 5]
}

function context(state, readonly) {
  return { state, readonly, vars: Object.create(state.vars), active: new Set(),
    cache: new Map(), budget: { left: 500000 } }
}

function expression(src) {
  const lines = parse(src)
  check(lines.length === 1 && !lines[0].targets.length && lines[0].node.type !== 'command', 'SYNTAX')
  return lines[0].node
}

function yValue(key, x, ctx) {
  // The equals sign in Y= selects a curve for display. Hidden definitions
  // remain callable from other curves and from the home screen.
  const src = key === 'RegEQ'
    ? ctx.state.stat.RegEQ || ctx.state.stat.lastResult?.eqSrc
    : ctx.state.y[key]?.src
  check(src, 'UNDEFINED')
  check(!ctx.active.has(key), 'INVALID')
  if (!ctx.cache.has(src)) ctx.cache.set(src, expression(src))
  const inner = { ...ctx, vars: Object.create(ctx.vars), readonly: true }
  inner.vars.X = x
  ctx.active.add(key)
  try {
    return real(evaluate(ctx.cache.get(src), inner))
  } finally {
    ctx.active.delete(key)
  }
}

function bound(name, args, ctx) {
  arity(args, ...bindings[name])
  const [body, variable, ...rest] = args
  check(variable.type === 'var' || (variable.type === 'system' && variable.value === 'n'), 'ARGUMENT', variable.pos)
  const [a, b, step] = rest.map(node => evaluate(node, ctx))
  real(a)
  if (name !== 'solve' && b !== undefined) real(b)
  if (step !== undefined) real(step)
  const inner = { ...ctx, vars: Object.create(ctx.vars), readonly: true }
  function f(x) {
    inner.vars[variable.value] = x
    return real(evaluate(body, inner))
  }
  switch (name) {
    case 'fnInt': return numeric.integrate(f, a, b, step)
    case 'nDeriv': return numeric.derivative(f, a, b)
    case 'fMin': return numeric.findMin(f, a, b).x
    case 'fMax': return numeric.findMax(f, a, b).x
    case 'solve': {
      if (b !== undefined) check(asList(b).length === 2, 'INVALID DIM')
      return numeric.solve(x => {
        try { return f(x) } catch (e) {
          if (['DIVIDE BY 0', 'DOMAIN', 'NONREAL ANSWERS', 'OVERFLOW'].includes(e.code)) return NaN
          throw e
        }
      }, a, b?.[0], b?.[1])
    }
    default: {
      const by = step ?? 1
      check(by !== 0 && (b - a) / by >= 0)
      const n = Math.floor((b - a) / by + 1e-12) + 1
      if (name === 'seq') return Array.from({ length: dimension(n) }, (_, i) => f(a + by * i))
      check(n <= 500000, 'TOL NOT MET')
      let result = 0
      for (let i = 0; i < n; i++) result += f(a + i)
      return result
    }
  }
}

function listCommand(name, args, ctx) {
  check(!ctx.readonly, 'INVALID')
  if (name === 'Fill') arity(args, 2)
  else arity(args, 1, 999)
  const lists = (name === 'Fill' ? args.slice(1) : args).map(node => {
    check(node.type === 'list' && !node.args, 'DATA TYPE', node.pos)
    return asList(evaluate(node, ctx))
  })
  const xs = lists[0]
  if (name === 'Fill') return xs.fill(real(evaluate(args[0], ctx)))
  check(lists.every(list => list.length === xs.length), 'DIM MISMATCH')
  const sign = name === 'SortA' ? 1 : -1
  const indices = xs.map((_, i) => i).sort((a, b) => sign * (xs[a] - xs[b]))
  for (const list of new Set(lists)) list.splice(0, list.length, ...indices.map(i => list[i]))
  return xs
}

function compute({ type, value, args, pos }, ctx) {
  const { state } = ctx
  switch (type) {
    case 'number': return value
    case 'var': return ctx.vars[value]
    case 'system':
      // Sequence and graph bindings shadow the sample size only within their body.
      if (value === 'n' && ctx.vars.n !== undefined) return ctx.vars.n
      return readSystem(state, value)
    case 'constant':
      switch (value) {
        case 'π': return Math.PI
        case 'ℯ': return Math.E
        case 'Ans': return state.ans
        case 'rand': return Math.random()
        case 'i': fail('NONREAL ANSWERS')
      }
      break
    case 'literal':
      dimension(args.length)
      return args.map(arg => real(evaluate(arg, ctx)))
    case 'list': {
      const list = state.lists[value]
      check(Array.isArray(list), 'UNDEFINED')
      if (!args) return list
      arity(args, 1)
      return elementwise(i => {
        check(dimension(i) <= list.length, 'INVALID DIM')
        return list[i - 1]
      }, [evaluate(args[0], ctx)])
    }
    case 'y':
      if (args) arity(args, 1)
      return elementwise(x => yValue(value, x, ctx), [args ? evaluate(args[0], ctx) : ctx.vars.X])
    case 'op':
    case 'call': {
      if (bindings[value]) return bound(value, args, ctx)
      if (['SortA', 'SortD', 'Fill'].includes(value)) return listCommand(value, args, ctx)
      if (value === 'piecewise') {
        arity(args, 2, Infinity)
        for (let i = 0; i < args.length; i += 2) {
          if (!args[i + 1] || real(evaluate(args[i + 1], ctx))) return evaluate(args[i], ctx)
        }
        fail('DOMAIN')
      }
      if (value.startsWith('►') || value === 'Un/d') {
        const x = evaluate(args[0], ctx)
        ctx.conversion = value
        return x
      }
      const values = args.map((arg, i) => {
        if (arg.type === 'tail' && value === 'invNorm' && i === args.length - 1) return arg.value
        return evaluate(arg, ctx)
      })
      return apply(value, values, state.mode, state)
    }
  }
  fail('SYNTAX', pos)
}

function evaluate(node, ctx) {
  check(--ctx.budget.left >= 0, 'TOL NOT MET', node.pos)
  try {
    const value = compute(node, ctx)
    return Array.isArray(value) ? value : real(value)
  } catch (e) {
    e.pos ??= node.pos
    throw e
  }
}

const copy = value => Array.isArray(value) ? value.slice() : value

function store(target, value, ctx) {
  const { type, value: key, args, pos } = target
  const { state } = ctx
  if (type === 'var') {
    check(typeof value === 'number', 'DATA TYPE', pos)
    state.vars[key] = value
  } else if (type === 'system') {
    storeSystem(state, key, value)
  } else if (type === 'list') {
    if (args) {
      arity(args, 1)
      const index = dimension(evaluate(args[0], ctx))
      const list = state.lists[key] ?? []
      check(index <= list.length + 1, 'INVALID DIM', pos)
      list[index - 1] = real(value)
      state.lists[key] = list
    } else state.lists[key] = asList(value).slice()
  } else if (type === 'call' && key === 'dim') {
    arity(args, 1)
    const list = args[0]
    check(list.type === 'list' && !list.args, 'DATA TYPE', pos)
    const old = state.lists[list.value] ?? []
    state.lists[list.value] = Array.from({ length: dimension(value, 0) }, (_, i) => old[i] ?? 0)
    return list.value
  } else if (type === 'y' && key !== 'RegEQ' && !args && typeof value === 'string') {
    state.y[key] = { ...state.y[key], src: value, on: true }
    return 'Y' + key
  } else fail('SYNTAX', pos)
  return key
}

export function evaluateLine(src, state) {
  try {
    const ctx = context(state, false)
    let stored, value, response
    for (const line of parse(src)) {
      ctx.conversion = stored = response = undefined
      if (line.node.type === 'command') {
        response = command(line.node, state, arg => evaluate(arg, { ...ctx, readonly: true }))
        continue
      }
      value = line.node.type === 'string' && line.targets.length ? line.node.value : evaluate(line.node, ctx)
      for (const target of line.targets) {
        try { stored = store(target, value, ctx) }
        catch (e) { e.pos ??= target.pos; throw e }
      }
      if (typeof value !== 'string') state.ans = copy(value)
    }
    if (response) return response
    const result = { ok: true, value: copy(value), text: format(value, state, ctx.conversion) }
    if (stored !== undefined) result.stored = stored
    return result
  } catch (e) {
    return { ok: false, error: e.code ?? 'SYNTAX', pos: e.pos ?? 0 }
  }
}

export function compileExpr(src, state, varName = 'X') {
  try {
    const node = expression(src)
    const ctx = context(state, true)
    return x => {
      ctx.vars[varName] = x
      ctx.budget.left = 500000
      try { return real(evaluate(node, ctx)) } catch { return NaN }
    }
  } catch { return () => NaN }
}

export function evalY(n, x, state) {
  if (!state.y[n]?.on) return NaN
  try { return yValue(String(n), x, context(state, true)) } catch { return NaN }
}
