// Worker entry: runs a PyEngine off the main thread, as a browser module worker or a Node
// worker thread. It announces { t:'ready' } (or 'fatal') by itself; the session posts only after that.

import { PyEngine } from './engine.js'

const web = typeof self !== 'undefined' && typeof self.postMessage === 'function'
const port = web ? self : (await import('node:worker_threads')).parentPort
const engine = new PyEngine(msg => port.postMessage(msg))

if (web) self.onmessage = e => engine.handle(e.data)
else port.on('message', msg => engine.handle(msg))

engine.handle({ t: 'init' })
