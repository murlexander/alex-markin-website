export function fail(code, pos) {
  throw Object.assign(new Error(code), { code, error: code, pos })
}

export function check(condition, code = 'DOMAIN', pos) {
  if (!condition) fail(code, pos)
}

export function real(x) {
  check(typeof x === 'number', 'DATA TYPE')
  check(!Number.isNaN(x))
  check(Math.abs(x) < 1e100, 'OVERFLOW')
  return Math.abs(x) < 1e-99 ? 0 : x
}

export function dimension(n, min = 1) {
  check(Number.isInteger(n) && n >= min && n <= 999, 'INVALID DIM')
  return n
}
