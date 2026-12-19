const entries = (keys, init) => Object.fromEntries([...keys].map(k => [k, init(k)]))

export function createState() {
  return {
    mode: {
      print: 'CLASSIC', notation: 'NORMAL', float: 'FLOAT', angle: 'RADIAN',
      graph: 'FUNCTION', complex: 'REAL', fracType: 'n/d', answers: 'AUTO',
      statDiagnostics: false, statWizards: true
    },
    vars: entries('ABCDEFGHIJKLMNOPQRSTUVWXYZθ', () => 0), ans: 0,
    lists: Object.fromEntries(Array.from({ length: 6 }, (_, i) => ['L' + (i + 1), []])),
    y: entries('1234567890', () => ({ src: '', on: true })),
    window: { Xmin: -10, Xmax: 10, Xscl: 1, Ymin: -10, Ymax: 10, Yscl: 1, Xres: 1 },
    table: { TblStart: 0, dTbl: 1, indpnt: 'AUTO', depend: 'AUTO' },
    format: { axes: true, grid: false, coords: true, labels: false, expr: true },
    plots: entries('123', () => ({ on: false, type: 'SCATTER', xlist: 'L1', ylist: 'L2', mark: '□' })),
    stat: { lastResult: null, RegEQ: '' }, history: [], python: { files: {} }
  }
}

function merge(defaults, saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults
  const result = { ...saved }
  for (const [k, v] of Object.entries(defaults)) {
    const s = saved[k]
    if (Array.isArray(v)) result[k] = Array.isArray(s) ? s : v
    else if (v && typeof v === 'object') result[k] = merge(v, s)
    else result[k] = s ?? v
  }
  return result
}

export function loadState(json) {
  const defaults = createState()
  try {
    const saved = JSON.parse(typeof json === 'string' ? json : JSON.stringify(json))
    const state = merge(defaults, saved)
    const validValue = x => Number.isFinite(x) || (Array.isArray(x) && x.every(Number.isFinite))
    if (!validValue(state.ans)) state.ans = 0
    for (const k in state.vars) if (!Number.isFinite(state.vars[k])) state.vars[k] = 0
    for (const k in state.lists) {
      const list = state.lists[k]
      if (!Array.isArray(list) || !validValue(list) || list.length > 999) state.lists[k] = []
    }
    const digits = state.mode.float
    if (!Number.isInteger(digits) || digits < 0 || digits > 9) state.mode.float = 'FLOAT'
    state.history = state.history.slice(-30)
    return state
  } catch {
    return defaults
  }
}
