// Continued fractions converge in a few steps even for irreducible decimals.
export function toFrac(x) {
  if (!Number.isFinite(x) || !Number.isSafeInteger(Math.trunc(x))) return null
  const abs = Math.abs(x)
  let a = 0, b = 1, c = 1, d = 0, t = abs
  while (true) {
    const k = Math.floor(t)
    const num = k * c + a, den = k * d + b
    if (den > 9999 || !Number.isSafeInteger(num)) return null
    if (Math.abs(num / den - abs) <= 1e-10 * Math.min(1, abs * 10)) {
      return { num: Math.sign(x) * num, den }
    }
    a = c
    b = d
    c = num
    d = den
    t = 1 / (t - k)
  }
}

// Shift in decimal to avoid binary tie errors such as 1.005.toFixed(2).
export function rounded(x, places) {
  const [m, e] = Math.abs(x).toExponential(13).split('e')
  if (+e + places >= 14) return x
  return Math.sign(x) * Number(Math.round(Number(m + 'e' + (+e + places))) + 'e' + -places)
}

function decimal(x, mode, precision = 10) {
  const fix = Number.isInteger(mode.float) ? mode.float : null
  x = +x.toPrecision(14)
  if (fix === null) x = +x.toPrecision(precision)
  const sci = mode.notation === 'SCI' || mode.notation === 'ENG' ||
    x >= 1e10 || (x > 0 && x < 1e-3)
  let exp = 0
  if (sci && x) {
    const step = mode.notation === 'ENG' ? 3 : 1
    exp = step * Math.floor(+x.toExponential().split('e')[1] / step)
    x = +(x / 10 ** exp).toPrecision(14)
    if (fix !== null && rounded(x, fix) >= 10 ** step) {
      exp += step
      x = 1
    }
  }
  const digits = fix === null ? String(x) : rounded(x, fix).toFixed(fix)
  return digits.replace(/^0\./, '.') + (sci ? 'ᴇ' + String(exp).replace('-', '⁻') : '')
}

// A stored Classic equation retains the CE's 14 significant digits, independent of display mode.
export function coefficient(value) {
  return (value < 0 ? '⁻' : '') + decimal(Math.abs(value), {}, 14)
}

export function format(value, state, conversion = undefined) {
  const mode = state?.mode ?? {}
  if (Array.isArray(value)) return '{' + value.map(x => format(x, state, conversion)).join(' ') + '}'
  if (!Number.isFinite(value)) return String(value)
  const x = Math.abs(value)
  let text
  if (conversion === '►DMS') {
    const seconds = rounded(x * 3600, 6)
    return (value < 0 ? '⁻' : '') + Math.floor(seconds / 3600) + '°' +
      Math.floor(seconds / 60) % 60 + "'" + rounded(seconds % 60, 6) + '"'
  }
  const fractionMode = mode.answers === 'FRAC-APPROX'
  const toggleMixed = conversion === '►n/d◄►Un/d'
  if (conversion === '►Frac' || conversion === 'Un/d' || toggleMixed || (conversion === '►F◄►D' && !fractionMode) ||
      (!conversion && fractionMode)) {
    const frac = toFrac(x)
    if (frac && frac.den !== 1) {
      const { num, den } = frac
      text = (conversion === 'Un/d' || (mode.fracType === 'Un/d') !== toggleMixed) && num > den
        ? Math.floor(num / den) + ' ' + num % den + '/' + den
        : num + '/' + den
    }
  }
  text ??= decimal(x, mode)
  return (value < 0 && !/^\.?0+(?:ᴇ.*)?$/.test(text) ? '⁻' : '') + text
}
