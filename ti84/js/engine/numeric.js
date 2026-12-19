import { check, fail } from './errors.js'

function sample(f, x) {
  const y = f(x)
  check(Number.isFinite(y))
  return y
}

export function derivative(f, x, h = 1e-3) {
  check(h > 0)
  return (sample(f, x + h) - sample(f, x - h)) / (2 * h)
}

// Nested Gauss 7 / Kronrod 15 rule. Neither estimate samples the endpoints.
const nodes = [.9914553711208126, .9491079123427585, .8648644233597691,
  .7415311855993945, .5860872354676911, .4058451513773972, .2077849550078985]
const kronrod = [.02293532201052922, .06309209262997855, .1047900103222502,
  .1406532597155259, .1690047266392679, .1903505780647854, .2044329400752989, .2094821410847278]
const gauss = [.1294849661688697, .2797053914892766, .3818300505051189, .4179591836734694]

export function integrate(f, a, b, tol = 1e-12) {
  check(tol > 0)
  if (a === b) return 0
  let panels = 0
  function panel(l, r, tolerance, depth) {
    check(++panels < 8192, 'TOL NOT MET')
    const m = (l + r) / 2, h = (r - l) / 2
    const center = sample(f, m)
    let g = gauss[3] * center, k = kronrod[7] * center
    for (let i = 0; i < nodes.length; i++) {
      const offset = nodes[i] * h
      const pair = sample(f, m - offset) + sample(f, m + offset)
      k += kronrod[i] * pair
      if (i % 2) g += gauss[i >> 1] * pair
    }
    const error = Math.abs((k - g) * h)
    if (error <= Math.max(tolerance, tol * Math.abs(k * h), 1e-14)) return k * h
    check(depth < 96 && l !== m && r !== m, 'TOL NOT MET')
    return panel(l, m, tolerance / 2, depth + 1) + panel(m, r, tolerance / 2, depth + 1)
  }
  return panel(a, b, tol, 0)
}

// Brent-Dekker: keep b as the better endpoint, falling back to bisection
// whenever inverse interpolation would leave the bracket or stall.
function brent(f, a, b, fa, fb) {
  if (!fa) return a
  if (!fb) return b
  check(Math.sign(fa) !== Math.sign(fb), 'NO SIGN CHANGE')
  const initial = Math.min(Math.abs(fa), Math.abs(fb))
  if (Math.abs(fa) < Math.abs(fb)) [a, b, fa, fb] = [b, a, fb, fa]
  let c = a, fc = fa, d = a, bisected = true
  for (let i = 0; i < 180; i++) {
    if (!fb) return b
    const epsilon = 4 * Number.EPSILON * Math.max(1, Math.abs(b))
    if (Math.abs(b - a) <= epsilon) {
      check(Math.abs(fb) <= 1e-7 * initial || Math.abs(fb) < 1e-12, 'NO SIGN CHANGE')
      return b
    }
    let s = fa !== fc && fb !== fc
      ? a * fb * fc / ((fa - fb) * (fa - fc)) +
        b * fa * fc / ((fb - fa) * (fb - fc)) +
        c * fa * fb / ((fc - fa) * (fc - fb))
      : b - fb * (b - a) / (fb - fa)
    const limit = (3 * a + b) / 4
    const previous = Math.abs(bisected ? b - c : c - d)
    bisected = !(s > Math.min(limit, b) && s < Math.max(limit, b)) ||
      Math.abs(s - b) >= previous / 2 || previous < epsilon
    if (bisected) s = (a + b) / 2
    const fs = f(s)
    check(Number.isFinite(fs), 'NO SIGN CHANGE')
    d = c
    c = b
    fc = fb
    if (Math.sign(fa) !== Math.sign(fs)) [b, fb] = [s, fs]
    else [a, fa] = [s, fs]
    if (Math.abs(fa) < Math.abs(fb)) [a, b, fa, fb] = [b, a, fb, fa]
  }
  fail('TOL NOT MET')
}

function bounds(lo, hi, guess) {
  check(lo < hi, 'WINDOW RANGE')
  check(guess >= lo && guess <= hi, 'BAD GUESS')
}

export function findZero(f, lo, hi, guess = (lo + hi) / 2) {
  bounds(lo, hi, guess)
  const l = sample(f, lo), r = sample(f, hi)
  if (!l || !r) return l === 0 ? lo : hi
  const g = f(guess)
  if (g === 0) return guess
  check(Math.sign(l) !== Math.sign(r), 'NO SIGN CHANGE')
  if (!Number.isFinite(g)) fail('NO SIGN CHANGE')
  return Math.sign(l) === Math.sign(g)
    ? brent(f, guess, hi, g, r) : brent(f, lo, guess, l, g)
}

export function solve(f, guess, lo = -1e99, hi = 1e99) {
  bounds(lo, hi, guess)
  const y = f(guess)
  check(Number.isFinite(y), 'BAD GUESS')
  if (y === 0) return guess
  // Expand on each side independently. An invalid sample breaks continuity.
  const sides = [{ end: hi, sign: 1 }, { end: lo, sign: -1 }]
  for (const side of sides) Object.assign(side, { x: guess, y })
  let step = Math.max(1, Math.abs(guess)) * 1e-6
  for (let i = 0; i < 420; i++, step *= 1.8) {
    if (sides.every(s => s.x === s.end)) break
    for (const side of sides) {
      if (side.x === side.end) continue
      const x = Math.abs(guess - side.end) <= step ? side.end : guess + side.sign * step
      const v = f(x)
      if (v === 0) return x
      if (Number.isFinite(v) && Number.isFinite(side.y) && Math.sign(v) !== Math.sign(side.y)) {
        try {
          return brent(f, side.x, x, side.y, v)
        } catch (e) {
          if (e.code !== 'NO SIGN CHANGE') throw e
        }
      }
      // A turning point can hide a double root or two nearby crossings
      // between expansion steps. Refine the local extremum before moving on.
      if (Number.isFinite(side.prevY) && Number.isFinite(v) && Number.isFinite(side.y) &&
          Math.abs(side.prevY) > Math.abs(side.y) && Math.abs(v) > Math.abs(side.y) &&
          Math.sign(side.prevY) === Math.sign(v) && Math.sign(v) === Math.sign(side.y)) {
        const left = Math.min(side.prevX, x), right = Math.max(side.prevX, x)
        try {
          const extremum = optimum(f, left, right, Math.sign(v))
          if (Math.sign(extremum.y) !== Math.sign(v)) {
            return brent(f, side.prevX, extremum.x, side.prevY, extremum.y)
          }
          if (Math.abs(extremum.y) < 1e-14 * Math.abs(side.y)) return extremum.x
        } catch (e) {
          if (!['DOMAIN', 'NO SIGN CHANGE'].includes(e.code)) throw e
        }
      }
      side.prevX = side.x
      side.prevY = side.y
      side.x = x
      side.y = v
    }
  }
  fail('NO SIGN CHANGE')
}

export function intersect(f, g, lo, hi, guess = (lo + hi) / 2) {
  const x = solve(t => f(t) - g(t), guess, lo, hi)
  return { x, y: sample(f, x) }
}

function optimum(f, a, b, sign) {
  check(a < b, 'WINDOW RANGE')
  const value = x => sign * sample(f, x)
  const ratio = (Math.sqrt(5) - 1) / 2
  let x = b - ratio * (b - a), y = a + ratio * (b - a)
  let fx = value(x), fy = value(y)
  let best = a, score = value(a)
  function consider(t, v) {
    if (v < score) [best, score] = [t, v]
  }
  consider(b, value(b))
  for (let i = 0; i < 100; i++) {
    consider(x, fx)
    consider(y, fy)
    if (b - a < 1e-12 * (1 + Math.abs(x))) break
    // Quadratic vertex through three samples, before roundoff dominates.
    if (i % 5 === 0) {
      const m = (a + b) / 2, left = value(a), mid = value(m), right = value(b)
      const curve = left - 2 * mid + right
      if (curve > 0) {
        const t = m + (b - a) / 4 * (left - right) / curve
        if (a < t && t < b) consider(t, value(t))
      }
    }
    if (fx <= fy) {
      b = y
      y = x
      fy = fx
      x = b - ratio * (b - a)
      fx = value(x)
    } else {
      a = x
      x = y
      fx = fy
      y = a + ratio * (b - a)
      fy = value(y)
    }
  }
  return { x: best, y: sign * score }
}

export function findMin(f, lo, hi) { return optimum(f, lo, hi, 1) }
export function findMax(f, lo, hi) { return optimum(f, lo, hi, -1) }
