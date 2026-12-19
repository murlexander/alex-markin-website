// Fonts for the canvas screen. Text is drawn one character per fixed-width cell, so the
// grid stays exact whatever font the browser ends up with. A few TI characters that web fonts
// lack or draw badly are drawn here instead.

export const FONT_FAMILY = '"JetBrains Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace'
// The screen font is served from this project's fonts/ folder (no third-party request).
export const FONT_URL = new URL('../../fonts/fonts.css', import.meta.url).href

// adv: cell width, h: cell height, size: font px, base: baseline offset from the cell top
export const FONTS = {
  large: { adv: 12, h: 21, size: 18, base: 16, weight: 500 },
  medium: { adv: 10, h: 17, size: 15, base: 13, weight: 500 },
  small: { adv: 8, h: 14, size: 12, base: 11, weight: 500 }
}

/** Add the local font stylesheet once (the page may already link it) and resolve when the font can be used on a canvas. */
export function loadFont(doc = globalThis.document) {
  if (!doc) return Promise.resolve()
  if (!doc.querySelector('link[data-gdc-font], link[href$="fonts/fonts.css"]')) {
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = FONT_URL
    link.dataset.gdcFont = ''
    doc.head.appendChild(link)
  }
  const want = Object.values(FONTS).map(f => doc.fonts?.load(`${f.weight} ${f.size}px ${FONT_FAMILY}`, 'A√π'))
  return Promise.all(want).catch(() => {})
}

const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', 'ˣ': 'x', 'ʳ': 'r', 'ᵀ': 'T' }
const SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' }

// Characters drawn as another glyph, scaled and shifted: [glyph, scale, dy as a fraction of size, italic]
const SCALED = { 'ᴇ': ['E', 0.72, 0], 'ℯ': ['e', 1, 0, true] }
for (const [c, g] of Object.entries(SUPER)) SCALED[c] = [g, 0.66, -0.38]
for (const [c, g] of Object.entries(SUB)) SCALED[c] = [g, 0.66, 0.14]

// Characters drawn as shapes. (ctx, x, y, f) with (x, y) the cell's top-left.
const SHAPES = {
  '⁻'(ctx, x, y, f) { ctx.fillRect(x + f.adv * 0.25, y + f.base - f.size * 0.6, f.adv * 0.5, Math.max(1.4, f.size * 0.09)) },
  '►'(ctx, x, y, f) { tri(ctx, x + f.adv * 0.2, x + f.adv * 0.85, y + f.base - f.size * 0.33, f.size * 0.26) },
  '◄'(ctx, x, y, f) { tri(ctx, x + f.adv * 0.8, x + f.adv * 0.15, y + f.base - f.size * 0.33, f.size * 0.26) },
  '∟'(ctx, x, y, f) {
    const t = Math.max(1.3, f.size * 0.08), s = f.size * 0.36
    ctx.fillRect(x + f.adv * 0.25, y + f.base - s, t, s)
    ctx.fillRect(x + f.adv * 0.25, y + f.base - t, s, t)
  },
  '▪'(ctx, x, y, f) { ctx.fillRect(x + f.adv * 0.25, y + f.base - f.size * 0.5, f.adv * 0.5, f.adv * 0.5) },
  '\u0304'(ctx, x, y, f) { ctx.fillRect(x + f.adv * 0.15, y + f.base - f.size * 0.66, f.adv * 0.7, Math.max(1.2, f.size * 0.07)) }
}

function tri(ctx, xBase, xTip, yMid, half) {
  ctx.beginPath()
  ctx.moveTo(xBase, yMid - half)
  ctx.lineTo(xTip, yMid)
  ctx.lineTo(xBase, yMid + half)
  ctx.closePath()
  ctx.fill()
}

/** A font by name ('large' | 'medium' | 'small') or a custom { adv, h, size, base, weight }. */
export const fontOf = font => (typeof font === 'object' && font ? font : FONTS[font ?? 'large'])

const fontString = (f, scale = 1, italic = false, weight = f.weight) =>
  `${italic ? 'italic ' : ''}${weight} ${f.size * scale}px ${FONT_FAMILY}`

/** Split a string into cells: one per character, combining marks stay with their base. */
export function cells(str) {
  const out = []
  for (const ch of String(str)) {
    if (/[\u0300-\u036f]/.test(ch) && out.length) out[out.length - 1] += ch
    else out.push(ch)
  }
  return out
}

/** Draw one cell's character with its top-left at (x, y). ctx.fillStyle is the ink colour. */
export function drawCell(ctx, cell, x, y, f, bold = false) {
  const weight = bold ? 700 : f.weight
  for (const ch of cell) {
    if (ch === ' ') continue
    if (SHAPES[ch]) { SHAPES[ch](ctx, x, y, f); continue }
    const s = SCALED[ch]
    ctx.font = s ? fontString(f, s[1], s[3], weight) : fontString(f, 1, false, weight)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(s ? s[0] : ch, x + f.adv / 2, y + f.base + (s ? s[2] * f.size : 0))
  }
}
