// Calculator core: state, modifier keys, the app stack, key dispatch, rendering, persistence.
// A canvas is optional. Only mounted calculators attach display and page lifecycle listeners.

import * as defaultEngine from '../engine/index.js'
import { Screen, COLORS, W, STATUS_H } from './screen.js'
import { KEYS, resolveKey, nextMods, modsAfterKey } from './keys.js'
import { tokenize } from './editline.js'
import { Menu } from './menu.js'
import { MENUS } from './apps/menus.js'
import { getApp, loadApp, lazyTitle, preloadApps, warmApps } from './apps/index.js'

// Keys that open something from anywhere. Value: [appId, params] or a menu id (string).
const GLOBAL = {
  '2nd+mode': ['home'], mode: ['mode'], apps: ['apps'], '2nd+0': ['catalog'],
  math: 'math', '2nd+math': 'test', '2nd+apps': 'angle', vars: 'vars', '2nd+vars': 'distr',
  stat: 'stat', '2nd+stat': 'list', '2nd+add': 'mem',
  'alpha+y=': ['shortcut', { tab: 0 }], 'alpha+window': ['shortcut', { tab: 1 }],
  'alpha+zoom': ['shortcut', { tab: 2 }], 'alpha+trace': ['shortcut', { tab: 3 }],
  'y=': ['yeditor'], window: ['window'], zoom: ['zoom'], trace: ['graph', { trace: true }], graph: ['graph'],
  '2nd+y=': ['statplot'], '2nd+window': ['tblset'], '2nd+zoom': ['format'], '2nd+trace': ['calc'],
  '2nd+graph': ['table'],
  '2nd+prgm': 'draw',
  prgm: ['notice', { title: 'PRGM', lines: ['TI-Basic programs are not', 'part of GDC Lab.', '', 'Use apps ► Python App.'] }],
  '2nd+inv': ['notice', { title: 'MATRIX', lines: ['Matrices are not part of', 'GDC Lab (not in AA SL).'] }]
}

export function errorName(e) {
  return typeof e === 'string' ? e : e?.error ?? e?.code ?? 'INVALID'
}

export class Calculator {
  constructor({ canvas = null, storageKey = null, storage, engine = defaultEngine } = {}) {
    this.engine = engine
    this.screen = new Screen(canvas)
    this.storageKey = storageKey
    this.storage = storage === undefined ? safeStorage() : storage
    this.listeners = {}
    this.instances = {}            // app id → instance (one per calculator)
    this.stack = []
    this.shift = null              // null | '2nd' | 'alpha'
    this.alock = false
    this.off = false               // 2nd OFF: blank screen until ON is pressed
    this.blinkOn = true
    this.playId = 0
    this.state = this.load()
    this.open('home')
    if (canvas) {
      this.detachDisplay = attachDisplay(this, canvas)
      this.warming = warmApps()
    }
  }

  // First-visit demos wait for idle. A real key still loads its own app immediately via open().
  get ready() { return this.warming ?? preloadApps() }

  // ---- events ----
  /** Subscribe to 'change' | 'key' | 'screen' | 'flash' | 'open' | 'power'. Returns an unsubscribe function. */
  on(type, fn) {
    (this.listeners[type] ??= new Set()).add(fn)
    return () => this.listeners[type]?.delete(fn)
  }

  emit(type, ...args) {
    for (const fn of this.listeners[type] ?? []) {
      try { fn(...args) } catch (e) { console.error(e) }
    }
  }

  // ---- persistence ----
  load() {
    let saved = null
    try { saved = this.storageKey && this.storage?.getItem(this.storageKey) } catch {}
    return saved ? this.engine.loadState(saved) : this.engine.createState()
  }

  scheduleSave() {
    if (!this.storageKey || !this.storage) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), 600)
  }

  flush() {
    if (this.saveTimer != null) this.save()
  }

  save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (!this.storageKey || !this.storage) return
    try {
      const json = JSON.stringify(this.state)
      if (json !== this.saved) this.storage.setItem(this.storageKey, json)
      this.saved = json
    } catch { /* sandbox or quota: keep the live state in memory */ }
  }

  /** Call after changing calc.state outside a key press: saves, redraws and emits 'change'. */
  changed() {
    this.app?.invalidate?.()
    this.scheduleSave()
    this.render()
    this.emit('change', this.state)
  }

  /** Replace the state (e.g. from a snapshot) and go to the home screen. */
  restore(json) {
    this.state = this.engine.loadState(json)
    while (this.stack.length) this.pop()
    this.dropInstances()
    this.open('home')
    this.changed()
  }

  /** Reset to factory defaults (All RAM). */
  reset() { this.restore(this.engine.createState()) }

  /** Forget every app instance; each one's destroy(calc) runs first (stop workers, timers…). */
  dropInstances() {
    for (const app of Object.values(this.instances)) {
      try { app.destroy?.(this) } catch (e) { console.error(e) }
    }
    this.instances = {}
  }

  /**
   * Shut the calculator down: stops play(), leaves the open apps and calls destroy(calc) on
   * every app instance. mountCalculator() extends this to remove the DOM and its listeners.
   */
  destroy() {
    this.stop()
    while (this.stack.length) this.pop()
    this.dropInstances()
    this.flush()
    this.detachDisplay?.()
    this.listeners = {}
  }

  // ---- apps ----
  get app() { return this.stack[this.stack.length - 1] }

  instance(id) {
    if (this.instances[id]) return this.instances[id]
    const def = getApp(id)
    if (!def) return null
    const app = typeof def === 'function' ? def(this) : def
    app.id ??= id
    return (this.instances[id] = app)
  }

  /**
   * Open an app by id. Overlay apps (menus, wizards, prompts) go on top of the current app;
   * any other app replaces the whole stack. Unknown ids that have a lazy module show a
   * placeholder while the module loads.
   */
  open(id, params = {}) {
    if (MENUS[id]) return this.openMenu(id, params)
    const app = this.instance(id) ?? this.placeholder(id, params)
    while (this.app?.isMenu) this.pop()
    if (!app.overlay) while (this.stack.length) this.pop()
    else if (this.stack.includes(app)) this.stack.splice(this.stack.indexOf(app), 1)
    this.stack.push(app)
    app.enter?.(this, params)
    this.emit('open', app.id, params)
    this.render()
    return app
  }

  pop() {
    const app = this.stack.pop()
    app?.leave?.(this)
    return app
  }

  /** Close the top app and return to the one below it (home if there is none). */
  close(result) {
    this.pop()
    if (!this.stack.length) return this.open('home')
    this.app.resume?.(this, result)
    this.render()
    return this.app
  }

  home(params) { return this.open('home', params) }

  /** Open a menu: an id from apps/menus.js or a menu definition object. */
  openMenu(def, params = {}) {
    if (typeof def === 'string') def = MENUS[def]
    if (!params.keep) while (this.app?.isMenu) this.pop()
    const menu = new Menu(def, params)
    this.stack.push(menu)
    this.emit('open', menu.id, params)
    this.render()
    return menu
  }

  closeMenus() { while (this.app?.isMenu) this.pop() }

  /** Shown over the current app while a lazy module loads (or when it is not there yet). */
  placeholder(id, params) {
    const app = {
      id, placeholder: true, overlay: true, failed: false, static: true,
      key: (calc, ev) => (ev.cmd === 'clear' || ev.cmd === 'enter' ? (calc.close(), true) : false),
      render(calc, s) {
        s.clear()
        s.text(0, 0, lazyTitle(id))
        s.text(0, 2, this.failed ? 'Not available yet.' : 'loading…')
        s.text(0, 9, 'Press clear to go back', { color: COLORS.GRAY })
      }
    }
    loadApp(id).then(ok => {
      if (!ok) app.failed = true
      if (this.app !== app) return
      if (!ok) return this.render()
      this.pop()
      if (!this.stack.length) this.open('home')
      this.open(id, params)
    })
    return app
  }

  /** Show ERROR: <name>. opts.goto() runs for 2:Goto (omit it and only 1:Quit is offered). */
  error(e, opts = {}) { return this.open('error', { error: errorName(e), ...opts }) }

  // ---- typing ----
  /** Type one token into the focused field of the top app (the app's own type() wins). */
  type(token) {
    const app = this.app
    if (app.type) return app.type(this, token)
    app.editor?.type(token)
    app.edited?.(this)
  }

  /**
   * Paste tokens (a token, a token array, or text) into the focused field. With no field on
   * screen the calculator goes to the home screen first, as the real one does.
   */
  paste(value, { home = false } = {}) {
    this.closeMenus()
    if (home || !(this.app.editor || this.app.type)) this.home()
    for (const tok of Array.isArray(value) ? value : tokenize(String(value))) this.type(tok)
    this.render()
  }

  // ---- keys ----
  /** Press one key by id, exactly as a person would (2nd and alpha are keys too). */
  press(id) {
    if (!KEYS[id]) return false
    this.blinkOn = true
    if (this.off) {                                   // only ON works while the calculator is off
      if (id === 'on') this.power(true)
      return true
    }
    let mods = nextMods(id, this)
    if (mods) {
      // an app may own the 2nd / alpha cycle (the Python editor's lowercase → uppercase → off)
      mods = this.app.modifier?.(this, id, mods) ?? mods
      Object.assign(this, { shift: mods.shift ?? null, alock: !!mods.alock })
      this.emit('key', { id, shift: null, cmd: id, token: null, modifier: true })
      this.render()
      return true
    }
    const ev = resolveKey(id, this.shift, this.state.mode)
    Object.assign(this, modsAfterKey(this))
    this.emit('key', ev)
    if (ev.cmd === '2nd+on') {                        // OFF works from every screen
      this.power(false)
      this.save()
      return true
    }
    try {
      this.dispatching = true
      this.dispatch(ev)
    } catch (e) {
      if (!e?.code && !e?.error) console.error(e)
      this.error(e)
    } finally {
      this.dispatching = false
    }
    if (ev.cmd === '2nd+mode') this.save()
    else this.scheduleSave()
    this.render()
    this.emit('change', this.state)
    return true
  }

  dispatch(ev) {
    const app = this.app
    if (app.key?.(this, ev)) return true
    if (this.global(ev)) return true
    if (app.isMenu) return false
    if (ev.token != null && (app.type || app.editor)) { this.type(ev.token); return true }
    if (app.editor?.key?.(ev)) { app.edited?.(this); return true }
    return false
  }

  global(ev) {
    const target = GLOBAL[ev.cmd]
    if (!target) return false
    if (typeof target === 'string') this.openMenu(target)
    else this.open(target[0], target[1])
    return true
  }

  /**
   * 2nd OFF / ON. Off blanks the screen and ignores every key but ON; memory and settings stay
   * (Constant Memory). Turning on again shows the home screen and clears any error condition.
   */
  power(on) {
    this.off = !on
    this.shift = null
    this.alock = false
    if (!on && this.app?.id === 'error') this.app.choose(this, 0)      // as 1:Quit
    if (on) this.open('home')
    else this.render()
    this.emit('power', on)
  }

  /**
   * Press a sequence of key ids with a pause between them, highlighting each key.
   * Resolves true when finished, false if another play() or stop() interrupted it.
   */
  async play(ids, { delay = 450, onStep } = {}) {
    this.stop()
    const run = this.playId
    for (let i = 0; i < ids.length; i++) {
      if (run !== this.playId) return false
      this.emit('flash', ids[i], Math.max(120, delay * 0.6))
      this.press(ids[i])
      onStep?.(i, ids[i])
      if (delay > 0 && run === this.playId) await new Promise(resolve => {
        const wake = () => { this.wake = null; resolve() }
        const timer = setTimeout(wake, delay)
        this.wake = () => { clearTimeout(timer); wake() }
      })
    }
    if (run === this.playId) this.flush()
    return run === this.playId
  }

  stop() {
    this.playId++
    this.wake?.()
  }

  // ---- drawing ----
  render() {
    if (this.dispatching) return    // open, paste and close can all happen during one key
    const s = this.screen
    const top = this.app
    s.cursorState = { on: this.blinkOn, shift: this.shift, insert: !!top?.editor?.insert }
    s.begin()
    if (this.off) {
      s.fillRect(0, 0, W, s.H, '#0d0f0e')
      this.emit('screen')
      return
    }
    let i = this.stack.length - 1
    while (i > 0 && this.stack[i].transparent) i--
    if (top?.statusBar !== false) this.drawStatus(s)
    for (; i < this.stack.length; i++) {
      s.setClip()
      this.stack[i].render(this, s)
    }
    s.setClip()
    this.emit('screen')
  }

  statusWords() {
    const m = this.state.mode
    return [m.notation, m.float === 'FLOAT' ? 'FLOAT' : 'FIX' + m.float,
      m.answers === 'FRAC-APPROX' ? 'FRAC' : m.answers, m.complex === 're^θi' ? 're^(θi)' : m.complex,
      m.angle, m.print === 'MATHPRINT' ? 'MP' : 'CL'].join(' ')
  }

  drawStatus(s) {
    s.fillRect(0, 0, W, STATUS_H, COLORS.STATUS)
    const white = { font: 'small', color: COLORS.WHITE, status: true }
    s.textPx(4, 1, this.statusWords(), white)
    const hint = typeof this.app?.status === 'function' ? this.app.status(this) : this.app?.status
    if (hint) s.textPx(4, 15, String(hint).slice(0, 30), white)
    // battery
    s.strokeRect(294, 4, 20, 9, COLORS.WHITE)
    s.fillRect(314, 6, 2, 5, COLORS.WHITE)
    s.fillRect(296, 6, 13, 5, '#7ddc6f')
    // modifier indicator
    const mark = this.shift === '2nd' ? ['2nd', '#4ba3e3'] : this.alock ? ['A-LOCK', '#5cb85c']
      : this.shift === 'alpha' ? ['alpha', '#5cb85c'] : null
    if (mark) {
      s.textPx(316, 15, mark[0], { font: 'small', align: 'right', color: mark[1], inverse: true, bg: '#101010', status: true })
    }
  }

  /** The text on screen as lines. { status: true } includes the status bar. */
  screenText(opts) { return this.screen.toText(opts) }
}

// Only for mounted calculators. Keep the text accessible without announcing each cursor blink.
function attachDisplay(calc, canvas) {
  const doc = canvas.ownerDocument
  if (!doc) return
  const live = doc.createElement('span')
  live.setAttribute('role', 'status')
  live.setAttribute('aria-live', 'polite')
  live.setAttribute('aria-atomic', 'true')
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:pre'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Calculator display')
  canvas.after(live)
  let timer
  function update() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const text = calc.off ? 'Calculator off' : [calc.screenText({ status: true }), calc.app?.description]
        .filter(Boolean).join('\n')
      if (live.textContent !== text) live.textContent = text
    }, 140)
  }
  const flush = () => calc.flush()
  const visibility = () => { if (doc.hidden) flush() }
  doc.addEventListener('visibilitychange', visibility)
  doc.defaultView?.addEventListener('pagehide', flush)
  const unsubscribe = calc.on('screen', update)
  update()
  return () => {
    unsubscribe()
    clearTimeout(timer)
    doc.removeEventListener('visibilitychange', visibility)
    doc.defaultView?.removeEventListener('pagehide', flush)
    live.remove()
  }
}

function safeStorage() {
  try { return globalThis.localStorage ?? null } catch { return null }
}

export function createCalculator(opts) { return new Calculator(opts) }
