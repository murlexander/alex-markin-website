// TextBuf: the text of a script (or one shell line) as lines plus a cursor. No DOM.
// The Python editor and the shell input both edit one of these.

const INDENT = '  '       // the CE's Python editor indents by two spaces

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

export class TextBuf {
  constructor(text = '') { this.set(text) }

  /** Replace everything; the cursor goes to the start (end: true puts it after the last character). */
  set(text, { end = false } = {}) {
    this.lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
    this.row = end ? this.lines.length - 1 : 0
    this.col = end ? this.line.length : 0
    this.want = this.col          // the column ↑ ↓ try to keep
    return this
  }

  text() { return this.lines.join('\n') }
  get line() { return this.lines[this.row] }
  get isEmpty() { return this.lines.length === 1 && !this.lines[0] }

  moveTo(row, col = 0) {
    this.row = clamp(row, 0, this.lines.length - 1)
    this.col = this.want = clamp(col, 0, this.line.length)
    return this
  }

  /** Insert text at the cursor; it may contain newlines. */
  insert(str) {
    const parts = String(str).split('\n')
    const head = this.line.slice(0, this.col)
    const tail = this.line.slice(this.col)
    const last = parts.length - 1
    parts[0] = head + parts[0]
    const col = parts[last].length
    parts[last] += tail
    this.lines.splice(this.row, 1, ...parts)
    return this.moveTo(this.row + last, col)
  }

  /** ENTER: a new line with the same indent, one level deeper after a line that ends in ':'. */
  newline() {
    const before = this.line.slice(0, this.col)
    const indent = /^ */.exec(before)[0]
    return this.insert('\n' + indent + (opensBlock(before) ? INDENT : ''))
  }

  /** Delete to the left (a whole indent level inside leading spaces); joins lines at column 0. */
  backspace() {
    if (this.col === 0) {
      if (this.row === 0) return this
      const col = this.lines[this.row - 1].length
      this.lines.splice(this.row - 1, 2, this.lines[this.row - 1] + this.line)
      return this.moveTo(this.row - 1, col)
    }
    const before = this.line.slice(0, this.col)
    const n = /^ +$/.test(before) && before.length % INDENT.length === 0 ? INDENT.length : 1
    this.lines[this.row] = before.slice(0, -n) + this.line.slice(this.col)
    return this.moveTo(this.row, this.col - n)
  }

  /** Delete the character under the cursor; joins the next line at the end of a line. */
  del() {
    if (this.col < this.line.length) this.lines[this.row] = this.line.slice(0, this.col) + this.line.slice(this.col + 1)
    else if (this.row < this.lines.length - 1) this.lines.splice(this.row, 2, this.line + this.lines[this.row + 1])
    return this
  }

  left() {
    if (this.col > 0) return this.moveTo(this.row, this.col - 1)
    return this.row > 0 ? this.moveTo(this.row - 1, Infinity) : this
  }

  right() {
    if (this.col < this.line.length) return this.moveTo(this.row, this.col + 1)
    return this.row < this.lines.length - 1 ? this.moveTo(this.row + 1, 0) : this
  }

  /** Move n lines down (negative: up), keeping the column where the lines are long enough. */
  down(n = 1) {
    this.row = clamp(this.row + n, 0, this.lines.length - 1)
    this.col = Math.min(this.want, this.line.length)
    return this
  }

  up(n = 1) { return this.down(-n) }
  home() { return this.moveTo(this.row, 0) }
  end() { return this.moveTo(this.row, Infinity) }
  top() { return this.moveTo(0, 0) }
  bottom() { return this.moveTo(this.lines.length - 1, Infinity) }

  // ---- the editor's CLEAR key and Tools menu ----
  clearLine() {
    if (this.line) this.cleared = this.line
    this.lines[this.row] = ''
    return this.moveTo(this.row, 0)
  }

  undoClear() {
    if (this.cleared == null) return this
    this.insert(this.cleared)
    this.cleared = null
    return this
  }

  indent() {
    this.lines[this.row] = INDENT + this.line
    return this.moveTo(this.row, this.col + INDENT.length)
  }

  dedent() {
    const n = /^ {0,2}/.exec(this.line)[0].length
    this.lines[this.row] = this.line.slice(n)
    return this.moveTo(this.row, this.col - n)
  }

  insertLineAbove() {
    const indent = /^ */.exec(this.line)[0]
    this.lines.splice(this.row, 0, indent)
    return this.moveTo(this.row, Infinity)
  }

  insertLineBelow(text = '') {
    const indent = /^ */.exec(this.line)[0]
    this.lines.splice(this.row + 1, 0, indent + text)
    return this.moveTo(this.row + 1, Infinity)
  }

  copyLine() { this.clip = this.line; return this }

  cutLine() {
    this.clip = this.line
    if (this.lines.length > 1) this.lines.splice(this.row, 1)
    else this.lines[0] = ''
    return this.moveTo(this.row, 0)
  }

  pasteLineBelow() {
    if (this.clip == null) return this
    this.lines.splice(this.row + 1, 0, this.clip)
    return this.moveTo(this.row + 1, Infinity)
  }
}

/** Does this line start an indented block (ends in ':' once a trailing comment is removed)? */
export function opensBlock(line) {
  return /:\s*$/.test(stripComment(line))
}

/** Remove a trailing # comment, leaving '#' inside quotes alone. */
export function stripComment(line) {
  let quote = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '#') return line.slice(0, i)
  }
  return line
}

/**
 * Is this shell input complete, as the Python REPL decides it? A block (a line ending in ':')
 * runs after an empty line; open brackets or a trailing backslash ask for more.
 */
export function isComplete(lines) {
  let depth = 0
  let block = false
  for (const raw of lines) {
    const line = stripComment(raw)
    let quote = null
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quote) {
        if (ch === '\\') i++
        else if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") quote = ch
      else if ('([{'.includes(ch)) depth++
      else if (')]}'.includes(ch)) depth--
    }
    if (opensBlock(line)) block = true
  }
  const last = lines.at(-1) ?? ''
  if (depth > 0 || /\\$/.test(last)) return false
  return !block || last.trim() === ''
}
