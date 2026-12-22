// mountCalculator: builds the face, keypad and screen in the page and wires them to the core.
// Everything that needs the DOM lives here; the logic is in core.js.

import { Calculator } from './core.js'
import { LAYOUT, ARROWS, KEYS } from './keys.js'
import { createKeyboard, takesFromPage } from './keyboard.js'
import { loadFont } from './font.js'

export { Calculator, createCalculator } from './core.js'
export { registerApp, registerMenu } from './apps/index.js'

const REPEAT = new Set(['up', 'down', 'left', 'right', 'del'])

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

function keyButton(key) {
  const b = el('button', `gdc-key gdc-key--${key.cls}`, key.label)
  b.type = 'button'
  b.tabIndex = -1
  b.dataset.key = key.id
  b.setAttribute('aria-label', key.id)
  return b
}

function buildFace(root) {
  root.classList.add('gdc')
  root.tabIndex = 0
  root.setAttribute('role', 'application')
  root.setAttribute('aria-label', 'GDC Lab calculator')
  const body = el('div', 'gdc-body')
  // the black glass at the top holds the name line and the screen
  const head = el('div', 'gdc-head')
  head.append(el('span', 'gdc-brand', 'GDC Lab'), el('span', 'gdc-sub', 'practice calculator'))
  const bezel = el('div', 'gdc-bezel')
  const canvas = el('canvas', 'gdc-screen')
  canvas.width = 640
  canvas.height = 480
  bezel.append(head, canvas)
  const keys = el('div', 'gdc-keys')
  LAYOUT.forEach((row, r) => row.forEach((key, c) => {
    if (!key) return
    const cell = el('div', 'gdc-cell')
    cell.style.gridRow = String(r + 1)
    cell.style.gridColumn = String(c + 1)
    if (key === 'arrows') {
      cell.className = 'gdc-arrows'
      cell.style.gridRow = `${r + 1} / span 2`
      cell.style.gridColumn = `${c + 1} / span 2`
      const pad = el('div', 'gdc-pad')
      for (const a of ARROWS) pad.append(keyButton(a))
      cell.append(pad)
    } else {
      const labels = el('div', 'gdc-labels')
      labels.append(el('span', 'gdc-l2', key.second?.label ?? ''), el('span', 'gdc-la', key.alpha?.label ?? ''))
      cell.append(labels, keyButton(key))
    }
    keys.append(cell)
  }))
  body.append(bezel, keys)
  root.replaceChildren(body)
  return canvas
}

/**
 * Build a calculator inside `root`.
 * opts: storageKey (localStorage key, omit for no persistence), keyboard 'focus' (default: keys
 * work while the calculator has focus) | 'page' (keys work whenever no text field has focus) | false,
 * hot (default true: register the state with window.claude.hot so a republish keeps it).
 */
export function mountCalculator(root, opts = {}) {
  const canvas = buildFace(root)
  const calc = new Calculator({ canvas, storageKey: opts.storageKey, storage: opts.storage, engine: opts.engine })
  calc.el = root
  const buttons = Object.fromEntries([...root.querySelectorAll('[data-key]')].map(b => [b.dataset.key, b]))
  const cleanup = []
  const listen = (target, type, fn, o) => { target.addEventListener(type, fn, o); cleanup.push(() => target.removeEventListener(type, fn, o)) }

  // pointer: press on pointerdown, repeat arrows and DEL while held
  let repeat = null
  const stopRepeat = () => { clearTimeout(repeat); repeat = null }
  listen(root, 'pointerdown', e => {
    const b = e.target.closest?.('[data-key]')
    root.focus({ preventScroll: true })
    if (!b) return
    e.preventDefault()
    calc.stop()
    const id = b.dataset.key
    calc.press(id)
    stopRepeat()
    if (REPEAT.has(id)) {
      const again = () => { calc.press(id); repeat = setTimeout(again, 90) }
      repeat = setTimeout(again, 450)
    }
  })
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) listen(root, type, stopRepeat)

  // physical keyboard
  const mode = opts.keyboard ?? 'focus'
  const keyboard = createKeyboard(calc)
  cleanup.push(keyboard.destroy)
  let tabbed = false       // focus last moved with Tab, not with a click
  const onKey = e => {
    if (e.defaultPrevented) return
    const outside = !root.contains(e.target)
    if (outside) {
      if (!root.offsetParent || root.inert) return
      if (!takesFromPage(e, { tabbed: tabbed && e.target !== document.body, text: !!calc.app?.keyboard })) return
    }
    // apps that take text (the Python editor) see Alt/AltGr combos too: [ ] { } | \ @ on many layouts
    if (!calc.app?.keyboard?.(calc, e) && !keyboard.handle(e)) return
    e.preventDefault()
    if (outside) root.focus({ preventScroll: true })
  }
  if (mode === 'focus') listen(root, 'keydown', onKey)
  else if (mode) {
    listen(document, 'keydown', e => { if (e.key === 'Tab') tabbed = true }, true)
    listen(document, 'pointerdown', () => { tabbed = false }, true)
    listen(document, 'keydown', onKey)
  }

  // a key pressed from the keyboard goes down on the face too
  cleanup.push(calc.on('typed', id => {
    const b = buttons[id]
    if (!b) return
    b.classList.add('is-down')
    clearTimeout(b.downTimer)
    b.downTimer = setTimeout(() => b.classList.remove('is-down'), 120)
  }))

  // highlight for play(), and the lit 2nd / alpha keys
  cleanup.push(calc.on('flash', (id, ms) => {
    const b = buttons[id]
    if (!b) return
    b.classList.add('is-flash')
    setTimeout(() => b.classList.remove('is-flash'), ms)
  }))
  cleanup.push(calc.on('screen', () => {
    root.dataset.shift = calc.shift ?? ''
    root.dataset.alock = calc.alock ? '1' : ''
  }))

  // cursor blink, resize, font
  let blink
  function syncBlink() {
    clearInterval(blink)
    if (document.hidden) { stopRepeat(); return }
    blink = setInterval(() => {
      if (!root.isConnected || calc.off || calc.app?.static) return
      calc.blinkOn = !calc.blinkOn
      calc.render()
    }, 500)
  }
  listen(document, 'visibilitychange', syncBlink)
  syncBlink()
  cleanup.push(stopRepeat, () => clearInterval(blink))
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => { if (calc.screen.resize()) calc.render() })
    ro.observe(canvas)
    cleanup.push(() => ro.disconnect())
  }
  loadFont().then(() => calc.render())

  // keep the state across a republish of the page
  const hot = opts.hot === false ? null : globalThis.claude?.hot
  try {
    hot?.snapshot?.(() => calc.state)
    hot?.ready?.(data => { if (data?.mode && data?.vars) calc.restore(data) })
  } catch {}

  // core destroy() first (apps stop their workers), then the DOM and its listeners
  const destroyCore = calc.destroy.bind(calc)
  calc.destroy = () => { destroyCore(); cleanup.forEach(fn => fn()); cleanup.length = 0; root.replaceChildren() }
  calc.screen.resize()
  calc.render()
  return calc
}

export { KEYS }
