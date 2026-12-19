import { check, real } from './errors.js'
import { coefficient } from './format.js'
import { polynomial, sine, logistic } from './fit.js'

function validate(xs, ys) {
  check(Array.isArray(xs) && xs.every(Number.isFinite), 'DATA TYPE')
  check(xs.length > 0, 'STAT')
  if (ys !== undefined) {
    check(Array.isArray(ys) && ys.every(Number.isFinite), 'DATA TYPE')
    check(xs.length === ys.length, 'DIM MISMATCH')
  }
}

export function oneVar(xs, freq) {
  validate(xs, freq)
  let n = 0, sumX = 0, sumX2 = 0
  const pairs = []
  xs.forEach((x, i) => {
    const f = freq?.[i] ?? 1
    check(Number.isSafeInteger(f) && f >= 0, 'STAT')
    if (!f) return
    n += f
    sumX += x * f
    sumX2 += x * x * f
    pairs.push([x, f])
  })
  check(n > 0 && Number.isSafeInteger(n), 'STAT')
  const mean = sumX / n
  const ss = pairs.reduce((s, [x, f]) => s + (x - mean) ** 2 * f, 0)
  pairs.sort(([a], [b]) => a - b)
  // Order statistics by cumulative frequency, without expanding repeated data.
  function at(i) {
    for (const [x, f] of pairs) {
      if (i < f) return x
      i -= f
    }
  }
  function median(start, count) {
    const mid = start + Math.floor(count / 2)
    return count % 2 ? at(mid) : (at(mid - 1) + at(mid)) / 2
  }
  const half = Math.floor(n / 2) || 1
  return {
    mean, sumX, sumX2, Sx: n > 1 ? Math.sqrt(ss / (n - 1)) : 0, sx: Math.sqrt(ss / n), n,
    minX: pairs[0][0], Q1: median(0, half), Med: median(0, n), Q3: median(n - half, half),
    maxX: pairs.at(-1)[0]
  }
}

export function twoVar(xs, ys) {
  validate(xs, ys)
  const x = oneVar(xs), y = oneVar(ys)
  const sumXY = xs.reduce((s, v, i) => s + v * ys[i], 0)
  return { ...x, meanX: x.mean, meanY: y.mean, sumY: y.sumX, sumY2: y.sumX2,
    Sy: y.Sx, sy: y.sx, minY: y.minX, maxY: y.maxX, sumXY }
}

function linear(xs, ys) {
  const { meanX, meanY } = twoVar(xs, ys)
  let xx = 0, xy = 0, yy = 0
  xs.forEach((x, i) => {
    const a = x - meanX, b = ys[i] - meanY
    xx += a * a
    xy += a * b
    yy += b * b
  })
  check(xx > 0, 'STAT')
  const slope = xy / xx
  const r = yy ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : 0
  return { slope, intercept: meanY - slope * meanX, r, r2: r * r }
}

const literal = x => coefficient(real(x))

function medianLine(xs, ys) {
  check(xs.length >= 3, 'STAT')
  const pairs = xs.map((x, i) => [x, ys[i]]).sort(([a], [b]) => a - b)
  // Outer groups always have equal size. The middle gets any odd point.
  const k = Math.round(pairs.length / 3)
  const points = [pairs.slice(0, k), pairs.slice(k, -k), pairs.slice(-k)]
    .map(group => [0, 1].map(j => oneVar(group.map(pair => pair[j])).Med))
  const [[x1, y1], [x2, y2], [x3, y3]] = points
  check(x1 !== x3, 'STAT')
  const a = (y3 - y1) / (x3 - x1)
  const b = (y1 + y2 + y3 - a * (x1 + x2 + x3)) / 3
  return equation('Med-Med', [a, b], x => a * x + b, literal(a) + '*X+' + literal(b),
    { x1, y1, x2, y2, x3, y3 })
}

function equation(kind, values, eq, eqSrc, diagnostics = {}) {
  const params = Object.fromEntries(values.map((v, i) => ['abcde'[i], real(v)]))
  return { kind, params, eq, eqSrc, ...diagnostics }
}

export function regress(kind, xs, ys) {
  validate(xs, ys)
  check(xs.length >= 2, 'STAT')
  if (kind === 'Med-Med') return medianLine(xs, ys)
  const degree = { QuadReg: 2, CubicReg: 3, QuartReg: 4 }[kind]
  if (degree) {
    check(xs.length > degree, 'STAT')
    const coeff = polynomial(xs, ys, degree)
    // Suppress roundoff-only terms relative to the data, even on a small scale.
    const scaleX = Math.max(...xs.map(Math.abs)), scaleY = Math.max(...ys.map(Math.abs))
    for (let i = 0; i <= degree; i++) {
      if (Math.abs(coeff[i]) * scaleX ** (degree - i) < 1e-13 * scaleY) coeff[i] = 0
    }
    const eq = x => coeff.reduce((y, v) => y * x + v, 0)
    const eqSrc = coeff.map((v, i) => {
      const k = degree - i
      return literal(v) + (k === 0 ? '' : k === 1 ? '*X' : '*X^' + k)
    }).join('+')
    const mean = oneVar(ys).mean
    const total = ys.reduce((s, y) => s + (y - mean) ** 2, 0)
    const rss = ys.reduce((s, y, i) => s + (y - eq(xs[i])) ** 2, 0)
    return equation(kind, coeff, eq, eqSrc, { R2: total ? 1 - rss / total : 1 })
  }
  if (kind === 'SinReg') {
    const [a, b, c, d] = sine(xs, ys)
    // The fitted phase is always in radians, even when MODE is DEGREE.
    return equation(kind, [a, b, c, d], x => a * Math.sin(b * x + c) + d,
      literal(a) + '*sin((' + literal(b) + '*X+' + literal(c) + ')ʳ)+' + literal(d))
  }
  if (kind === 'Logistic') {
    const [a, b, c] = logistic(xs, ys)
    return equation(kind, [a, b, c], x => c / (1 + a * Math.exp(-b * x)),
      literal(c) + '/(1+' + literal(a) + '*ℯ^(' + literal(-b) + '*X))')
  }
  const logX = kind === 'LnReg' || kind === 'PwrReg', logY = kind === 'ExpReg' || kind === 'PwrReg'
  if (logX) check(xs.every(x => x > 0))
  if (logY) check(ys.every(y => y > 0))
  const { slope, intercept, r, r2 } = linear(logX ? xs.map(Math.log) : xs, logY ? ys.map(Math.log) : ys)
  const ax = kind === 'LinReg(ax+b)'
  const a = ax ? slope : logY ? Math.exp(intercept) : intercept
  const b = ax ? intercept : kind === 'ExpReg' ? Math.exp(slope) : slope
  const A = literal(a), B = literal(b)
  const models = {
    'LinReg(ax+b)': [x => a * x + b, A + '*X+' + B],
    'LinReg(a+bx)': [x => a + b * x, A + '+' + B + '*X'],
    LnReg: [x => a + b * Math.log(x), A + '+' + B + '*ln(X)'],
    ExpReg: [x => a * b ** x, A + '*' + B + '^X'],
    PwrReg: [x => a * x ** b, A + '*X^' + B]
  }
  check(Object.hasOwn(models, kind), 'INVALID')
  return equation(kind, [a, b], ...models[kind], { r, r2 })
}
