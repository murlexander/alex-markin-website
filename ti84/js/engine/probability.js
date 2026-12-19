import { check, fail } from './errors.js'

// Lanczos approximation, shifted by one place for small positive arguments.
const coeff = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
  -176.6150291621406, 12.507343278686905, -.13857109526572012,
  9.984369578019572e-6, 1.5056327351493116e-7]

export function logGamma(x) {
  check(x > 0)
  if (x < .5) return logGamma(x + 1) - Math.log(x)
  let sum = .9999999999998099
  for (let i = 0; i < coeff.length; i++) sum += coeff[i] / (x + i)
  const t = x + 6.5
  return .5 * Math.log(2 * Math.PI) + (x - .5) * Math.log(t) - t + Math.log(sum)
}

const safe = x => Math.abs(x) < 1e-280 ? 1e-280 : x
export const clamp = x => Math.max(0, Math.min(1, x))

// Regularized upper incomplete gamma. Use the lower series near zero.
export function gammaQ(a, x) {
  check(a > 0 && x >= 0)
  if (x === 0) return 1
  if (x === Infinity) return 0
  const factor = Math.exp(a * Math.log(x) - x - logGamma(a))
  if (x < a + 1) {
    let term = 1 / a, sum = term
    for (let n = 1; n <= 10000; n++) {
      term *= x / (a + n)
      sum += term
      if (term <= sum * 1e-16) return clamp(1 - sum * factor)
    }
  } else {
    let b = x + 1 - a, c = 1e280, d = 1 / b, h = d
    for (let n = 1; n <= 10000; n++) {
      const an = n * (a - n)
      b += 2
      d = 1 / safe(an * d + b)
      c = safe(b + an / c)
      h *= d * c
      if (Math.abs(d * c - 1) < 1e-15) return clamp(factor * h)
    }
  }
  fail('TOL NOT MET')
}

export const logBeta = (a, b) => logGamma(a) + logGamma(b) - logGamma(a + b)

export function betaI(x, a, b) {
  check(a > 0 && b > 0 && x >= 0 && x <= 1)
  if (x === 0 || x === 1) return x
  if (x > (a + 1) / (a + b + 2)) return 1 - betaFraction(1 - x, b, a)
  return betaFraction(x, a, b)
}

function betaFraction(x, a, b) {
  let c = 1, d = 1 / safe(1 - (a + b) * x / (a + 1)), h = d
  for (let m = 1; m <= 10000; m++) {
    const t = a + 2 * m
    const even = m * (b - m) * x / ((t - 1) * t)
    const odd = -(a + m) * (a + b + m) * x / (t * (t + 1))
    for (const k of [even, odd]) {
      d = 1 / safe(1 + k * d)
      c = safe(1 + k / c)
      h *= d * c
    }
    if (Math.abs(d * c - 1) < 1e-15) {
      return clamp(h / a * Math.exp(a * Math.log(x) + b * Math.log1p(-x) - logBeta(a, b)))
    }
  }
  fail('TOL NOT MET')
}

export function quantile(p, survival) {
  check(p > 0 && p < 1)
  if (p === .5) return 0
  const target = Math.min(p, 1 - p)
  let lo = 0, hi = 1
  while (survival(hi) > target) {
    hi *= 2
    check(hi < 1e100, 'OVERFLOW')
  }
  for (let i = 0; i < 65; i++) {
    const mid = (lo + hi) / 2
    if (survival(mid) > target) lo = mid
    else hi = mid
  }
  return (p < .5 ? -1 : 1) * (lo + hi) / 2
}
