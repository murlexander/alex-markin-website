// PyEngine: MicroPython plus the TI module shims, in whichever thread it is created
// (a Web Worker normally; see worker.js and session.js). No DOM.
//
// MicroPython's wasm build cannot pause in the middle of a run (no Asyncify), so a blocking
// question such as input() works by record and replay: the run unwinds, the session asks the
// person, and the unit runs again from its start with the answers so far. While it replays,
// effects that were already shown are dropped (`log.skip`) and sleeps are skipped. A run is
// deterministic (random is seeded per unit), so the replay reaches the same point.
//
//   in   { t:'init' }  { t:'run', id, try, unit, log }
//        unit: { kind:'script'|'line', name?, src, files, env:{ list, var, regeq }, seed }
//        log:  { answers:[], skip:0, escapes:[], escape:false, replay:false }
//   out  { t:'ready' } { t:'fatal', message }
//        { t:'fx', list }      effects: ['o', text] | ['g'|'G', op, …] | ['s', kind, name, value]
//        { t:'ask', kind, prompt }   { t:'done' }   { t:'esc?' }   { t:'escaped', call }
//        { t:'crash', message }      (all tagged with id and try)

import { MODULES } from './shims.js'

const now = () => (globalThis.performance ?? Date).now()

// A real sleep where the thread may block (workers, Node); a busy wait elsewhere.
let cell = null
try { cell = new Int32Array(new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true }).buffer) } catch {}
function pause(ms) {
  const end = now() + ms
  if (cell) try { Atomics.wait(cell, 0, 0, ms) } catch { cell = null }
  while (now() < end) {}
}

/** A float as CPython prints it: shortest digits that round-trip, exponent form outside 1e-4…1e16. */
export function pyFloat(x) {
  if (x !== x) return 'nan'
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf'
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0'
  const [mantissa, e] = x.toExponential().split('e')
  const exp = Number(e)
  if (exp < -4 || exp >= 16) return `${mantissa}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`
  const sign = x < 0 ? '-' : ''
  const digits = mantissa.replace(/[-.]/g, '')
  if (exp < 0) return sign + '0.' + '0'.repeat(-exp - 1) + digits
  if (digits.length <= exp + 1) return sign + digits.padEnd(exp + 1, '0') + '.0'
  return sign + digits.slice(0, exp + 1) + '.' + digits.slice(exp + 1)
}

export class PyEngine {
  constructor(post, { maxSleep = Infinity } = {}) {
    this.post = post
    this.maxSleep = maxSleep
    this.files = {}
    this.decoder = new TextDecoder()
    this.reset({ id: 0, try: 0, unit: {}, log: {} })
  }

  reset(msg) {
    this.id = msg.id
    this.attempt = msg.try
    this.unit = msg.unit
    this.log = { answers: [], skip: 0, escapes: [], escape: false, replay: false, ...msg.log }
    this.env = JSON.parse(JSON.stringify({ list: {}, var: {}, regeq: '', ...msg.unit.env }))
    this.count = 0          // effects produced so far in this attempt
    this.answered = 0
    this.escapeCalls = 0
    this.aborting = null    // { kind, prompt } once a question has no answer yet
    this.bytes = []
    this.defined = []
    this.burst = 0
    this.burstStart = now()
  }

  async handle(msg) {
    if (msg.t === 'run') return this.run(msg)
    if (msg.t !== 'init') return
    try {
      await this.init()
      this.post({ t: 'ready' })
    } catch (e) {
      this.post({ t: 'fatal', message: String(e?.message ?? e) })
    }
  }

  async init() {
    const { loadMicroPython } = await import('./vendor/micropython.mjs')
    const sink = bytes => {
      if (this.aborting) return
      this.bytes.push(bytes[0])
      if (bytes[0] === 10) this.flushOut()
    }
    this.mp = await loadMicroPython({ heapsize: 8 << 20, linebuffer: false, stdout: sink, stderr: sink })
    this.mp.registerJsModule('_gdc', this.bridge())
    try { this.mp.FS.mkdir('/lib') } catch {}
    for (const [name, src] of Object.entries(MODULES)) this.mp.FS.writeFile(`/lib/${name}.py`, src)
    this.mp.runPython('import _gdcboot')
  }

  /** The functions Python sees as the module `_gdc`. Arguments and results are plain values. */
  bridge() {
    return {
      ask: (kind, prompt) => this.ask(kind, prompt),
      sleep: ms => this.sleep(ms),
      escape: () => this.escape(),
      now: () => now(),
      src: () => this.unit.src ?? '',
      name: () => this.unit.name ?? '',
      seed: () => this.unit.seed >>> 0,
      replay: () => !!this.log.replay,
      is_user: name => Object.hasOwn(this.files, name),
      names: list => { this.defined = String(list).split(',').filter(Boolean) },
      regeq: () => this.env.regeq ?? '',
      fstr: x => pyFloat(x),
      g: (...op) => this.effect(['g', ...op]),
      gl: (...op) => this.effect(['G', ...op]),
      store: (kind, name, json) => {
        const value = JSON.parse(json)
        this.env[kind][name] = value
        this.effect(['s', kind, name, value])
      },
      recall: (kind, name) => {
        const value = this.env[kind]?.[name]
        return value == null ? null : JSON.stringify(value)
      }
    }
  }

  get replaying() { return this.answered < this.log.answers.length || this.count < this.log.skip }

  // Where stdout is cut into effects must not depend on the replay state, or the effect count
  // of a replay would differ from the first attempt: flushOut() calls below are unconditional.
  flushOut() {
    if (!this.bytes.length) return
    const text = this.decoder.decode(new Uint8Array(this.bytes))
    this.bytes = []
    this.push(['o', text])
  }

  effect(e) {
    this.flushOut()
    this.push(e)
  }

  // Posted one by one: a busy worker has no timer to flush a batch, and output must not wait
  // behind a long calculation.
  push(e) {
    if (this.aborting || this.count++ < this.log.skip) return
    this.tell({ t: 'fx', list: [e] })
    // A loop that prints flat out would flood the page with messages: hold it to ~10 000 a second.
    if (++this.burst < 400) return
    if (this.maxSleep === Infinity && now() - this.burstStart < 40) pause(4)
    this.burst = 0
    this.burstStart = now()
  }

  tell(msg) { this.post({ ...msg, id: this.id, try: this.attempt }) }

  ask(kind, prompt) {
    this.flushOut()
    if (this.aborting) return null
    if (this.answered < this.log.answers.length) return this.log.answers[this.answered++]
    this.aborting = { kind, prompt: String(prompt ?? '') }
    return null
  }

  sleep(ms) {
    this.flushOut()
    if (!(ms > 0) || this.aborting || this.replaying || this.log.escape) return
    pause(Math.min(ms, this.maxSleep))
  }

  /** ti_system.escape(): true once after [clear] was pressed (the session replays to deliver it). */
  escape() {
    this.flushOut()
    const call = this.escapeCalls++
    if (this.aborting) return false
    if (call === 0) this.tell({ t: 'esc?' })             // this script can take [clear]
    if (this.log.escapes.includes(call)) return true
    // Delivered at the first poll after everything already shown: quick, though a silent loop
    // restarts its own counting (replaying every iteration could take as long as the loop ran).
    if (!this.log.escape || this.replaying) return false
    this.log.escape = false
    this.log.escapes = [...this.log.escapes, call]
    this.tell({ t: 'escaped', call })
    return true
  }

  /** Mirror the calculator's scripts as /NAME.py so `from NAME import *` works. */
  sync(files) {
    const FS = this.mp.FS
    for (const name of Object.keys(this.files)) {
      if (!Object.hasOwn(files, name)) try { FS.unlink(`/${name}.py`) } catch {}
    }
    for (const [name, src] of Object.entries(files)) {
      if (this.files[name] !== src) FS.writeFile(`/${name}.py`, src)
    }
    this.files = { ...files }
  }

  run(msg) {
    this.reset(msg)
    let crash = null
    try {
      this.sync(msg.unit.files ?? {})
      this.mp.runPython(msg.unit.kind === 'script' ? '_gdcboot.script()' : '_gdcboot.line()')
    } catch (e) {
      crash = String(e?.message ?? e)
    }
    this.flushOut()
    if (crash) this.tell({ t: 'crash', message: crash })
    else if (this.aborting) this.tell({ t: 'ask', ...this.aborting })
    else this.tell({ t: 'done', names: this.defined })      // names in the shell's globals (Vars… menu)
  }
}
