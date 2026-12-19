// App registry. An app is registered as a factory `(calc) => app` (one instance per calculator)
// or as a plain object. Built-in apps register below; the graph and Python apps are loaded on
// first use from the LAZY table.

import { MENUS } from './menus.js'
import { registerTokens } from '../editline.js'

const registry = new Map()

/** Register an app: registerApp('id', factoryOrObject) or registerApp({ id, … }). */
export function registerApp(id, def) {
  if (typeof id === 'object') { def = id; id = def.id }
  registry.set(id, def)
}

/** Register a menu definition (see ../menu.js); calc.open(def.id) then opens it. */
export function registerMenu(def) {
  MENUS[def.id] = def
  registerTokens(def.tabs.flatMap(tab => (Array.isArray(tab.items) ? tab.items : []).map(item => item.paste)))
}

export const getApp = id => registry.get(id)
export const appIds = () => [...registry.keys()]

// app id → [module path (relative to this file), title shown while loading].
// The module registers itself at import time with registerApp() / registerMenu().
export const LAZY = {
  yeditor: ['./yeditor.js', 'Y= editor'],
  window: ['./window.js', 'WINDOW'],
  zoom: ['./zoom.js', 'ZOOM'],
  graph: ['./graph.js', 'GRAPH'],
  calc: ['./graph.js', 'CALCULATE'],
  table: ['./table.js', 'TABLE'],
  tblset: ['./table.js', 'TABLE SETUP'],
  format: ['./format.js', 'FORMAT'],
  statplot: ['./statplot.js', 'STAT PLOTS'],
  python: ['./python.js', 'Python App']
}

export const lazyTitle = id => LAZY[id]?.[1] ?? id
export const isKnown = id => registry.has(id) || !!MENUS[id]

const loading = new Map()

/** Import the module for a lazy app id. Resolves true when the id is registered afterwards. */
export function loadApp(id) {
  if (isKnown(id)) return Promise.resolve(true)
  const path = LAZY[id]?.[0]
  if (!path) return Promise.resolve(false)
  if (!loading.has(path)) {
    loading.set(path, import(path).catch(e => {
      loading.delete(path)
      if (!/Cannot find module|Failed to fetch|error loading dynamically imported module|Importing a module script failed/i.test(String(e?.message))) console.error(e)
    }))
  }
  return loading.get(path).then(() => isKnown(id))
}

// The registry is shared. Only warm each module once, even when it registers multiple ids.
let preload
export function preloadApps() {
  if (!preload) {
    const ids = new Map(Object.entries(LAZY).map(([id, [path]]) => [path, id]))
    preload = Promise.all([...ids.values()].map(loadApp)).then(() => true)
  }
  return preload
}

let warming
export function warmApps() {
  if (preload) return preload
  return (warming ??= new Promise(resolve => {
    const start = () => resolve(preloadApps())
    if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 3000 })
    else setTimeout(start, 800)
  }))
}

import home from './home.js'
import error, { notice } from './error.js'
import mode from './mode.js'
import catalog from './catalog.js'
import statEdit from './stat-edit.js'
import statCalc, { statResults } from './stat-calc.js'
import distr from './distr.js'
import solver from './solver.js'
import mem from './mem.js'
import tvm from './finance.js'

for (const [id, def] of Object.entries({
  home, error, notice, mode, catalog, 'stat-edit': statEdit, 'stat-calc': statCalc,
  'stat-results': statResults, 'distr-wizard': distr, solver, about: mem, tvm
})) registerApp(id, def)
