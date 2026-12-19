// PySession: the main-thread side of the Python runtime. It owns the worker, starts runs,
// keeps the replay log for blocking questions (see engine.js) and turns worker messages into
// events for the app. No DOM, so it runs in Node tests with a worker thread.
//
//   const py = new PySession({ onEvent })
//   await py.start()                      loads MicroPython (lazy; run() calls it too)
//   py.run({ kind:'script', name, src, files, env, seed })   or { kind:'line', src, … }
//   events: { type:'out', text } { type:'gfx', op, live } { type:'store', kind, name, value }
//           { type:'ask', kind, prompt }  → py.answer(value)
//           { type:'done', names?, interrupted?, reset?, error? }
//   py.escape()      [clear] while a script polls ti_system.escape()
//   py.interrupt()   [on]: KeyboardInterrupt. A busy worker cannot be reached, so it is replaced.

const LOAD_TIMEOUT = 30000

// ---- transports: (onMessage, onError) → { kind, post, terminate, stoppable } ----

/** Browser module worker, loaded from the page's own files. */
export async function webWorker(onMessage, onError) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = e => onMessage(e.data)
  worker.onerror = e => { e.preventDefault?.(); onError(new Error(e.message || 'The Python worker did not load.')) }
  return { kind: 'worker', post: msg => worker.postMessage(msg), terminate: () => worker.terminate(), stoppable: true }
}

/** Node worker thread (tests). */
export async function nodeWorker(onMessage, onError) {
  const { Worker } = await import('node:worker_threads')
  const worker = new Worker(new URL('./worker.js', import.meta.url))
  worker.on('message', onMessage)
  worker.on('error', onError)
  return { kind: 'worker', post: msg => worker.postMessage(msg), terminate: () => worker.terminate(), stoppable: true }
}

/** Same thread. The fallback when workers are blocked: the page freezes while Python runs. */
export async function inline(onMessage) {
  const { PyEngine } = await import('./engine.js')
  let alive = true
  const later = fn => setTimeout(() => alive && fn(), 0)
  const engine = new PyEngine(msg => later(() => onMessage(msg)), { maxSleep: 25 })
  later(() => engine.handle({ t: 'init' }))
  return { kind: 'inline', post: msg => later(() => engine.handle(msg)), terminate: () => { alive = false }, stoppable: false }
}

export function defaultTransports() {
  if (typeof window !== 'undefined' && typeof Worker !== 'undefined') return [webWorker, inline]
  if (typeof process !== 'undefined' && process.versions?.node) return [nodeWorker, inline]
  return [inline]
}

const EFFECTS = {
  o: e => ({ type: 'out', text: e[1] }),
  g: e => ({ type: 'gfx', op: e.slice(1), live: false }),
  G: e => ({ type: 'gfx', op: e.slice(1), live: true }),
  s: e => ({ type: 'store', kind: e[1], name: e[2], value: e[3] })
}

export class PySession {
  constructor({ transports = defaultTransports(), onEvent = () => {} } = {}) {
    this.transports = transports
    this.onEvent = onEvent
    this.link = null
    this.starting = null
    this.generation = 0
    this.cur = null          // the run in progress: { id, tries, unit, log, received, ask, polls }
    this.runs = 0
    this.kind = null         // 'worker' | 'inline' once loaded
  }

  get ready() { return !!this.link }
  /** Running Python right now (not waiting for an answer). */
  get busy() { return !!this.cur && !this.cur.ask }
  /** The question waiting for answer(), or null. */
  get asking() { return this.cur?.ask ?? null }

  /** Load the runtime (once). Rejects with the reason when no transport works. */
  start() {
    const generation = this.generation
    return (this.starting ??= this.connect(generation).catch(e => {
      if (generation === this.generation) this.starting = null
      throw e
    }))
  }

  async connect(generation) {
    let reason
    for (const make of this.transports) {
      try {
        const link = await this.open(make)
        if (generation !== this.generation) {
          link.terminate()
          throw new Error('Python session closed')
        }
        this.link = link
        this.kind = link.kind
        return this.kind
      } catch (e) {
        if (generation !== this.generation) throw e   // cancelled: never start the fallback
        reason = e
      }
    }
    throw reason ?? new Error('No Python runtime is available.')
  }

  open(make) {
    return new Promise((resolve, reject) => {
      let link = null
      let state = 'loading'
      let ready = false
      const fail = e => {
        if (state === 'loading') {
          state = 'failed'
          this.cancelOpen = null
          clearTimeout(timer)
          try { link?.terminate() } catch {}
          reject(e instanceof Error ? e : new Error(String(e)))
        } else if (state === 'ready' && this.link === link) this.crashed(e)
      }
      const timer = setTimeout(() => fail(new Error('Python took too long to load.')), LOAD_TIMEOUT)
      this.cancelOpen = () => fail(new Error('Python session closed'))
      const finish = () => {
        if (!link || !ready || state !== 'loading') return
        state = 'ready'
        this.cancelOpen = null
        clearTimeout(timer)
        resolve(link)
      }
      const onMessage = msg => {
        if (msg.t === 'fatal') return fail(new Error(msg.message))
        if (msg.t === 'ready') { ready = true; finish() }
        else if (state === 'ready' && this.link === link) this.receive(msg)
      }
      Promise.resolve().then(() => state === 'loading' ? make(onMessage, fail) : null).then(made => {
        link = made
        if (state === 'failed') { try { link?.terminate() } catch {} }
        else finish()
      }, fail)
    })
  }

  /** Stop the worker and forget it; the next run starts a new one (Python state is lost). */
  drop() {
    this.generation++
    this.cancelOpen?.()
    this.kind = null
    try { this.link?.terminate() } catch {}
    this.link = null
    this.starting = null
  }

  close() {
    this.cur = null
    this.drop()
  }

  crashed(e) {
    this.drop()
    const c = this.cur
    this.cur = null
    if (c) this.onEvent({ type: 'done', reset: true, error: String(e?.message ?? e) })
  }

  // ---- runs ----
  run(unit) {
    if (this.cur) throw new Error('Python is busy')
    // A copy: replays must see the lists and files as they were when the run started.
    unit = JSON.parse(JSON.stringify(unit))
    this.cur = {
      id: ++this.runs, tries: 0, unit, received: 0, ask: null, polls: false,
      log: { answers: [], skip: 0, escapes: [], escape: false, replay: false }
    }
    this.send()
  }

  send() {
    const c = this.cur
    this.start().then(() => {
      if (this.cur === c) this.link.post({ t: 'run', id: c.id, try: ++c.tries, unit: c.unit, log: c.log })
    }, e => {
      if (this.cur !== c) return
      this.cur = null
      this.onEvent({ type: 'done', reset: true, error: String(e?.message ?? e) })
    })
  }

  receive(msg) {
    const c = this.cur
    if (!c || msg.id !== c.id || msg.try !== c.tries) return      // from a run that was replaced
    switch (msg.t) {
      case 'fx':
        for (const e of msg.list) {
          c.received++
          this.onEvent(EFFECTS[e[0]](e))
        }
        break
      case 'esc?': c.polls = true; break
      case 'escaped': c.log.escapes.push(msg.call); c.log.escape = false; break
      case 'ask':
        c.ask = { kind: msg.kind, prompt: msg.prompt }
        this.onEvent({ type: 'ask', ...c.ask })
        break
      case 'done':
        this.cur = null
        this.onEvent({ type: 'done', names: msg.names })
        break
      case 'crash': this.crashed(new Error(msg.message)); break
    }
  }

  replay(change) {
    const c = this.cur
    Object.assign(c.log, change, { skip: c.received, replay: true })
    c.ask = null
    this.send()
  }

  /** Answer the pending question; the unit replays up to it and carries on. */
  answer(value) {
    const c = this.cur
    if (!c?.ask) return false
    this.replay({ answers: [...c.log.answers, value] })
    return true
  }

  /** Make the script's next escape() return True. Only scripts that poll escape() can take it. */
  escape() {
    const c = this.cur
    if (!c || c.ask || !c.polls || c.unit.kind !== 'script' || !this.link?.stoppable) return false
    this.drop()
    this.replay({ escape: true })
    return true
  }

  /** KeyboardInterrupt. Returns false when nothing is running or the run cannot be stopped. */
  interrupt(restart = true) {
    const c = this.cur
    if (!c) return false
    const reset = !c.ask
    if (reset && !this.link?.stoppable && this.link) return false
    this.cur = null
    if (reset) {
      this.drop()
      if (restart) this.start().catch(() => {})
    }
    this.onEvent({ type: 'done', interrupted: true, reset })
    return true
  }
}
