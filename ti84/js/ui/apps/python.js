// Python App: File Manager, Editor and Shell, in the layout of the TI-84 Plus CE Python app.
// The app is one screen object with three views plus modal menus/prompts (js/python/widgets.js);
// Python itself runs in a worker behind PySession (js/python/session.js).
//
//   calc.open('python')                    File Manager
//   calc.open('python', { file: 'DICE' })  Editor on a script      { run: 'DICE' } runs it
//   calc.open('python', { shell: true })   Shell
//   calc.instance('python').settled()      promise: loaded and not running (tests, "Show me")

import { registerApp } from './index.js'
import { COLORS } from '../screen.js'
import { KEYS } from '../keys.js'
import { PySession } from '../../python/session.js'
import { TextBuf, isComplete, opensBlock } from '../../python/textbuf.js'
import { Picture } from '../../python/gfx.js'
import { EXAMPLES } from '../../python/examples.js'
import {
  KEY_TEXT, FNS, tabOf, MATH_MENU, TI_SYSTEM_MENU, TRIG_TAB, TRIG_KEYS, CATALOG, CHARS, keyCode, splitCaret, validName,
  regEqToPython
} from '../../python/menus.js'
import { COLS, ROWS, put, caret, softKey, alphaLetter, statusBar, PyMenu, Prompt, Palette } from '../../python/widgets.js'

const MAX_OUT = 400          // shell lines kept
const MAX_QUEUE = 64         // keys remembered while Python is loading or running

// With A-LOCK on, these keys arrive with alpha; they mean the same.
const PLAIN = { 'alpha+enter': 'enter', 'alpha+left': 'left', 'alpha+right': 'right' }

const chunks = text => {
  const rows = []
  for (let i = 0; i < text.length || !rows.length; i += COLS) rows.push(text.slice(i, i + COLS))
  return rows
}

/** Word-wrap a message to the screen width. */
const wrapWords = text => {
  const rows = ['']
  for (const word of String(text).split(/\s+/)) {
    const row = rows.at(-1)
    if (!row) rows[rows.length - 1] = word
    else if (row.length + 1 + word.length <= COLS) rows[rows.length - 1] = row + ' ' + word
    else rows.push(word)
  }
  return rows.flatMap(chunks)
}

const EDITOR_TOOLS = { id: 'tools', tabs: [{ name: 'Tools', items: [
  { label: 'Indent ►', run: app => app.edit(b => b.indent()) },
  { label: 'Indent ◄', run: app => app.edit(b => b.dedent()) },
  { label: 'Undo Clear', run: app => app.edit(b => b.undoClear()) },
  { label: 'Insert Line Above', run: app => app.edit(b => b.insertLineAbove()) },
  { label: 'Cut Line', run: app => app.edit(b => b.cutLine()) },
  { label: 'Copy Line', run: app => app.edit(b => b.copyLine()) },
  { label: 'Paste Line Below', run: app => app.edit(b => b.pasteLineBelow()) },
  { label: 'Go to Program Line…', run: app => app.askLine() },
  { label: 'Go to New Shell', run: app => app.newShell() },
  { label: 'Return to Shell', run: app => app.show('shell') },
  { label: 'Page Up', run: app => app.edit(b => b.up(ROWS - 1)) },
  { label: 'Page Down', run: app => app.edit(b => b.down(ROWS - 1)) },
  { label: 'Insert #comment Line Below', run: app => app.edit(b => b.insertLineBelow('# ')) }
] }] }

const listOr = (items, empty) => (items.length ? items : [{ label: empty, na: true }])

const VARS = { id: 'vars', tabs: [{ name: 'Vars', items: app =>
  listOr(app.defined.map(n => ({ label: n, text: n })), '(nothing defined yet)') }] }

const SHELL_TOOLS = { id: 'tools', tabs: [{ name: 'Tools', items: [
  { label: 'Rerun Last Program', run: app => app.lastRun && app.runScript(app.lastRun) },
  { label: 'Run…', run: app => app.show('files') },
  { label: 'Paste from Editor', run: app => app.buf.clip != null && app.paste(app.buf.clip.trim()) },
  { label: 'Vars…', menu: VARS },
  { label: 'Clear Screen', run: app => { app.out = []; app.partial = '' } },
  { label: 'New Shell', run: app => app.newShell() },
  { label: 'Go to Program Line…', run: app => app.gotoError() },
  { label: 'Last Entry >>>', run: app => app.recall(-1) },
  { label: 'View History…', menu: { id: 'history', tabs: [{ name: 'History', items: app =>
    listOr(app.history.slice(-60).reverse().map(h => ({ label: h, text: h })), '(no entries yet)') }] } },
  { label: 'Tab Complete', na: true },
  { label: 'from PROGRAM import *…', menu: { id: 'import', tabs: [{ name: 'Import', items: app =>
    app.names.map(n => ({ label: n, text: `from ${n} import *` })) }] } }
] }] }

const MANAGE = { id: 'manage', tabs: [{ name: 'Manage', items: [
  { label: 'Replicate Program…', run: app => app.askName('REPLICATE ' + app.selected, name => app.copyFile(name)) },
  { label: 'Delete Program…', run: app => app.askDelete() },
  { label: 'Rename Program…', run: app => app.askName('RENAME ' + app.selected, name => app.renameFile(name)) },
  { label: 'About…', run: app => { app.modal = new Prompt(app, { title: 'ABOUT', lines: ['GDC Lab Python App',
    'MicroPython 1.29 (WebAssembly)', 'Modules: math random time', 'ti_system ti_plotlib ti_draw', '',
    'Not a Texas Instruments product.'], onOk: () => '' }) } },
  { label: 'Quit Python', run: app => app.calc.home() }
] }] }

class PythonApp {
  constructor(calc) {
    this.calc = calc
    this.id = 'python'
    this.statusBar = false
    this.view = 'idle'          // idle | loading | failed | files | editor | shell
    this.modal = null
    this.lower = true           // alpha letters type lowercase; [alpha] twice makes them uppercase
    this.queue = []
    this.waiters = []
    // file manager
    this.sel = 0
    // editor
    this.name = null
    this.buf = new TextBuf()
    this.topRow = 0
    // shell
    this.out = []
    this.partial = ''
    this.input = new TextBuf()
    this.block = []             // lines of an unfinished compound statement
    this.history = []
    this.hist = null
    this.scroll = 0
    this.running = false
    this.ask = null             // { kind, prompt } while Python waits for the person
    this.pic = new Picture()
    this.showPic = false        // the picture covers the shell text
    this.hold = false           // run finished with the picture up: [clear] returns to the shell
    this.defined = []
    this.lastRun = null
    this.dirty = false
    this.py = new PySession({ transports: calc.pythonTransports, onEvent: e => this.event(e) })
  }

  // ---- lifecycle ----
  get files() { return (this.calc.state.python ??= { files: {} }).files ??= {} }
  get names() { return Object.keys(this.files).sort() }
  get selected() { return this.names[this.sel] ?? null }
  get busy() { return this.view === 'loading' || (this.running && !this.ask) }
  get static() { return this.busy || this.view === 'failed' || this.showPic }

  enter(calc, params = {}) {
    if (!this.names.length) Object.assign(this.files, EXAMPLES)
    this.listenForPaste()
    this.modal = null
    this.queue = []
    this.after = () => {
      if (params.run && this.files[params.run] != null) this.runScript(params.run)
      else if (params.file && this.files[params.file] != null) this.openEditor(params.file, params.line)
      else this.view = params.shell ? 'shell' : 'files'
    }
    if (this.py.ready) return this.after()
    this.view = 'loading'
    this.load()
  }

  leave() {
    this.queue = []
    if (this.running) this.py.interrupt(false)
    if (this.view === 'loading') {
      this.view = 'idle'
      this.loading = null
      this.py.close()
      this.settle()
    }
    if (this.modal instanceof Prompt) this.modal.close()     // gives A-LOCK back
    this.modal = null
  }

  /** Ctrl/Cmd+V on the page: clipboard text goes into the editor or the shell line. */
  listenForPaste() {
    const el = this.calc.el
    if (this.pasting || !el?.addEventListener) return
    this.pasting = e => {
      const text = e.clipboardData?.getData('text/plain')
      const t = this.calc.app === this && !this.busy && !this.modal ? this.target() : null
      if (!text || !t) return
      e.preventDefault()
      const clean = text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
      t.buf.insert(t.multiline ? clean : clean.split('\n')[0])
      this.store()
      this.calc.changed()
    }
    el.addEventListener('paste', this.pasting)
  }

  load() {
    this.error = ''
    const loading = this.loading = this.py.start()
    loading.then(() => {
      if (this.loading !== loading) return
      if (this.view === 'loading') this.after()
      this.settle()
    }, e => {
      if (this.loading !== loading) return
      this.error = String(e?.message ?? e)
      if (this.view === 'loading') this.view = 'failed'
      this.queue = []
      this.settle()
    })
  }

  /** Resolves once Python is loaded and no run is in progress (a pending question counts as settled). */
  settled() {
    return this.busy || this.queue.length ? new Promise(resolve => this.waiters.push(resolve)) : Promise.resolve()
  }

  /** After async work: run the keys that waited, wake settled() callers, save if needed, redraw. */
  settle() {
    while (this.queue.length && !this.busy) {
      this.handle(this.queue.shift())
      this.dirty = true
    }
    if (this.dirty && !this.busy) {
      this.dirty = false
      this.calc.changed()
    } else if (this.calc.app === this) this.calc.render()
    if (!this.busy && !this.queue.length) for (const resolve of this.waiters.splice(0)) resolve()
  }

  /** Redraw for output that arrives while Python runs: at most once per frame. */
  refresh() {
    if (this.pending) return
    this.pending = setTimeout(() => {
      this.pending = null
      if (this.calc.app === this) this.calc.render()
    }, 16)
  }

  show(view) {
    this.view = view
    this.modal = null
    this.scroll = 0
  }

  // ---- keys ----
  key(calc, ev) {
    if (ev.cmd === '2nd+mode') return false                 // QUIT
    if (PLAIN[ev.cmd]) ev = { ...ev, cmd: PLAIN[ev.cmd], shift: null }
    if (!this.busy) this.handle(ev)
    else if (this.running && ev.cmd === 'on') this.py.interrupt()
    else if (this.running && ev.cmd === 'clear') this.py.escape()
    else if (this.queue.length < MAX_QUEUE) this.queue.push(ev)
    return true
  }

  handle(ev) {
    if (this.modal) return this.modal.key(ev)
    if (this.view === 'files') return this.filesKey(ev)
    if (this.view === 'editor') return this.editorKey(ev)
    if (this.view === 'shell') return this.shellKey(ev)
    if (this.view === 'failed') {
      if (ev.cmd === 'enter') { this.view = 'loading'; this.load() } else this.after()
    }
  }

  /**
   * The CE's alpha cycle: [alpha] gives lowercase `a`, [alpha] again uppercase `A`, once more turns
   * alpha off; after [2nd][alpha] the same steps are locked, and [2nd][alpha] again unlocks. The
   * calculator only knows alpha on/off, so this is the app's modifier hook (see docs/ui-contract.md):
   * it gets the default next state and returns the one to use.
   */
  modifier(calc, id, next) {
    if (this.modal || id !== 'alpha') return next
    if (calc.shift === '2nd' && calc.alock) {                // [2nd][alpha] with the lock on: unlock
      this.lower = true
      return { shift: null, alock: false }
    }
    if (next.shift === 'alpha') this.lower = true
    else if (calc.shift === 'alpha' && this.lower) {         // second [alpha]: stay on, as uppercase
      this.lower = false
      return { shift: 'alpha', alock: calc.alock }
    } else this.lower = true
    return next
  }

  /** calc.destroy() / calc.restore(): stop the worker for good. */
  destroy() {
    this.leave()
    this.py.close()
    clearTimeout(this.pending)
    if (this.pasting) this.calc.el?.removeEventListener('paste', this.pasting)
    for (const resolve of this.waiters.splice(0)) resolve()
  }

  /** Pastes from menus (the calculator's own or ours) arrive here as text. */
  type(calc, token) { this.paste(String(token)) }

  /** The text a key types: an alpha character, or the Python text of a calculator key. */
  charOf(ev) {
    if (ev.shift === 'alpha') {
      const t = KEYS[ev.id]?.alpha?.token
      if (!t || t === 'θ') return null
      return this.lower ? t.toLowerCase() : t
    }
    return KEY_TEXT[ev.cmd] ?? null
  }

  /** Where typing goes right now: { buf, multiline } or null. */
  target() {
    if (this.modal instanceof Prompt) return this.modal.buf ? { buf: this.modal.buf, prompt: this.modal } : null
    if (this.view === 'editor') return { buf: this.buf, multiline: true }
    if (this.view === 'shell' && !this.hold && (!this.running || this.ask?.kind === 'input')) return { buf: this.input }
    return null
  }

  targetLine() { return this.target()?.buf.line ?? null }

  /** Insert text at the cursor: '‸' marks where the cursor ends up, '\n' keeps the indent. */
  paste(text) {
    const t = this.target()
    if (!t) return
    if (t.prompt) return t.prompt.insert(text.replace('‸', ''))
    const indent = /^ */.exec(t.buf.line)[0]
    const fit = str => (t.multiline ? str.replace(/\n/g, '\n' + indent) : str.split('\n')[0])
    const [before, after] = splitCaret(text)
    t.buf.insert(fit(before))
    const { row, col } = t.buf
    if (after) t.buf.insert(fit(after)).moveTo(row, col)
    this.scroll = 0
    this.store()
  }

  /** Common keys of the editor and the shell input. Returns true when the key was used. */
  textKey(ev, buf) {
    switch (ev.cmd) {
      case 'left': buf.left(); return true
      case 'right': buf.right(); return true
      case '2nd+left': buf.home(); return true
      case '2nd+right': buf.end(); return true
      case 'del': buf.backspace(); return true
      case '2nd+del': buf.del(); return true
      case 'math': this.modal = new PyMenu(this, FNS, tabOf('Modul')); return true
      case '2nd+math': this.modal = new PyMenu(this, FNS, tabOf('Ops')); return true
      case '2nd+0': this.modal = new PyMenu(this, CATALOG); return true
      case '2nd+stat': this.modal = new PyMenu(this, FNS, tabOf('List')); return true
      case '2nd+sto': this.modal = new PyMenu(this, TI_SYSTEM_MENU); return true
      case 'prgm': this.modal = new PyMenu(this, FNS, tabOf('Ctl')); return true
      case 'vars': this.modal = new PyMenu(this, this.view === 'shell' ? VARS : FNS, tabOf('I/O')); return true
    }
    if (TRIG_KEYS[ev.cmd] != null) {
      this.modal = new PyMenu(this, MATH_MENU, TRIG_TAB, TRIG_KEYS[ev.cmd])
      return true
    }
    const soft = softKey(ev)
    if (soft === 1) this.modal = new PyMenu(this, FNS)
    else if (soft === 2) this.cycleCase()
    else if (!soft) {
      const text = this.charOf(ev)
      if (text == null) return false
      this.paste(text)
    } else return false
    return true
  }

  /** [a A #]: the character palette, for everything the keypad does not have. */
  cycleCase() { this.modal = new Palette(this, CHARS) }

  /** Physical keyboard: characters go straight into the text being edited. */
  keyboard(calc, e) {
    if (e.metaKey || (e.ctrlKey && !e.altKey)) return false   // browser shortcuts; AltGr (Ctrl+Alt) still types
    if (this.busy || (this.modal && !(this.modal instanceof Prompt))) return false
    const t = this.target()
    if (!t) return false
    if (e.key.length === 1) this.paste(e.key)
    else if (e.key === 'Backspace') t.buf.backspace()
    else if (e.key === 'Delete') t.buf.del()
    else if (e.key === 'Tab' && t.multiline) e.shiftKey ? t.buf.dedent() : t.buf.insert('  ')
    else if (e.key === 'PageUp' && t.multiline) t.buf.up(ROWS - 1)
    else if (e.key === 'PageDown' && t.multiline) t.buf.down(ROWS - 1)
    else if (e.key === 'ArrowUp' && t.multiline) t.buf.up()          // not alpha+up when A-LOCK is on
    else if (e.key === 'ArrowDown' && t.multiline) t.buf.down()
    else return false
    if (t.prompt) t.prompt.error = ''
    this.store()
    calc.changed()
    return true
  }

  // ---- file manager ----
  filesKey(ev) {
    const names = this.names
    const name = this.selected
    const soft = softKey(ev)
    if (soft === 1 && name) return this.runScript(name)
    if ((soft === 2 || ev.cmd === 'enter') && name) return this.openEditor(name)
    if (soft === 3) return this.askName('NEW PROGRAM', n => this.newFile(n))
    if (soft === 4) return this.show('shell')
    if (soft === 5) { if (name) this.modal = new PyMenu(this, MANAGE); return }
    if (ev.id === 'up') this.sel = (this.sel - 1 + names.length) % (names.length || 1)
    else if (ev.id === 'down') this.sel = (this.sel + 1) % (names.length || 1)
    else if (ev.cmd === 'del' && name) this.askDelete()
    else {
      const letter = alphaLetter(ev)
      const hit = letter ? names.findIndex(n => n.startsWith(letter)) : -1
      if (hit >= 0) this.sel = hit
    }
  }

  askName(title, done) {
    this.modal = new Prompt(this, { title, label: 'Name=', upper: true, max: 8, onOk: name => {
      if (!validName(name)) return 'A-Z 0-9, starts with a letter'
      if (this.files[name] != null) return name + ' already exists'
      done(name)
      this.sel = Math.max(0, this.names.indexOf(name))
    } })
  }

  askDelete() {
    const name = this.selected
    this.modal = new Prompt(this, { title: 'DELETE PROGRAM', lines: ['Delete ' + name + '?', 'This cannot be undone.'],
      onOk: () => {
        delete this.files[name]
        if (this.name === name) this.name = null
        this.sel = Math.max(0, Math.min(this.sel, this.names.length - 1))
      } })
  }

  newFile(name) {
    this.files[name] = ''
    this.openEditor(name)
  }

  copyFile(name) { this.files[name] = this.files[this.selected] }

  renameFile(name) {
    const old = this.selected
    this.files[name] = this.files[old]
    delete this.files[old]
    if (this.name === old) this.name = name
    if (this.lastRun === old) this.lastRun = name
  }

  // ---- editor ----
  openEditor(name, line = 1) {
    if (this.name !== name || this.buf.text() !== this.files[name]) {
      this.name = name
      this.buf.set(this.files[name])
      this.topRow = 0
    }
    if (line > 1) this.buf.moveTo(line - 1, 0)
    this.show('editor')
  }

  /** Write the editor's text back to the calculator state (persisted by the core). */
  store() {
    if (this.view === 'editor' && this.name != null && !(this.modal instanceof Prompt)) this.files[this.name] = this.buf.text()
  }

  edit(fn) {
    fn(this.buf)
    this.store()
  }

  askLine() {
    this.modal = new Prompt(this, { title: 'GO TO PROGRAM LINE', label: 'Line=', max: 4, onOk: text => {
      const n = Number(text)
      if (!Number.isInteger(n) || n < 1) return 'Type a line number'
      this.buf.moveTo(n - 1, 0)
    } })
  }

  editorKey(ev) {
    const b = this.buf
    const soft = softKey(ev)
    if (soft === 3) { this.modal = new PyMenu(this, EDITOR_TOOLS); return }
    if (soft === 4) return this.runScript(this.name)
    if (soft === 5) { this.sel = Math.max(0, this.names.indexOf(this.name)); return this.show('files') }
    switch (ev.cmd) {
      case 'up': b.up(); break
      case 'down': b.down(); break
      case 'alpha+up': b.up(ROWS - 1); break
      case 'alpha+down': b.down(ROWS - 1); break
      case '2nd+up': b.top(); break
      case '2nd+down': b.bottom(); break
      case 'enter': b.newline(); break
      case 'clear': b.clearLine(); break
      default: this.textKey(ev, b)
    }
    this.store()
  }

  // ---- shell ----
  get prompt() { return this.ask ? '' : this.block.length ? '... ' : '>>> ' }

  print(text) {
    const parts = (this.partial + text).split('\n')
    this.partial = parts.pop()
    this.out.push(...parts)
    if (this.out.length > MAX_OUT) this.out.splice(0, this.out.length - MAX_OUT)
  }

  unit(extra) {
    const st = this.calc.state
    const vars = Object.fromEntries(Object.entries(st.vars ?? {}).filter(([k]) => /^[A-Z]$/.test(k)))
    return { files: { ...this.files }, env: { list: st.lists, var: vars, regeq: regEqToPython(st.stat?.RegEQ) },
      seed: Math.floor(Math.random() * 2 ** 32), ...extra }
  }

  exec(unit) {
    this.running = true
    this.ask = null
    this.hold = this.waited = false
    this.scroll = 0
    this.py.run(this.unit(unit))
  }

  resetShell() {
    this.show('shell')
    this.out = []
    this.partial = ''
    this.block = []
    this.input.set('')
    this.pic.clear()
    this.showPic = this.hold = false
    this.print('>>> # Shell Reinitialized\n')
  }

  runScript(name) {
    this.store()
    this.resetShell()
    this.print(`>>> # Running ${name}\n>>> from ${name} import *\n`)
    this.lastRun = name
    this.exec({ kind: 'script', name, src: this.files[name] })
  }

  newShell() {
    this.resetShell()
    this.exec({ kind: 'script', name: 'shell', src: '' })
  }

  submit() {
    const text = this.input.text()
    this.print(this.prompt + text + '\n')
    if (text.trim() && this.history.at(-1) !== text) this.history.push(text)
    this.hist = null
    this.block.push(text)
    if (!isComplete(this.block)) {
      this.input.set(/^ */.exec(text)[0] + (opensBlock(text) ? '  ' : ''), { end: true })
      return
    }
    const src = this.block.join('\n')
    this.block = []
    this.input.set('')
    if (src.trim()) this.exec({ kind: 'line', src: src + '\n' })
  }

  /** ↑ ↓ through earlier entries; the line being typed comes back at the bottom. */
  recall(d) {
    if (!this.history.length) return
    if (this.hist == null) { this.draft = this.input.text(); this.hist = this.history.length }
    this.hist = Math.max(0, Math.min(this.history.length, this.hist + d))
    this.input.set(this.hist === this.history.length ? this.draft : this.history[this.hist], { end: true })
    if (this.hist === this.history.length) this.hist = null
  }

  /** Open the editor on the line the last traceback points at. */
  gotoError() {
    for (let i = this.out.length - 1; i >= 0; i--) {
      const m = /File "(\w+)\.py", line (\d+)/.exec(this.out[i])
      if (m && this.files[m[1]] != null) return this.openEditor(m[1], Number(m[2]))
    }
  }

  answer(value) {
    this.ask = null
    this.py.answer(value)
  }

  shellKey(ev) {
    const enterOrClear = ev.cmd === 'enter' || ev.cmd === 'clear'
    if (this.hold) {
      if (enterOrClear) this.hold = this.showPic = false
      return
    }
    const kind = this.ask?.kind
    if (kind && ev.cmd === 'on') return void this.py.interrupt()
    if (kind === 'key') return this.answer(keyCode(ev, alphaLetter(ev)))
    if (kind === 'wait' || kind === 'plot') {
      if (!enterOrClear) return
      if (kind === 'plot') this.showPic = false     // show_plot() returns to the shell
      this.waited = true
      return this.answer(1)
    }
    const b = this.input
    const soft = softKey(ev)
    if (soft >= 3 && kind) return
    if (soft === 3) { this.modal = new PyMenu(this, SHELL_TOOLS); return }
    if (soft === 4) return this.name ?? this.lastRun ? this.openEditor(this.name ?? this.lastRun) : this.show('files')
    if (soft === 5) return this.show('files')
    switch (ev.cmd) {
      case 'enter':
        if (!kind) return this.submit()
        this.print(b.text() + '\n')
        this.answer(b.text())
        b.set('')
        return
      case 'up': case '2nd+up': if (!kind) this.recall(-1); return
      case 'down': case '2nd+down': if (!kind) this.recall(1); return
      case '2nd+enter': if (!kind) this.recall(-1); return
      case 'alpha+up': this.scroll += ROWS - 1; return
      case 'alpha+down': this.scroll = Math.max(0, this.scroll - (ROWS - 1)); return
      case 'clear':
        if (b.isEmpty && !kind) this.block = []
        b.set('')
        this.hist = null
        return
    }
    if (this.textKey(ev, b)) this.scroll = 0
  }

  /** Events from the Python session. */
  event(e) {
    switch (e.type) {
      case 'out': this.print(e.text); break
      case 'gfx':
        this.pic.add(e.op)
        if (e.live) { this.showPic = true; this.waited = false }
        break
      case 'store':
        if (e.kind === 'list') this.calc.state.lists[e.name] = e.value
        else this.calc.state.vars[e.name] = e.value
        this.dirty = true
        break
      case 'ask':
        this.ask = { kind: e.kind, prompt: e.prompt }
        if (e.kind === 'input') {
          this.print(e.prompt)
          this.input.set('')
          this.showPic = false          // the question is typed on the shell line
        } else if (e.kind === 'plot') this.showPic = true
        break
      case 'done':
        this.running = false
        this.ask = null
        if (e.interrupted) this.print((this.partial ? '\n' : '') + 'KeyboardInterrupt\n')
        if (e.error) this.print((this.partial ? '\n' : '') + 'Python stopped: ' + e.error + '\n')
        if (e.reset) this.print('>>> # Shell Reinitialized\n')
        if (e.names) this.defined = e.names
        // a picture nobody has acknowledged stays up until [clear]
        this.hold = this.showPic = this.showPic && !this.waited
        this.input.set('')
        break
    }
    if (e.type === 'ask' || e.type === 'done') this.settle()
    else this.refresh()
  }

  // ---- drawing ----
  render(calc, s) {
    const sub = this.modal ? '' : this.subtitle()
    statusBar(calc, s, this.title(), sub, this.lower)
    if (this.modal) return this.modal.render(s)
    if (this.view === 'files') return this.renderFiles(s)
    if (this.view === 'editor') return this.renderEditor(s)
    if (this.view === 'shell') return this.renderShell(s)
    s.clear()
    put(s, 0, 1, 'Python App', { bold: true })
    if (this.view === 'loading') return put(s, 0, 3, 'Loading Python…')
    put(s, 0, 3, 'Python could not start.')
    wrapWords(this.error).slice(0, 3).forEach((line, i) => put(s, 0, 5 + i, line, { color: COLORS.DARKGRAY }))
    put(s, 0, 9, 'enter: try again')
    put(s, 0, 10, 'other keys: scripts only')
  }

  title() {
    if (this.view === 'editor') return 'EDITOR: ' + this.name
    if (this.view === 'shell') return 'PYTHON SHELL'
    return this.view === 'files' ? 'FILE MANAGER' : 'PYTHON'
  }

  subtitle() {
    if (this.view === 'editor') return 'PROGRAM LINE ' + String(this.buf.row + 1).padStart(4, '0')
    if (this.view === 'files') return this.names.length + (this.names.length === 1 ? ' program' : ' programs')
    if (this.view !== 'shell') return ''
    if (this.hold || this.ask?.kind === 'plot' || this.ask?.kind === 'wait') return 'press clear to continue'
    if (this.ask?.kind === 'key') return 'press any key'
    if (this.ask) return 'type the answer, then enter'
    return this.running ? 'running… on stops it' : ''
  }

  renderFiles(s) {
    s.clear()
    const names = this.names
    this.sel = Math.max(0, Math.min(this.sel, names.length - 1))
    const top = Math.max(0, Math.min(this.sel - 4, names.length - (ROWS - 1)))
    put(s, 0, 0, 'NAME')
    put(s, COLS - 5, 0, 'LINES')
    names.slice(top, top + ROWS - 1).forEach((name, i) => {
      const on = top + i === this.sel
      put(s, 0, i + 1, (on ? '►' : ' ') + name, { inverse: on })
      const lines = String(this.files[name].replace(/\n$/, '').split('\n').length)
      put(s, COLS - lines.length, i + 1, lines, { color: COLORS.DARKGRAY })
    })
    if (!names.length) put(s, 0, 2, 'No programs. Press New.', { color: COLORS.DARKGRAY })
    s.softKeys(['Run', 'Edit', 'New', 'Shell', 'Manage'])
  }

  renderEditor(s) {
    s.clear()
    const b = this.buf
    if (b.row < this.topRow) this.topRow = b.row
    if (b.row >= this.topRow + ROWS) this.topRow = b.row - ROWS + 1
    const left = Math.max(0, b.col - (COLS - 1))          // long lines scroll sideways with the cursor
    for (let r = 0; r < ROWS && this.topRow + r < b.lines.length; r++) {
      const line = b.lines[this.topRow + r]
      const shown = line.slice(left, left + COLS)
      put(s, 0, r, shown, { color: /^\s*#/.test(line) ? COLORS.DARKGRAY : COLORS.BLACK })
      if (line.length > left + COLS) s.fillRect(s.W - 2, s.STATUS_H + r * 17 + 3, 2, 11, COLORS.LTBLUE)
    }
    caret(this.calc, s, b.col - left, b.row - this.topRow)
    s.softKeys(['Fns…', 'a A #', 'Tools', 'Run', 'Files'])
  }

  renderShell(s) {
    if (this.showPic) return this.pic.render(s)
    s.clear()
    const typing = !this.running || this.ask?.kind === 'input'
    const head = this.partial + (typing ? this.prompt : '')
    const current = chunks(head + (typing ? this.input.text() : ''))
    const at = head.length + this.input.col
    if (typing && at === current.length * COLS) current.push('')
    const rows = current.slice()
    const need = ROWS + this.scroll
    for (let i = this.out.length - 1; i >= 0 && rows.length < need; i--) rows.unshift(...chunks(this.out[i]))
    this.scroll = Math.max(0, Math.min(this.scroll, rows.length - ROWS))
    const first = Math.max(0, rows.length - ROWS - this.scroll)
    rows.slice(first, first + ROWS).forEach((row, r) => put(s, 0, r, row))
    const cursorRow = rows.length - current.length + Math.floor(at / COLS) - first
    if (typing && cursorRow >= 0 && cursorRow < ROWS) caret(this.calc, s, at % COLS, cursorRow)
    s.softKeys(this.ask ? ['Fns…', 'a A #'] : ['Fns…', 'a A #', 'Tools', 'Editor', 'Files'])
  }
}

registerApp('python', calc => new PythonApp(calc))
