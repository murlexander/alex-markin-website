// EditLine: one line of input as an array of tokens plus a cursor. No DOM.
// TOKENS lists every multi-character token so text can be split back into tokens.

import { KEYS } from './keys.js'

const MULTI = new Set()

/** Register multi-character tokens (menus and apps add theirs). */
export function registerTokens(tokens) {
  for (const t of tokens) if (typeof t === 'string' && t.length > 1) MULTI.add(t)
  sorted = null
}

let sorted = null
const byLength = () => (sorted ??= [...MULTI].sort((a, b) => b.length - a.length))

registerTokens(Object.values(KEYS).flatMap(key => [key.token, key.second?.token, key.alpha?.token]))
registerTokens(['L₁', 'L₂', 'L₃', 'L₄', 'L₅', 'L₆', 'Ans', '⁻¹', ' and ', ' or ', ' xor ', ' nPr ', ' nCr ',
  '►Frac', '►Dec', '►F◄►D', '►n/d◄►Un/d', '►DMS', '►Rect', '►Polar', '³√(', 'ˣ√',
  ...'1234567890'.split('').map(d => 'Y' + '₁₂₃₄₅₆₇₈₉₀'['1234567890'.indexOf(d)])])

/** Split text into tokens: longest known token first, otherwise one character. */
export function tokenize(text) {
  const out = []
  const list = byLength()
  let i = 0
  while (i < text.length) {
    const hit = list.find(t => text.startsWith(t, i))
    const tok = hit ?? String.fromCodePoint(text.codePointAt(i))
    out.push(tok)
    i += tok.length
  }
  return out
}

export class EditLine {
  constructor(text = '') {
    this.replaceOnType = false
    this.tokens = []
    this.cursor = 0
    this.insert = false          // TI default is overwrite; INS toggles
    if (text) this.set(text)
  }

  get length() { return this.tokens.length }
  get isEmpty() { return this.tokens.length === 0 }
  text() { return this.tokens.join('') }

  /** Replace the whole line; the cursor goes to the end. Accepts text or a token array. */
  set(value) {
    this.replaceOnType = false
    this.tokens = Array.isArray(value) ? value.slice() : tokenize(String(value ?? ''))
    this.cursor = this.tokens.length
    this.insert = false
    return this
  }

  clear() { return this.set([]) }

  // A freshly focused field accepts a replacement. Cursor movement opts into editing instead.
  focusField() {
    this.home()
    this.insert = false
    this.replaceOnType = true
    return this
  }

  /** Type one token at the cursor (overwrites the token under the cursor unless inserting). */
  type(token) {
    if (this.replaceOnType) this.clear()
    const replace = this.insert || this.cursor >= this.tokens.length ? 0 : 1
    this.tokens.splice(this.cursor, replace, token)
    this.cursor++
    return this
  }

  /** Paste a token, a token array or text; always inserts, never overwrites. */
  paste(value) {
    if (this.replaceOnType) this.clear()
    const toks = Array.isArray(value) ? value : tokenize(String(value))
    this.tokens.splice(this.cursor, 0, ...toks)
    this.cursor += toks.length
    return this
  }

  /** DEL removes the token under the cursor; at the end of the line it removes the last one. */
  del() {
    if (this.cursor < this.tokens.length) this.tokens.splice(this.cursor, 1)
    else if (this.cursor > 0) this.tokens.splice(--this.cursor, 1)
    return this
  }

  left() { if (this.cursor > 0) this.cursor--; return this }
  right() { if (this.cursor < this.tokens.length) this.cursor++; return this }
  home() { this.cursor = 0; return this }
  end() { this.cursor = this.tokens.length; return this }
  toggleInsert() { this.insert = !this.insert; return this }

  /** Character offset of token index i (default: the cursor). */
  offsetOf(i = this.cursor) {
    let n = 0
    for (let j = 0; j < i && j < this.tokens.length; j++) n += this.tokens[j].length
    return n
  }

  /** Put the cursor on the token that contains character offset `pos`. */
  seek(pos) {
    this.replaceOnType = false
    let n = 0
    this.cursor = this.tokens.length
    for (let i = 0; i < this.tokens.length; i++) {
      n += this.tokens[i].length
      if (pos < n) { this.cursor = i; break }
    }
    return this
  }

  /**
   * Apply a key event. Handles token keys, del, 2nd+del (INS), left/right, 2nd+left/right, clear.
   * Returns true when the key was used.
   */
  key(ev) {
    if (['del', '2nd+del', 'left', 'right', '2nd+left', '2nd+right'].includes(ev.cmd)) this.replaceOnType = false
    switch (ev.cmd) {
      case 'del': this.del(); this.insert = false; return true
      case '2nd+del': this.toggleInsert(); return true
      case 'left': this.left(); this.insert = false; return true
      case 'right': this.right(); this.insert = false; return true
      case '2nd+left': this.home(); return true
      case '2nd+right': this.end(); return true
      case 'clear': this.clear(); return true
    }
    if (ev.token != null) { this.type(ev.token); return true }
    return false
  }
}
