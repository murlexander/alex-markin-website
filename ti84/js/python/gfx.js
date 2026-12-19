// Draws the display list that ti_system / ti_plotlib / ti_draw produce (see shims.js) on the
// calculator Screen. Ops are plain arrays: [name, …args], coordinates in screen pixels.

const TOP = 30            // the Python app draws below the status bar: 320 × 210
const ROW = 17            // ti_system.disp_at rows (1…11)
const WHITE = '#ffffff'
const DASH = { dot: [1, 3], dash: [6, 4] }

const px = Math.round

const DRAW = {
  line(s, x1, y1, x2, y2, color, width = 1, style = 'solid') {
    s.ctx?.setLineDash(DASH[style] ?? [])
    s.line(px(x1), px(y1), px(x2), px(y2), color, width)
    s.ctx?.setLineDash([])
  },
  rect(s, x, y, w, h, color, fill, width = 1) {
    if (fill) s.fillRect(px(x), px(y), px(w), px(h), color)
    else s.strokeRect(px(x), px(y), px(w), px(h), color, width)
  },
  circ(s, x, y, r, color, fill, width = 1) { s.circle(px(x), px(y), r, color, { fill: !!fill, width }) },
  px(s, x, y, color, size = 1) { s.pixel(px(x - (size - 1) / 2), px(y - (size - 1) / 2), color, size) },
  poly(s, points, color, fill, width = 1) {
    const pts = String(points).split(' ').map(p => p.split(',').map(Number))
    if (fill && s.ctx) {
      s.ctx.fillStyle = color
      s.ctx.beginPath()
      pts.forEach(([x, y], i) => (i ? s.ctx.lineTo(x, y) : s.ctx.moveTo(x, y)))
      s.ctx.fill()
    }
    s.polyline([...pts, pts[0]], color, width)
  },
  txt(s, x, y, text, align, color, font) {
    s.textPx(px(x), px(y), text, { font: font === 'small' ? 'small' : 'medium', align, color })
  },
  row(s, row, text, align, textOnly = false) {
    const y = TOP + (row - 1) * ROW
    if (!textOnly) s.fillRect(0, y, s.W, ROW, WHITE)
    const x = align === 'center' ? s.W / 2 : align === 'right' ? s.W : 0
    s.textPx(x, y, String(text).slice(0, 32), { font: 'medium', align })
  }
}

/** Paint ops[from…] over what is already there (from = 0 starts on a white screen). */
export function drawOps(s, ops, from = 0, only = null) {
  if (from === 0 && !only) s.fillRect(0, TOP, s.W, s.H - TOP, WHITE)
  s.setClip(0, TOP, s.W, s.H - TOP)
  for (let i = from; i < ops.length; i++) {
    const [name, ...args] = ops[i]
    if (!only) DRAW[name]?.(s, ...args)
    else if (only.has(name)) DRAW[name](s, ...args.slice(0, name === 'row' ? 3 : 6), true)   // text only, over the image
  }
  s.setClip()
}

const TEXT_OPS = new Set(['txt', 'row'])
const CACHE_FROM = 1500   // longer display lists are painted once and kept as an image
const MAX_OPS = 100000

/**
 * The picture a run has drawn so far. render() paints it each frame; long lists are cached
 * as an image (browser only) and only the text is drawn again so screenText() still sees it.
 */
export class Picture {
  constructor() { this.clear() }

  clear() {
    this.ops = []
    this.image = null
    this.cached = 0
  }

  add(op) {
    if (op[0] === 'clr') this.clear()
    else if (DRAW[op[0]] && this.ops.length < MAX_OPS) this.ops.push(op)
  }

  render(s) {
    if (this.image && this.image.scale !== s.scale) { this.image = null; this.cached = 0 }
    if (this.image) {
      s.paste(this.image, 0, TOP)
      drawOps(s, this.ops.slice(0, this.cached), 0, TEXT_OPS)
    }
    drawOps(s, this.ops, this.cached)
    if (this.ops.length - this.cached < CACHE_FROM) return
    const image = s.capture(0, TOP, s.W, s.H - TOP)
    if (image) {
      this.image = { ...image, scale: s.scale }
      this.cached = this.ops.length
    }
  }
}
