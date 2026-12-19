import { check, dimension } from './errors.js'
import { logGamma, gammaQ, betaI, logBeta, quantile, clamp } from './probability.js'

function interval(lo, hi, survival) {
  check(lo <= hi)
  if (hi <= 0) return survival(-hi) - survival(-lo)
  if (lo >= 0) return survival(lo) - survival(hi)
  return 1 - survival(-lo) - survival(hi)
}

const normalTail = z => gammaQ(.5, z * z / 2) / 2
export function normalpdf(x, mu = 0, sigma = 1) {
  check(sigma > 0)
  const z = (x - mu) / sigma
  return Math.exp(-z * z / 2) / (sigma * Math.sqrt(2 * Math.PI))
}
export function normalcdf(lo, hi, mu = 0, sigma = 1) {
  check(sigma > 0)
  return interval((lo - mu) / sigma, (hi - mu) / sigma, normalTail)
}
export function invNorm(area, mu = 0, sigma = 1, tail = 'LEFT') {
  if (typeof mu === 'string') { tail = mu; mu = 0 }
  if (typeof sigma === 'string') { tail = sigma; sigma = 1 }
  check(sigma > 0 && area > 0 && area < 1)
  check(['LEFT', 'RIGHT', 'CENTER'].includes(tail), 'ARGUMENT')
  const delta = sigma * quantile(tail === 'CENTER' ? (1 - area) / 2 : area, normalTail)
  return tail === 'CENTER' ? [mu + delta, mu - delta] : mu + (tail === 'RIGHT' ? -delta : delta)
}

function binomial(n, p, x, cumulative) {
  check(Number.isInteger(n) && n >= 0 && p >= 0 && p <= 1)
  function mass(k) {
    if (p === 0 || p === 1) return +(k === n * p)
    return Math.exp(logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) +
      k * Math.log(p) + (n - k) * Math.log1p(-p))
  }
  if (x === undefined) {
    let sum = 0
    return Array.from({ length: dimension(n + 1) }, (_, k) => {
      if (!cumulative) return mass(k)
      sum += mass(k)
      return k === n ? 1 : clamp(sum)
    })
  }
  if (Array.isArray(x)) return x.map(k => binomial(n, p, k, cumulative))
  check(Number.isInteger(x) && x >= 0 && x <= n)
  if (!cumulative) return mass(x)
  return x === n ? 1 : betaI(1 - p, n - x, x + 1)
}
export function binompdf(n, p, x) { return binomial(n, p, x, false) }
export function binomcdf(n, p, x) { return binomial(n, p, x, true) }

export function poissonpdf(mu, x) {
  check(mu > 0 && Number.isInteger(x) && x >= 0)
  return Math.exp(x * Math.log(mu) - mu - logGamma(x + 1))
}
export function poissoncdf(mu, x) {
  check(mu > 0 && Number.isInteger(x) && x >= 0)
  return gammaQ(x + 1, mu)
}
export function geometpdf(p, x) {
  check(p > 0 && p <= 1 && Number.isInteger(x) && x >= 1)
  return p * (1 - p) ** (x - 1)
}
export function geometcdf(p, x) {
  check(p > 0 && p <= 1 && Number.isInteger(x) && x >= 1)
  return -Math.expm1(x * Math.log1p(-p))
}

const tTail = df => x => betaI(df / (df + x * x), df / 2, .5) / 2
export function tpdf(x, df) {
  check(df > 0)
  return Math.exp(-logBeta(.5, df / 2) - (df + 1) / 2 * Math.log1p(x * x / df)) / Math.sqrt(df)
}
export function tcdf(lo, hi, df) {
  check(df > 0)
  return interval(lo, hi, tTail(df))
}
export function invT(area, df) {
  check(df > 0)
  return quantile(area, tTail(df))
}
export function chi2pdf(x, df) {
  check(df > 0 && x >= 0)
  const a = df / 2
  return a === 1 ? .5 * Math.exp(-x / 2) :
    Math.exp((a - 1) * Math.log(x / 2) - x / 2 - logGamma(a)) / 2
}
export function chi2cdf(lo, hi, df) {
  check(df > 0 && lo <= hi && lo >= 0)
  return gammaQ(df / 2, lo / 2) - gammaQ(df / 2, hi / 2)
}
export function Fpdf(x, d1, d2) {
  check(d1 > 0 && d2 > 0 && x >= 0)
  const a = d1 / 2, b = d2 / 2
  return Math.exp(a * Math.log(a / b) + (a === 1 ? 0 : (a - 1) * Math.log(x)) -
    (a + b) * Math.log1p(a * x / b) - logBeta(a, b))
}
export function Fcdf(lo, hi, d1, d2) {
  check(lo <= hi && lo >= 0 && d1 > 0 && d2 > 0)
  const tail = x => betaI(d2 / (d2 + x * d1), d2 / 2, d1 / 2)
  return tail(lo) - tail(hi)
}
