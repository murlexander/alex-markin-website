import { check } from './errors.js'
import { findMin } from './numeric.js'

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const residual = (xs, ys, fn) => xs.reduce((s, x, i) => s + (fn(x) - ys[i]) ** 2, 0)

// Modified Gram-Schmidt QR on the small design matrix, by columns.
function leastSquares(columns, ys) {
  const q = [], r = [], params = []
  for (const column of columns) {
    const v = column.slice(), row = []
    for (const u of q) {
      const projection = dot(u, v)
      row.push(projection)
      for (let j = 0; j < v.length; j++) v[j] -= projection * u[j]
    }
    const norm = Math.sqrt(dot(v, v))
    check(norm > 1e-12 * Math.sqrt(dot(column, column)), 'STAT')
    row.push(norm)
    r.push(row)
    q.push(v.map(x => x / norm))
  }
  for (let i = q.length - 1; i >= 0; i--) {
    let v = dot(q[i], ys)
    for (let j = i + 1; j < q.length; j++) v -= r[j][i] * params[j]
    params[i] = v / r[i][i]
  }
  return params
}

export function polynomial(xs, ys, degree) {
  const lo = Math.min(...xs), hi = Math.max(...xs)
  check(hi > lo, 'STAT')
  const scale = (hi - lo) / 2, center = lo + scale
  const z = xs.map(x => (x - center) / scale)
  const columns = Array.from({ length: degree + 1 }, (_, k) => z.map(x => x ** k))
  const scaled = leastSquares(columns, ys)
  // Compose with z = (x - center) / scale for TI coefficients in descending order.
  let coefficients = [scaled.pop()]
  while (scaled.length) {
    const next = new Array(coefficients.length + 1).fill(0)
    coefficients.forEach((v, i) => {
      next[i] += v / scale
      next[i + 1] -= v * center / scale
    })
    next[next.length - 1] += scaled.pop()
    coefficients = next
  }
  return coefficients
}

export function sine(xs, ys) {
  const span = Math.max(...xs) - Math.min(...xs)
  check(xs.length >= 4 && span > 0, 'STAT')
  const ones = xs.map(() => 1)
  // At fixed frequency this is a linear fit in sin, cos and offset.
  function trial(b) {
    try {
      const [u, v, d] = leastSquares([xs.map(x => Math.sin(b * x)), xs.map(x => Math.cos(b * x)), ones], ys)
      const a = Math.hypot(u, v), c = Math.atan2(v, u)
      return { params: [a, b, c, d], loss: residual(xs, ys, x => a * Math.sin(b * x + c) + d) }
    } catch { return { loss: Number.MAX_VALUE } }
  }
  const step = Math.PI / (8 * span)
  let best = { loss: Infinity }
  for (let i = 1; i < Math.min(8 * (xs.length - 1), 2048); i++) {
    const b = i * step, result = trial(b)
    if (result.loss < best.loss) best = { b, ...result }
  }
  check(best.params, 'STAT')
  const fit = findMin(b => trial(b).loss, Math.max(step / 20, best.b - step), best.b + step)
  return trial(fit.x).params
}

export function logistic(xs, ys) {
  check(xs.length >= 3 && ys.every(y => y > 0), 'STAT')
  const ymax = Math.max(...ys)
  // Profile the asymptote to initialize the log odds, then refine all
  // three parameters on the original (untransformed) residuals.
  function trial(t) {
    const c = ymax * (1 + Math.exp(t))
    const [slope, intercept] = polynomial(xs, ys.map(y => Math.log(c / y - 1)), 1)
    return { params: [intercept, -slope, c],
      loss: residual(xs, ys, x => c / (1 + Math.exp(intercept + slope * x))) }
  }
  const { x } = findMin(t => trial(t).loss, -20, 10)
  let { params, loss } = trial(x)
  for (let i = 0; i < 30; i++) {
    const [alpha, b, c] = params
    const u = xs.map(x => 1 / (1 + Math.exp(alpha - b * x)))
    const v = u.map(t => c * t * (1 - t))
    let delta
    try {
      delta = leastSquares([v.map(t => -t), v.map((t, j) => t * xs[j]), u], ys.map((y, j) => y - c * u[j]))
    } catch { break }
    let improved = false
    for (let scale = 1; scale >= 1 / 256; scale /= 2) {
      const [p, q, r] = params.map((value, j) => value + scale * delta[j])
      const error = residual(xs, ys, x => r / (1 + Math.exp(p - q * x)))
      if (r > 0 && error < loss) {
        params = [p, q, r]
        loss = error
        improved = true
        break
      }
    }
    if (!improved) break
  }
  return [Math.exp(params[0]), params[1], params[2]]
}
