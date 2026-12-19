// Time value of money, as the TI-84 Plus Finance app computes it (guidebook, Appendix B,
// "Financial Formulas"). Pure functions: no state, no rounding.
//
// Variables: N payments, I% annual rate, PV, PMT, FV, P/Y payments per year, C/Y compounding
// periods per year, begin (payments at the start of each period). Money received is positive,
// money paid out is negative.
//
//   i = e^(y·ln(1+x)) − 1     with x = .01·I% ÷ C/Y and y = C/Y ÷ P/Y     (rate per payment period)
//   0 = PV + PMT·G·(1 − (1+i)^−N)/i + FV·(1+i)^−N        with G = 1 + i·k, k = 1 for BEGIN
//   0 = PV + PMT·N + FV                                   when i = 0

import { check, fail } from './errors.js'

export const TVM_DEFAULTS = { N: 0, I: 0, PV: 0, PMT: 0, FV: 0, PY: 1, CY: 1, begin: false }
export const TVM_KEYS = ['N', 'I', 'PV', 'PMT', 'FV']

const finite = (...xs) => check(xs.every(Number.isFinite), 'DOMAIN')

/** Interest rate per payment period from the annual I%. */
export function periodRate(I, PY, CY) {
  check(PY > 0 && CY > 0, 'DOMAIN')
  check(1 + I / (100 * CY) > 0, 'DOMAIN')
  return Math.expm1(CY / PY * Math.log1p(I / (100 * CY)))
}

/** The annual I% that gives rate i per payment period. */
export function annualRate(i, PY, CY) {
  check(PY > 0 && CY > 0, 'DOMAIN')
  return 100 * CY * Math.expm1(PY / CY * Math.log1p(i))
}

// Left side of the TVM equation for a rate i per period.
function balance(i, N, PV, PMT, FV, k) {
  if (Math.abs(i) < 1e-14) return PV + PMT * N + FV
  const a = Math.exp(-N * Math.log1p(i))
  return PV + PMT * (1 + i * k) * (1 - a) / i + FV * a
}

function solveRate(N, PV, PMT, FV, k) {
  check(N > 0, 'DOMAIN')
  if (PMT === 0) {
    check(PV !== 0 && -FV / PV > 0, 'NO SIGN CHANGE')
    return Math.expm1(Math.log(-FV / PV) / N)
  }
  const f = i => balance(i, N, PV, PMT, FV, k)
  // Bracket a sign change, searching outwards from small rates, then bisect.
  const grid = [0]
  for (let r = 1e-6; r < 1e3; r *= 1.5) grid.push(r)
  for (let r = 1e-6; r < 0.999; r *= 1.5) grid.push(-r)
  grid.sort((a, b) => Math.abs(a) - Math.abs(b))
  const zero = f(0)
  if (zero === 0) return 0
  for (const side of [1, -1]) {
    let lo = 0, flo = zero
    for (const r of grid.filter(r => Math.sign(r) === side)) {
      const fr = f(r)
      if (!Number.isFinite(fr)) break
      if (fr === 0) return r
      if (Math.sign(fr) !== Math.sign(flo)) {
        let hi = r
        for (let n = 0; n < 200 && Math.abs(hi - lo) > 1e-16 * Math.max(1, Math.abs(lo)); n++) {
          const mid = (lo + hi) / 2, fm = f(mid)
          if (fm === 0) return mid
          if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm } else hi = mid
        }
        return (lo + hi) / 2
      }
      lo = r
      flo = fr
    }
  }
  fail('NO SIGN CHANGE')
}

/**
 * Solve one TVM variable from the others.
 * which: 'N' | 'I' | 'PV' | 'PMT' | 'FV';  v: { N, I, PV, PMT, FV, PY, CY, begin }.
 * Throws an engine error (DOMAIN, NO SIGN CHANGE, DIVIDE BY 0) when there is no answer.
 */
export function solveTvm(which, v) {
  const { N, I, PV, PMT, FV, PY = 1, CY = 1 } = { ...TVM_DEFAULTS, ...v }
  const k = v.begin ? 1 : 0
  finite(PY, CY, ...TVM_KEYS.filter(key => key !== which).map(key => ({ N, I, PV, PMT, FV })[key]))
  if (which === 'I') return annualRate(solveRate(N, PV, PMT, FV, k), PY, CY)
  const i = periodRate(I, PY, CY)
  const G = 1 + i * k
  let value
  if (Math.abs(i) < 1e-14) {
    if (which === 'N') { check(PMT !== 0, 'DIVIDE BY 0'); value = -(PV + FV) / PMT }
    else if (which === 'PMT') { check(N !== 0, 'DIVIDE BY 0'); value = -(PV + FV) / N }
    else if (which === 'PV') value = -(FV + PMT * N)
    else if (which === 'FV') value = -(PV + PMT * N)
  } else {
    const c = PMT * G / i                       // level-payment term
    if (which === 'N') {
      const ratio = (c - FV) / (c + PV)
      check(Number.isFinite(ratio) && ratio > 0, 'DOMAIN')
      value = Math.log(ratio) / Math.log1p(i)
    } else {
      const a = Math.exp(-N * Math.log1p(i))    // (1+i)^−N
      if (which === 'PV') value = -(c * (1 - a) + FV * a)
      else if (which === 'FV') value = -(PV + c * (1 - a)) / a
      else if (which === 'PMT') {
        check(a !== 1, 'DIVIDE BY 0')
        value = -(PV + FV * a) * i / (G * (1 - a))
      }
    }
  }
  check(value !== undefined, 'ARGUMENT')
  check(Number.isFinite(value), 'DOMAIN')
  return value
}

// Cash flows as one flat list (CFFreq repeats each amount).
function flows(list, freq) {
  check(Array.isArray(list), 'DATA TYPE')
  if (freq === undefined) return list
  check(Array.isArray(freq), 'DATA TYPE')
  check(freq.length === list.length, 'DIM MISMATCH')
  check(freq.every(f => Number.isInteger(f) && f > 0 && f < 10000), 'DOMAIN')
  check(freq.reduce((n, f) => n + f, 0) <= 100000, 'INVALID DIM')
  return list.flatMap((cf, j) => Array(freq[j]).fill(cf))
}

/** npv(interest rate %, CF0, CFList[, CFFreq]): the sum of the present values of the cash flows. */
export function npv(rate, cf0, list, freq) {
  finite(rate, cf0)
  check(rate > -100, 'DOMAIN')
  const i = rate / 100
  return flows(list, freq).reduce((sum, cf, j) => sum + cf * Math.exp(-(j + 1) * Math.log1p(i)), cf0)
}

/** irr(CF0, CFList[, CFFreq]): the rate (%) at which npv is zero. */
export function irr(cf0, list, freq) {
  finite(cf0)
  const all = [cf0, ...flows(list, freq)]
  const f = i => all.reduce((sum, cf, j) => sum + cf * Math.exp(-j * Math.log1p(i)), 0)
  let lo = -0.999999, flo = f(lo)
  for (let hi = -0.99; hi < 1e4; hi = hi < 0 ? hi + 0.01 : hi * 1.1 + 0.01) {
    const fhi = f(hi)
    if (fhi === 0) return hi * 100
    if (Number.isFinite(flo) && Number.isFinite(fhi) && Math.sign(fhi) !== Math.sign(flo)) {
      for (let n = 0; n < 200; n++) {
        const mid = (lo + hi) / 2, fm = f(mid)
        if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm } else hi = mid
      }
      return (lo + hi) / 2 * 100
    }
    lo = hi
    flo = fhi
  }
  fail('NO SIGN CHANGE')
}

// tvm_*( argument order: the other four variables in N, I%, PV, PMT, FV order, then P/Y, C/Y.
// Arguments left out come from the stored TVM variables.
export function tvmCall(name, args, stored = {}) {
  const which = { tvm_N: 'N', 'tvm_I%': 'I', tvm_PV: 'PV', tvm_Pmt: 'PMT', tvm_FV: 'FV' }[name]
  check(which && args.length <= 6, 'ARGUMENT')
  check(args.every(a => typeof a === 'number'), 'DATA TYPE')
  const v = { ...TVM_DEFAULTS, ...stored }
  const order = [...TVM_KEYS.filter(key => key !== which), 'PY', 'CY']
  args.forEach((a, j) => { v[order[j]] = a })
  return solveTvm(which, v)
}
