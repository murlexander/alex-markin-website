import { check, fail } from './errors.js'
import { systemPattern } from './system.js'

const functions = [
  'sin⁻¹', 'cos⁻¹', 'tan⁻¹', 'sin', 'cos', 'tan', 'log', 'ln', '10^', 'ℯ^', '√', '³√',
  'conj', 'real', 'imag', 'angle', 'abs', 'round', 'iPart', 'fPart', 'int', 'min', 'max', 'lcm', 'gcd', 'remainder',
  'fnInt', 'nDeriv', 'fMin', 'fMax', 'logBASE', 'Σ', 'solve', 'rand', 'randInt', 'randNorm',
  'randBin', 'randIntNoRep', 'normalpdf', 'normalcdf', 'invNorm', 'binompdf', 'binomcdf',
  'poissonpdf', 'poissoncdf', 'geometpdf', 'geometcdf', 'invT', 'tpdf', 'tcdf', 'χ²pdf',
  'χ²cdf', 'Fpdf', 'Fcdf', 'seq', 'sum', 'prod', 'mean', 'median', 'stdDev', 'variance',
  'cumSum', 'ΔList', 'SortA', 'SortD', 'dim', 'augment', 'not', 'Fill', 'piecewise',
  'R►Pr', 'R►Pθ', 'P►Rx', 'P►Ry', 'npv', 'irr'
]
const fnPattern = new RegExp('(?:' + functions.join('|').replaceAll('^', '\\^') + ')\\(', 'y')
// Finance: tvm_FV alone uses the stored TVM variables; tvm_FV(…) takes up to six arguments.
const finance = /tvm_(?:Pmt|I%|PV|N|FV)\(?/y
const number = /(?:\d+(?:\.\d*)?|\.\d+)(?:ᴇ[⁻+-]?\d+)?|ᴇ[⁻+-]?\d+/y
const special = /rand|RegEQ/y
const commands = /(?:[12]-Var Stats|Med-Med|LinReg\((?:ax\+b|a\+bx)\)|QuadReg|CubicReg|QuartReg|LnReg|ExpReg|PwrReg|Logistic|SinReg|DiagnosticOn|DiagnosticOff|ClrList|ClrAllLists)(?=\s|:|$|L[₁-₆]|∟|Y[₀-₉]|\{)/y
const names = /L[₁-₆]|Y[₀-₉]|∟[A-Zθ][A-Zθ0-9]{0,4}|Ans|LEFT|CENTER|RIGHT|[A-Zθπℯi]/y
const ops = /Un\/d|►n\/d◄►Un\/d|►DMS|►F◄►D|►Frac|►Dec|⁻¹|ˣ√|nPr|nCr|and|xor|or|[°ʳ²³⁻!^*/+→=≠>≥<≤,:(){}-]/y
const order = {
  or: 1, xor: 1, and: 2, '=': 3, '≠': 3, '>': 3, '≥': 3, '<': 3, '≤': 3,
  '+': 4, '-': 4, '*': 5, '/': 5, nPr: 6, nCr: 6, '^': 8, 'ˣ√': 8
}
const postfix = new Set(['Un/d', '²', '³', '⁻¹', '!', '°', 'ʳ', '►Frac', '►Dec', '►F◄►D', '►n/d◄►Un/d', '►DMS'])

function tokenize(src) {
  const tokens = []
  for (let pos = 0; pos < src.length;) {
    if (/\s/.test(src[pos])) { pos++; continue }
    let token
    for (const pattern of [commands, finance, fnPattern, number, ops, special, systemPattern, names, /"[^"]*"/y]) {
      pattern.lastIndex = pos
      const match = pattern.exec(src)
      if (!match) continue
      const raw = match[0]
      let type = 'op', value = raw
      if (pattern === commands) type = 'command'
      else if (pattern === finance) {
        type = 'call'
        value = raw.replace('(', '')
      } else if (pattern === systemPattern) type = 'system'
      else if (pattern === fnPattern) {
        type = 'call'
        value = raw.slice(0, -1)
      } else if (pattern === number) {
        type = 'number'
        value = Number(raw.replace(/^ᴇ/, '1ᴇ').replace('ᴇ', 'e').replace('⁻', '-'))
      } else if (pattern === names || pattern === special) {
        if (raw === 'RegEQ') type = 'y'
        else if (raw.startsWith('∟')) { type = 'list'; value = raw.slice(1) }
        else if (/[₀-₉]/.test(raw)) {
          type = raw[0] === 'L' ? 'list' : 'y'
          value = (type === 'list' ? 'L' : '') + (raw.charCodeAt(1) - 0x2080)
        } else if (/^[A-Zθ]$/.test(raw)) type = 'var'
        else if (['LEFT', 'CENTER', 'RIGHT'].includes(raw)) type = 'tail'
        else type = 'constant'
      } else if (raw[0] === '"') {
        type = 'string'
        value = raw.slice(1, -1)
      }
      token = { type, value, pos }
      if (pattern === finance && !raw.endsWith('(')) token.bare = true      // no argument list follows
      pos += raw.length
      break
    }
    if (!token) fail('SYNTAX', pos)
    tokens.push(token)
  }
  tokens.push({ type: 'end', pos: src.length })
  return tokens
}

// Positions are zero-based UTF-16 offsets into the original joined entry.
export function parse(src) {
  const tokens = tokenize(src)
  let i = 0
  const peek = () => tokens[i]
  const at = op => peek().type === 'op' && peek().value === op
  const take = op => at(op) && !!tokens[i++]
  const expect = op => check(take(op), 'SYNTAX', peek().pos)
  function close() {
    if (peek().type !== 'end' && !at(':') && !at('→')) expect(')')
  }
  function args(list = false) {
    const values = []
    if (!at(list ? '}' : ')') && peek().type !== 'end') {
      do { values.push(expr()) } while (take(','))
    }
    if (list) expect('}')
    else close()
    return values
  }
  function atom() {
    const t = tokens[i++]
    // Mixed numbers may be typed with the Un/d token or recalled as "2 1/3".
    if (t.type === 'number' && Number.isInteger(t.value)) {
      const start = i + Number(at('Un/d'))
      const [num, slash, den] = tokens.slice(start, start + 3)
      if (num?.type === 'number' && slash?.value === '/' && den?.type === 'number' &&
          Number.isInteger(num.value) && Number.isInteger(den.value)) {
        i = start + 3
        const part = { ...slash, args: [num, den] }
        const sum = { type: 'op', value: '+', pos: t.pos, args: [t, part] }
        return { type: 'op', value: 'Un/d', pos: t.pos, args: [sum] }
      }
    }
    if (t.type === 'call') return { ...t, args: t.bare ? [] : args() }
    if (t.type === 'list' || t.type === 'y') return take('(') ? { ...t, args: args() } : t
    if (t.type === 'end' || t.type === 'command') fail('SYNTAX', t.pos)
    if (t.type !== 'op') return t
    switch (t.value) {
      case 'Un/d': return { ...t, args: [expr()] }
      case '⁻': return { ...t, args: [expr(7)] }
      case '(': {
        const node = expr()
        close()
        return node
      }
      case '{': return { ...t, type: 'literal', args: args(true) }
      default: fail('SYNTAX', t.pos)
    }
  }
  function expr(min = 1) {
    let left = atom()
    while (true) {
      const t = peek()
      if (t.type === 'op' && postfix.has(t.value)) {
        i++
        left = { ...t, args: [left] }
        continue
      }
      const implicit = (t.type === 'number' && tokens[i - 1].type !== 'number') ||
        at('(') || at('{') || ['call', 'var', 'constant', 'list', 'y', 'system'].includes(t.type)
      const op = implicit ? '*' : t.type === 'op' ? t.value : ''
      if (!(order[op] >= min)) return left
      if (!implicit) i++
      // All binary operators, including powers, associate to the left.
      left = { type: 'op', value: op, pos: t.pos, args: [left, expr(order[op] + 1)] }
    }
  }
  const lines = []
  do {
    if (peek().type === 'command') {
      const command = tokens[i++], args = []
      if (!at(':') && peek().type !== 'end') {
        do { args.push(expr()) } while (take(','))
      }
      lines.push({ node: { ...command, args }, targets: [] })
      continue
    }
    const node = expr()
    const targets = []
    while (take('→')) targets.push(atom())
    lines.push({ node, targets })
  } while (take(':'))
  check(peek().type === 'end', 'SYNTAX', peek().pos)
  return lines
}
