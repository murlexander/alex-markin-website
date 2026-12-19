// Small helpers shared by apps.

const SUBS = '₀₁₂₃₄₅₆₇₈₉'

/** 'L₁' → 'L1', '∟ABC' → 'ABC'; null when the text is not a list name. */
export function listKey(text) {
  const t = text.trim()
  const m = /^L([₁-₆])$/.exec(t)
  if (m) return 'L' + SUBS.indexOf(m[1])
  return /^∟?[A-Zθ][A-Zθ0-9]{0,4}$/.test(t) && t !== 'L' ? t.replace('∟', '') : null
}

/** 'L1' → 'L₁'; named lists get the ∟ prefix. */
export function listLabel(key) {
  return /^L[1-6]$/.test(key) ? 'L' + SUBS[key[1]] : '∟' + key
}

/** 'Y₁' → '1' (the key in state.y); null when the text is not a Y variable. */
export function yKey(text) {
  const m = /^Y([₀-₉])$/.exec(text.trim())
  return m ? String(SUBS.indexOf(m[1])) : null
}

/** '1' → 'Y₁'. */
export const yLabel = key => 'Y' + SUBS[Number(key)]

/** Evaluate text with the engine without disturbing Ans. Returns the engine's result object. */
export function evaluateQuietly(calc, text) {
  const ans = calc.state.ans
  const res = calc.engine.evaluateLine(text, calc.state)
  calc.state.ans = ans
  return res
}

/** Evaluate text to a real number without disturbing Ans. Throws { error, pos } otherwise. */
export function numberFrom(calc, text) {
  const res = evaluateQuietly(calc, text)
  if (!res.ok) throw { error: res.error, pos: res.pos }
  if (typeof res.value !== 'number') throw { error: 'DATA TYPE', pos: 0 }
  return res.value
}

/** Format a number with the engine so it fits `width` characters, dropping digits as needed. */
export function fit(calc, value, width) {
  let text = calc.engine.format(value, calc.state)
  for (let digits = 9; text.length > width && digits > 0; digits--) {
    text = calc.engine.format(Number(value.toPrecision(digits)), calc.state)
  }
  return text.slice(0, width)
}
