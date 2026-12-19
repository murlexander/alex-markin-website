import { check, dimension, real } from './errors.js'
import { rounded } from './format.js'
import { logGamma } from './probability.js'
import { oneVar } from './stats.js'
import * as distr from './distr.js'
import { tvmCall, npv, irr } from './tvm.js'

export function arity(args, min, max = min) {
  check(args.length >= min && args.length <= max, 'ARGUMENT')
}

export function asList(value) {
  check(Array.isArray(value), 'DATA TYPE')
  return value
}

export function elementwise(fn, args) {
  const list = args.find(Array.isArray)
  if (!list) return fn(...args)
  for (const arg of args) {
    if (Array.isArray(arg)) check(arg.length === list.length, 'DIM MISMATCH')
  }
  return list.map((_, i) => real(fn(...args.map(x => Array.isArray(x) ? x[i] : x))))
}

function divide(x, y) {
  check(y !== 0, 'DIVIDE BY 0')
  return x / y
}
function power(x, y) {
  check(x !== 0 || y !== 0)
  check(x !== 0 || y >= 0, 'DIVIDE BY 0')
  check(x >= 0 || Number.isInteger(y), 'NONREAL ANSWERS')
  return x ** y
}
function root(n, x) {
  check(n !== 0, 'DIVIDE BY 0')
  if (x < 0 && Math.abs(n % 2) === 1) return -power(-x, 1 / n)
  return power(x, 1 / n)
}
function factorial(x) {
  check(x >= -.5 && Number.isInteger(2 * x))
  check(x < 70, 'OVERFLOW')
  if (!Number.isInteger(x)) return Math.exp(logGamma(x + 1))
  let p = 1
  for (let k = 2; k <= x; k++) p *= k
  return p
}
function selections(n, k, choose) {
  check(Number.isInteger(n) && Number.isInteger(k) && n >= k && k >= 0)
  if (choose) k = Math.min(k, n - k)
  let result = 1
  for (let i = 1; i <= k; i++) result = real(result * (n - i + 1) / (choose ? i : 1))
  return Math.round(result)
}
function gcd(a, b) {
  check(Number.isInteger(a) && Number.isInteger(b))
  while (b) [a, b] = [b, a % b]
  return Math.abs(a)
}
function log(x) {
  check(x >= 0, 'NONREAL ANSWERS')
  check(x > 0)
  return Math.log(x)
}
function inverse(x, fn) {
  check(Math.abs(x) <= 1, 'NONREAL ANSWERS')
  return fn(x)
}
function trig(x, scale, name) {
  const angle = x * scale
  // Test quarter turns in the original unit. Converting 990° to radians
  // first can put tan just to one side of its pole.
  const turns = scale === 1 ? x / (Math.PI / 2) : x / 90
  const quarters = Math.round(turns)
  if (Math.abs(turns - quarters) <= Number.EPSILON * Math.abs(turns)) {
    const index = (quarters % 4 + 4) % 4
    if (name === 'tan') { check(index % 2 === 0); return 0 }
    return (name === 'sin' ? [0, 1, 0, -1] : [1, 0, -1, 0])[index]
  }
  return Math[name](angle)
}

// Only cancel floating point noise relative to the operands, preserving
// genuinely tiny answers (especially probabilities entered with EE).
function add(a, b) {
  const sum = a + b
  return Math.abs(sum) < 1e-14 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : sum
}

const binary = {
  '+': add, '-': (x, y) => add(x, -y), '*': (x, y) => x * y, '/': divide, '^': power, 'ˣ√': root,
  nPr: (n, k) => selections(n, k, false), nCr: (n, k) => selections(n, k, true),
  '=': (x, y) => +(add(x, -y) === 0), '≠': (x, y) => +(add(x, -y) !== 0),
  '>': (x, y) => +(add(x, -y) > 0), '<': (x, y) => +(add(x, -y) < 0),
  '≥': (x, y) => +(add(x, -y) >= 0), '≤': (x, y) => +(add(x, -y) <= 0),
  and: (x, y) => +!!(x && y), or: (x, y) => +!!(x || y), xor: (x, y) => +(!!x !== !!y),
  gcd, lcm: (x, y) => Math.abs(x * y) / (gcd(x, y) || 1),
  remainder: (x, y) => { check(y !== 0, 'DIVIDE BY 0'); return x - Math.floor(x / y) * y },
  logBASE: (x, b) => divide(log(x), log(b)), min: Math.min, max: Math.max, 'R►Pr': Math.hypot
}
const unary = {
  conj: x => x, real: x => x, imag: () => 0,
  '⁻': x => -x, '²': x => x * x, '³': x => x ** 3, '⁻¹': x => divide(1, x), '!': factorial,
  '√': x => root(2, x), '³√': Math.cbrt, '10^': x => 10 ** x, 'ℯ^': Math.exp,
  abs: Math.abs, iPart: Math.trunc, fPart: x => x - Math.trunc(x), int: Math.floor,
  not: x => +!x, ln: log, log: x => log(x) / Math.LN10
}

function aggregate(name, args) {
  const [values, second, end] = args
  const xs = asList(values)
  if (name === 'dim') return xs.length
  if (name === 'augment') {
    arity(args, 2)
    const result = xs.concat(asList(second))
    dimension(result.length)
    return result
  }
  dimension(xs.length)
  if (name === 'sum' || name === 'prod') {
    arity(args, 1, 3)
    const start = second ?? 1, stop = end ?? xs.length
    check(Number.isInteger(start) && Number.isInteger(stop) && start >= 1 && start <= stop &&
      stop <= xs.length, 'INVALID DIM')
    return name === 'sum' ? xs.slice(start - 1, stop).reduce(add, 0) :
      xs.slice(start - 1, stop).reduce((a, b) => a * b, 1)
  }
  if (['mean', 'median', 'stdDev', 'variance'].includes(name)) {
    arity(args, 1, 2)
    const s = oneVar(xs, second)
    if (name === 'mean') return s.mean
    if (name === 'median') return s.Med
    check(s.n >= 2, 'STAT')
    return name === 'stdDev' ? s.Sx : s.Sx ** 2
  }
  arity(args, 1)
  if (name === 'min') return Math.min(...xs)
  if (name === 'max') return Math.max(...xs)
  if (name === 'ΔList') return xs.slice(1).map((x, i) => add(x, -xs[i]))
  let total = 0
  return xs.map(x => total = add(total, x))
}

function random(name, args) {
  const [a, b, count] = args
  arity(args, name === 'rand' ? 0 : 2, name === 'rand' ? 1 : 3)
  let draw = Math.random
  if (name === 'randNorm') {
    check(b >= 0)
    draw = () => a + b * Math.sqrt(-2 * Math.log1p(-Math.random())) * Math.cos(2 * Math.PI * Math.random())
  } else if (name === 'randBin') {
    check(Number.isSafeInteger(a) && a >= 0 && b >= 0 && b <= 1)
    // Invert the CDF so a large trial count doesn't freeze the keypad.
    draw = () => {
      const p = Math.random()
      let l = 0, r = a
      while (l < r) {
        const mid = l + Math.floor((r - l) / 2)
        if (distr.binomcdf(a, b, mid) > p) r = mid
        else l = mid + 1
      }
      return l
    }
  } else if (name !== 'rand') {
    check(Number.isSafeInteger(a) && Number.isSafeInteger(b) && a <= b)
    if (name === 'randIntNoRep') {
      const pool = Array.from({ length: dimension(b - a + 1) }, (_, i) => a + i)
      check((count ?? pool.length) <= pool.length)
      return Array.from({ length: dimension(count ?? pool.length) },
        () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
    }
    draw = () => a + Math.floor(Math.random() * (b - a + 1))
  }
  const n = name === 'rand' ? a : count
  return n === undefined ? draw() : Array.from({ length: dimension(n) }, draw)
}

const distArgs = {
  normalpdf: [1, 3], normalcdf: [2, 4], invNorm: [1, 4], binompdf: [2, 3], binomcdf: [2, 3],
  poissonpdf: [2], poissoncdf: [2], geometpdf: [2], geometcdf: [2], invT: [2], tpdf: [2],
  tcdf: [3], 'χ²pdf': [2], 'χ²cdf': [3], Fpdf: [3], Fcdf: [4]
}

// `state` is only needed by the finance functions (the stored TVM variables).
export function apply(name, args, mode, state) {
  if (name.startsWith('rand')) return random(name, args)
  if (name.startsWith('tvm_')) return tvmCall(name, args, state?.tvm)
  if (name === 'npv' || name === 'irr') {
    const lead = name === 'npv' ? 2 : 1
    arity(args, lead + 1, lead + 2)
    check(args.slice(0, lead).every(a => typeof a === 'number'), 'DATA TYPE')
    return name === 'npv' ? npv(...args) : irr(...args)
  }
  if (distArgs[name]) {
    arity(args, ...distArgs[name])
    const fn = distr[name.replace('χ²', 'chi2')]
    return elementwise(fn, args)
  }
  if (['dim', 'augment', 'sum', 'prod', 'mean', 'median', 'stdDev', 'variance', 'cumSum', 'ΔList'].includes(name)
    || ((name === 'min' || name === 'max') && args.length === 1)) {
    arity(args, 1, name === 'dim' ? 1 : 3)
    return aggregate(name, args)
  }
  if (name === 'round') {
    arity(args, 1, 2)
    const n = args[1] ?? 9
    check(Number.isInteger(n) && n >= 0 && n <= 9)
    return elementwise(x => rounded(x, n), [args[0]])
  }
  if (binary[name]) {
    arity(args, 2)
    return elementwise(binary[name], args)
  }
  const scale = mode.angle === 'DEGREE' ? Math.PI / 180 : 1
  if (['R►Pθ', 'P►Rx', 'P►Ry'].includes(name)) {
    arity(args, 2)
    return elementwise((x, y) => name === 'R►Pθ' ? Math.atan2(y, x) / scale :
      x * trig(y, scale, name === 'P►Rx' ? 'cos' : 'sin'), args)
  }
  arity(args, 1)
  if (unary[name]) return elementwise(unary[name], args)
  return elementwise(x => {
    switch (name) {
      case 'angle': return x < 0 ? Math.PI / scale : 0
      case '°': return x * (Math.PI / 180) / scale
      case 'ʳ': return x / scale
      case 'sin⁻¹': return inverse(x, Math.asin) / scale
      case 'cos⁻¹': return inverse(x, Math.acos) / scale
      case 'tan⁻¹': return Math.atan(x) / scale
      default: return trig(x, scale, name)
    }
  }, args)
}
