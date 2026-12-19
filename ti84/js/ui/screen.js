// The calculator screen: a 320×240 logical-pixel canvas with a text grid, drawing primitives,
// a soft-key bar and a record of every string drawn (for calc.screenText()).
// With no canvas (Node tests) every drawing call is a no-op and only the text record is kept.

import { fontOf, cells, drawCell } from './font.js'

export const W = 320, H = 240, STATUS_H = 30
export const TEXT = { x: 4, y: 30, cw: 12, ch: 21, cols: 26, rows: 10 }
export const GRAPH = { x: 27, y: 37, w: 265, h: 165 }
export const SOFTKEYS = { y: 218, h: 22, w: 64 }

// TI-84 Plus CE colour names (also the ti_plotlib / graph style colours).
export const COLORS = {
  BLUE: '#0000ff', RED: '#ff0000', BLACK: '#000000', MAGENTA: '#ff00ff', GREEN: '#009f00',
  ORANGE: '#ff8f20', BROWN: '#b62000', NAVY: '#000086', LTBLUE: '#0093ff', YELLOW: '#ffff00',
  WHITE: '#ffffff', LTGRAY: '#e7e2e7', MEDGRAY: '#c7c3c7', GRAY: '#8f8b8f', DARKGRAY: '#515551',
  STATUS: '#3d4043', CURSOR: '#000000', SELECT: '#000000'
}

export class Screen {
  constructor(canvas = null) {
    this.canvas = canvas
    this.ctx = canvas ? canvas.getContext('2d') : null
    this.scale = 1
    this.items = []                 // { x, y, str, adv, status }
    this.cursorState = { on: true, shift: null, insert: false }
    this.W = W; this.H = H; this.STATUS_H = STATUS_H
    this.TEXT = TEXT; this.GRAPH = GRAPH; this.SOFTKEYS = SOFTKEYS; this.COLORS = COLORS
    if (canvas) this.resize()
  }

  /** Match the backing store to the element's CSS size (whole multiples of 320×240, min 2×). */
  resize() {
    if (!this.canvas) return false
    const css = this.canvas.clientWidth || W
    const scale = Math.max(2, Math.min(6, Math.ceil(css * (globalThis.devicePixelRatio || 1) / W)))
    if (scale === this.scale && this.canvas.width === W * scale) return false
    this.scale = scale
    this.canvas.width = W * scale
    this.canvas.height = H * scale
    return true
  }

  /** Start a frame: forget recorded text, reset the transform and clip, paint the screen white. */
  begin() {
    this.items = []
    const c = this.ctx
    if (!c) return
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0)
    this._clipped = false
    c.fillStyle = COLORS.WHITE
    c.fillRect(0, 0, W, H)
  }

  /** Clear everything below the status bar. */
  clear(color = COLORS.WHITE) {
    this.items = this.items.filter(it => it.status)
    this.fillRect(0, STATUS_H, W, H - STATUS_H, color)
  }

  // ---- primitives (logical pixels) ----
  fillRect(x, y, w, h, color = COLORS.BLACK) {
    if (!this.ctx) return
    this.ctx.fillStyle = color
    this.ctx.fillRect(x, y, w, h)
  }

  strokeRect(x, y, w, h, color = COLORS.BLACK, width = 1) {
    if (!this.ctx) return
    this.ctx.strokeStyle = color
    this.ctx.lineWidth = width
    this.ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  }

  line(x1, y1, x2, y2, color = COLORS.BLACK, width = 1) {
    const c = this.ctx
    if (!c) return
    c.strokeStyle = color
    c.lineWidth = width
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(x1 + 0.5, y1 + 0.5)
    c.lineTo(x2 + 0.5, y2 + 0.5)
    c.stroke()
  }

  /** Draw a connected path through points [[x, y], …]; much faster than many line() calls. */
  polyline(points, color = COLORS.BLACK, width = 1) {
    const c = this.ctx
    if (!c || points.length < 2) return
    c.strokeStyle = color
    c.lineWidth = width
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.beginPath()
    points.forEach(([x, y], i) => (i ? c.lineTo(x + 0.5, y + 0.5) : c.moveTo(x + 0.5, y + 0.5)))
    c.stroke()
  }

  pixel(x, y, color = COLORS.BLACK, size = 1) { this.fillRect(x, y, size, size, color) }

  circle(cx, cy, r, color = COLORS.BLACK, { fill = false, width = 1 } = {}) {
    const c = this.ctx
    if (!c) return
    c.beginPath()
    c.arc(cx + 0.5, cy + 0.5, r, 0, Math.PI * 2)
    if (fill) { c.fillStyle = color; c.fill() } else { c.strokeStyle = color; c.lineWidth = width; c.stroke() }
  }

  /** Restrict drawing to a rectangle; setClip() or setClip(null) removes the restriction. */
  setClip(x, y, w, h) {
    const c = this.ctx
    if (!c) return
    if (this._clipped) { c.restore(); this._clipped = false }
    if (x == null) return
    c.save()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    this._clipped = true
  }

  /**
   * Copy a rectangle of the screen (e.g. a finished graph) so later frames can put it back
   * without recomputing. Returns null without a canvas.
   */
  capture(x, y, w, h) {
    if (!this.ctx) return null
    const k = this.scale
    const canvas = this.canvas.ownerDocument.createElement('canvas')
    canvas.width = w * k
    canvas.height = h * k
    canvas.getContext('2d').drawImage(this.canvas, x * k, y * k, w * k, h * k, 0, 0, w * k, h * k)
    return { canvas, w, h }
  }

  /** Draw a capture() result (or any canvas / image as { canvas, w, h }) at (x, y). */
  paste(image, x, y) {
    if (this.ctx && image) this.ctx.drawImage(image.canvas, x, y, image.w, image.h)
  }

  // ---- text ----
  textWidth(str, font = 'large') { return cells(str).length * fontOf(font).adv }

  /**
   * Draw text with its top-left at pixel (x, y). opts: font 'large'|'small', color, bg,
   * inverse (white on black, or on `color`), bold, align 'left'|'right'|'center' (x is then the
   * right edge / centre), record:false to keep it out of screenText(). Returns the width.
   */
  textPx(x, y, str, opts = {}) {
    const f = fontOf(opts.font)
    const cs = cells(str)
    const width = cs.length * f.adv
    if (opts.align === 'right') x -= width
    else if (opts.align === 'center') x -= width / 2
    let ink = opts.color ?? COLORS.BLACK
    let bg = opts.bg ?? null
    if (opts.inverse) { bg = ink; ink = opts.bg ?? COLORS.WHITE }
    if (opts.record !== false && cs.length) this.items.push({ x, y, str: cs.join(''), adv: f.adv, status: !!opts.status })
    const c = this.ctx
    if (!c) return width
    if (bg) { c.fillStyle = bg; c.fillRect(x, y, width, f.h) }
    c.fillStyle = ink
    cs.forEach((cell, i) => drawCell(c, cell, x + i * f.adv, y, f, opts.bold))
    return width
  }

  /** Draw text on the 26×10 home grid (large font). Same opts as textPx. */
  text(col, row, str, opts = {}) {
    return this.textPx(TEXT.x + col * TEXT.cw, TEXT.y + row * TEXT.ch, str, opts)
  }

  /** Right-align text so it ends at grid column `endCol` (default: the last column). */
  textRight(row, str, opts = {}, endCol = TEXT.cols) {
    return this.text(endCol - cells(str).length, row, str, opts)
  }

  /** Blank grid cells (white, or `color`). */
  clearCells(col, row, n = TEXT.cols - col, color = COLORS.WHITE) {
    this.fillRect(TEXT.x + col * TEXT.cw, TEXT.y + row * TEXT.ch, n * TEXT.cw, TEXT.ch, color)
  }

  // ---- cursor and edit lines ----
  /**
   * Draw the entry cursor over the cell at pixel (x, y): a block (overwrite) or underline (insert),
   * with ↑ for 2nd and A for alpha. Hidden on the off phase of the blink.
   */
  cursorPx(x, y, opts = {}) {
    const { on, shift, insert } = this.cursorState
    if (!on && !opts.steady) return
    const f = fontOf(opts.font)
    const color = opts.color ?? COLORS.CURSOR
    const mark = shift === '2nd' ? '↑' : shift === 'alpha' ? 'A' : ''
    if (insert && !mark) return this.fillRect(x, y + f.h - 4, f.adv, 3, color)
    this.fillRect(x, y + 1, f.adv, f.h - 2, color)
    if (mark) this.textPx(x, y, mark, { font: opts.font, color: COLORS.WHITE, record: false })
    if (insert) this.fillRect(x, y + f.h - 3, f.adv, 2, COLORS.WHITE)
  }

  cursor(col, row, opts) { this.cursorPx(TEXT.x + col * TEXT.cw, TEXT.y + row * TEXT.ch, opts) }

  /**
   * Draw an EditLine. Grid form: { col, row, cols } wraps onto following rows from column 0 like
   * the home screen (wrap:false keeps one row and scrolls sideways). Pixel form: { x, y, font,
   * cols } is always one row. `prefix` is drawn first (e.g. 'X='). `focused:false` hides the
   * cursor. Returns the number of rows used.
   */
  editLine(editor, opts = {}) {
    const font = opts.font ?? 'large'
    const f = fontOf(font)
    const pixel = opts.x != null
    const x0 = pixel ? opts.x : TEXT.x
    const y0 = pixel ? opts.y : TEXT.y + (opts.row ?? 0) * TEXT.ch
    const col0 = pixel ? 0 : opts.col ?? 0
    const perRow = pixel ? opts.cols ?? Math.floor((W - x0) / f.adv) : TEXT.cols
    const wrap = !pixel && opts.wrap !== false
    const lineEnd = pixel ? perRow : Math.min(TEXT.cols, col0 + (opts.cols ?? TEXT.cols - col0))
    const prefix = cells(opts.prefix ?? '')
    const chars = [...prefix, ...editor.tokens.flatMap(t => cells(t))]
    let cur = prefix.length
    for (let i = 0; i < editor.cursor; i++) cur += cells(editor.tokens[i]).length
    const style = { font, color: opts.color, bg: opts.bg }
    let rows = 1
    const place = i => {                      // character index → [x, y]
      if (!wrap) return [x0 + (col0 + i) * f.adv, y0]
      const first = lineEnd - col0
      if (i < first) return [x0 + (col0 + i) * f.adv, y0]
      const j = i - first
      return [x0 + (j % perRow) * f.adv, y0 + (1 + Math.floor(j / perRow)) * f.h]
    }
    let from = 0
    if (!wrap) {
      const room = lineEnd - col0
      if (cur >= room) from = cur - room + 1
      const shown = chars.slice(from, from + room)
      this.textPx(x0 + col0 * f.adv, y0, shown.join(''), style)
    } else {
      const first = lineEnd - col0
      rows = chars.length + 1 <= first ? 1 : 1 + Math.ceil((chars.length + 1 - first) / perRow)
      for (let start = 0, n = first; start < chars.length; start += n, n = perRow) {
        const [x, y] = place(start)
        this.textPx(x, y, chars.slice(start, start + n).join(''), style)
      }
    }
    if (opts.focused !== false) {
      const [cx, cy] = place(cur - from)
      this.cursorPx(cx, cy, { font, color: opts.cursorColor })
    }
    return rows
  }

  // ---- soft keys and graph-area text ----
  /** Draw up to five soft-key labels above y= window zoom trace graph. Falsy entries stay empty. */
  softKeys(labels = []) {
    const { y, h, w } = SOFTKEYS
    this.fillRect(0, y - 1, W, h + 1, COLORS.WHITE)
    for (let i = 0; i < 5; i++) {
      if (!labels[i]) continue
      this.fillRect(i * w + 2, y, w - 4, h, COLORS.LTGRAY)
      this.strokeRect(i * w + 2, y, w - 4, h, COLORS.GRAY)
      this.textPx(i * w + w / 2, y + 4, String(labels[i]).slice(0, 7), { font: 'small', align: 'center' })
    }
  }

  /**
   * Text inside the graph area on a white strip. line 0 is the bottom line, 1 the one above;
   * negative lines count from the top (-1 is the top line). opts as textPx plus align.
   */
  graphText(line, str, opts = {}) {
    const f = fontOf(opts.font ?? 'small')
    const y = line >= 0 ? GRAPH.y + GRAPH.h - (line + 1) * f.h : GRAPH.y + (-line - 1) * f.h
    const width = this.textWidth(str, opts.font ?? 'small')
    const x = opts.align === 'right' ? GRAPH.x + GRAPH.w - width - 1
      : opts.align === 'center' ? GRAPH.x + (GRAPH.w - width) / 2 : GRAPH.x + 1
    this.textPx(x, y, str, { font: 'small', bg: COLORS.WHITE, ...opts, align: 'left' })
    return { x, y, width }
  }

  /** Everything drawn as text this frame, laid out as lines (status bar only when asked). */
  toText({ status = false } = {}) {
    const rows = new Map()
    for (const it of this.items) {
      if (it.status && !status) continue
      if (!rows.has(it.y)) rows.set(it.y, [])
      rows.get(it.y).push(it)
    }
    const lines = [...rows.keys()].sort((a, b) => a - b).map(y => {
      const line = []                       // later text overwrites earlier text in the same cells
      for (const it of rows.get(y)) {
        const col = Math.max(0, Math.round((it.x - TEXT.x) / it.adv))
        cells(it.str).forEach((ch, i) => { line[col + i] = ch })
      }
      return Array.from(line, ch => ch ?? ' ').join('').trimEnd()
    })
    return lines.join('\n')
  }
}
