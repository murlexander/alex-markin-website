// Menu data (TI-84 Plus CE, OS 5.x). See ../menu.js for the item fields.
// p('x') pastes x with x as the label; items marked na are listed but do nothing.

import { registerTokens } from '../editline.js'
import { MEM_MENUS } from './mem.js'
import { APPS_MENU } from './apps-menu.js'
import { clearDrawings } from '../draw.js'

const p = (paste, label) => ({ paste, label: label ?? paste.trim() })
const na = label => ({ label, na: true })
const tokens = list => list.map(t => p(t))
const SUBS = '₁₂₃₄₅₆₇₈₉₀'
export const Y_TOKENS = [...SUBS].map(d => 'Y' + d)
export const L_TOKENS = [...SUBS.slice(0, 6)].map(d => 'L' + d)

const distr = fn => ({ paste: fn, wizard: 'distr-wizard' })
const statCalc = kind => ({ label: kind, paste: kind + ' ', wizard: 'stat-calc', params: { kind }, home: true })

export const STAT_CALC_KINDS = ['1-Var Stats', '2-Var Stats', 'Med-Med', 'LinReg(ax+b)', 'QuadReg', 'CubicReg',
  'QuartReg', 'LinReg(a+bx)', 'LnReg', 'ExpReg', 'PwrReg', 'Logistic', 'SinReg']

// DRAW items paste the instruction on the home screen; on the graph screen ClrDraw and Tangent(
// act there instead (`graph`).
const draw = (token, graph) => ({ label: token.trim(), paste: token,
  run: calc => (graph && calc.app?.id === 'graph' ? graph(calc) : calc.paste(token, { home: true })) })

const FRAC = [p('/', 'n/d'), na('Un/d'), p('►F◄►D'), p('►n/d◄►Un/d')]

export const MENUS = {
  math: { id: 'math', tabs: [
    { name: 'MATH', items: [p('►Frac'), p('►Dec'), p('³'), p('³√('), p('ˣ√'), p('fMin('), p('fMax('), p('nDeriv('),
      p('fnInt('), p('Σ(', 'summation Σ('), p('logBASE('), na('piecewise('), { label: 'Numeric Solver…', open: 'solver' }] },
    { name: 'NUM', items: [...tokens(['abs(', 'round(', 'iPart(', 'fPart(', 'int(', 'min(', 'max(', 'lcm(', 'gcd(',
      'remainder(', '►n/d◄►Un/d', '►F◄►D']), na('Un/d'), p('/', 'n/d')] },
    { name: 'CMPLX', items: tokens(['conj(', 'real(', 'imag(', 'angle(', 'abs(', '►Rect', '►Polar']) },
    { name: 'PROB', items: [p('rand'), p(' nPr '), p(' nCr '), p('!'), p('randInt('), p('randNorm('), p('randBin('),
      p('randIntNoRep(')] },
    { name: 'FRAC', items: FRAC }
  ] },

  test: { id: 'test', tabs: [
    { name: 'TEST', items: tokens(['=', '≠', '>', '≥', '<', '≤']) },
    { name: 'LOGIC', items: [p(' and '), p(' or '), p(' xor '), p('not(')] }
  ] },

  angle: { id: 'angle', tabs: [
    { name: 'ANGLE', items: tokens(['°', "'", 'ʳ', '►DMS', 'R►Pr(', 'R►Pθ(', 'P►Rx(', 'P►Ry(']) }
  ] },

  distr: { id: 'distr', tabs: [
    { name: 'DISTR', items: [distr('normalpdf('), distr('normalcdf('), distr('invNorm('), p('invT('), p('tpdf('),
      p('tcdf('), p('χ²pdf('), p('χ²cdf('), p('Fpdf('), p('Fcdf('), distr('binompdf('), distr('binomcdf('),
      distr('poissonpdf('), distr('poissoncdf('), distr('geometpdf('), distr('geometcdf(')] },
    { name: 'DRAW', items: tokens(['ShadeNorm(', 'Shade_t(', 'Shadeχ²(', 'ShadeF(']) }
  ] },

  stat: { id: 'stat', tabs: [
    { name: 'EDIT', items: [{ label: 'Edit…', open: 'stat-edit' }, p('SortA('), p('SortD('),
      { label: 'ClrList', paste: 'ClrList ', home: true }, { label: 'SetUpEditor', paste: 'SetUpEditor ', home: true }] },
    { name: 'CALC', items: STAT_CALC_KINDS.map(statCalc) },
    { name: 'TESTS', items: ['Z-Test…', 'T-Test…', '2-SampZTest…', '2-SampTTest…', '1-PropZTest…', '2-PropZTest…',
      'ZInterval…', 'TInterval…', '2-SampZInt…', '2-SampTInt…', '1-PropZInt…', '2-PropZInt…', 'χ²-Test…',
      'χ²GOF-Test…', '2-SampFTest…', 'LinRegTTest…', 'LinRegTInt…', 'ANOVA('].map(na) }
  ] },

  list: { id: 'list', tabs: [
    { name: 'NAMES', items: calc => Object.keys(calc.state.lists).filter(n => !/^L[1-6]$/.test(n)).map(n => p('∟' + n, n)) },
    { name: 'OPS', items: [...tokens(['SortA(', 'SortD(', 'dim(', 'Fill(']), { paste: 'seq(', wizard: 'distr-wizard' },
      ...tokens(['cumSum(', 'ΔList(', 'Select(', 'augment(', 'List►matr(', 'Matr►list(', '∟'])] },
    { name: 'MATH', items: tokens(['min(', 'max(', 'mean(', 'median(', 'sum(', 'prod(', 'stdDev(', 'variance(']) }
  ] },

  vars: { id: 'vars', tabs: [
    { name: 'VARS', items: [{ label: 'Window…', menu: 'vars-window' }, na('Zoom…'), na('GDB…'),
      na('Picture & Background…'), { label: 'Statistics…', menu: 'vars-stat' }, { label: 'Table…', menu: 'vars-table' },
      na('String…')] },
    { name: 'Y-VARS', items: [{ label: 'Function…', menu: 'vars-function' }, na('Parametric…'), na('Polar…'),
      { label: 'On/Off…', menu: 'vars-onoff' }] }
  ] },
  'vars-window': { id: 'vars-window', tabs: [
    { name: 'X/Y', items: tokens(['Xmin', 'Xmax', 'Xscl', 'Ymin', 'Ymax', 'Yscl', 'Xres', 'ΔX', 'ΔY', 'XFact', 'YFact']) },
    { name: 'T/θ', items: ['Tmin', 'Tmax', 'Tstep', 'θmin', 'θmax', 'θstep'].map(na) },
    { name: 'U/V/W', items: ['u(nMin)', 'v(nMin)', 'w(nMin)', 'nMin', 'nMax', 'PlotStart', 'PlotStep'].map(na) }
  ] },
  'vars-stat': { id: 'vars-stat', tabs: [
    { name: 'XY', items: tokens(['n', 'x̄', 'Sx', 'σx', 'ȳ', 'Sy', 'σy', 'minX', 'maxX', 'minY', 'maxY']) },
    { name: 'Σ', items: tokens(['Σx', 'Σx²', 'Σy', 'Σy²', 'Σxy']) },
    { name: 'EQ', items: [{ label: 'RegEQ', run: calc => calc.paste(calc.state.stat.RegEQ || '') },
      ...tokens(['a', 'b', 'c', 'd', 'e', 'r', 'r²', 'R²'])] },
    { name: 'TEST', items: ['p', 'z', 't', 'χ²', 'F', 'df', 'p̂', 'p̂1', 'p̂2', 's', 'x̄1', 'x̄2', 'Sx1', 'Sx2', 'Sxp', 'n1', 'n2',
      'lower', 'upper'].map(na) },
    { name: 'PTS', items: tokens(['x1', 'y1', 'x2', 'y2', 'x3', 'y3', 'Q₁', 'Med', 'Q₃']) }
  ] },
  'vars-table': { id: 'vars-table', tabs: [{ name: 'TABLE', items: tokens(['TblStart', 'ΔTbl', 'TblInput']) }] },
  'vars-function': { id: 'vars-function', tabs: [{ name: 'FUNCTION', items: tokens(Y_TOKENS) }] },
  'vars-onoff': { id: 'vars-onoff', tabs: [{ name: 'ON/OFF', items: [p('FnOn ', 'FnOn'), p('FnOff ', 'FnOff')] }] },

  ...MEM_MENUS,

  // 2nd prgm
  draw: { id: 'draw', tabs: [
    { name: 'DRAW', items: [
      draw('ClrDraw', calc => { clearDrawings(calc.state); calc.open('graph') }),
      draw('Line('), draw('Horizontal '), draw('Vertical '),
      draw('Tangent(', calc => calc.open('graph', { op: 'Tangent(', n: calc.app.selected?.n,
        ...(calc.app.cursor && !calc.app.zoom ? { x: calc.app.x } : {}) })),
      draw('DrawF '), draw('Shade('), draw('DrawInv '), draw('Circle('), na('Text('), na('Pen')] },
    { name: 'POINTS', items: ['Pt-On(', 'Pt-Off(', 'Pt-Change(', 'Pxl-On(', 'Pxl-Off(', 'Pxl-Change(', 'pxl-Test('].map(na) },
    { name: 'STO', items: ['StorePic', 'RecallPic', 'StoreGDB', 'RecallGDB'].map(na) },
    { name: 'BACKGROUND', items: ['BackgroundOn', 'BackgroundOff'].map(na) }
  ] },

  // apps ► 1:Finance…
  finance: { id: 'finance', tabs: [
    { name: 'CALC', items: [{ label: 'TVM Solver…', open: 'tvm' }, ...tokens(['tvm_Pmt', 'tvm_I%', 'tvm_PV', 'tvm_N',
      'tvm_FV', 'npv(', 'irr(']), ...['bal(', 'ΣPrn(', 'ΣInt(', '►Nom(', '►Eff(', 'dbd('].map(na),
    { label: 'Pmt_End', paste: 'Pmt_End', home: true }, { label: 'Pmt_Bgn', paste: 'Pmt_Bgn', home: true }] },
    { name: 'VARS', items: ['N', 'I%', 'PV', 'PMT', 'FV', 'P/Y', 'C/Y'].map(na) }
  ] },

  // alpha + F1…F4 pop-up shortcut menus
  shortcut: { id: 'shortcut', popup: true, tabs: [
    { name: 'FRAC', items: FRAC },
    { name: 'FUNC', items: [p('abs('), p('Σ(', 'summation Σ('), p('nDeriv('), p('fnInt('), p('logBASE('), p('ˣ√'),
      p('ℯ^('), p('10^(')] },
    { name: 'MTRX', items: ['2×2', '3×3', 'Edit…'].map(na) },
    { name: 'YVAR', items: tokens(Y_TOKENS) }
  ] },

  apps: APPS_MENU
}

// Commands and names that only the catalog offers.
export const CATALOG_EXTRA = ['Ans', 'ClrAllLists', 'ClrList ', 'Clear Entries', 'Degree', 'DiagnosticOff', 'DiagnosticOn',
  'Eng', 'Fix ', 'Float', 'Func', 'Normal', 'PlotsOff ', 'PlotsOn ', 'Radian', 'Real', 'Sci', 'SetUpEditor ', 'solve(', 'π', 'ℯ', 'i', 'ᴇ',
  '→', '²', '⁻¹', '√(', 'sin(', 'cos(', 'tan(', 'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(', 'log(', 'ln(', '10^(', 'ℯ^(',
  'LEFT', 'CENTER', 'RIGHT', ...STAT_CALC_KINDS.map(k => k + ' '), ...L_TOKENS]

const pasted = def => def.tabs.flatMap(tab => (Array.isArray(tab.items) ? tab.items : [])
  .filter(item => typeof item.paste === 'string' && !item.na).map(item => item.paste))

/** Every supported catalog token. Catalog supplies display order and disabled entries. */
export function catalogTokens() {
  const all = new Set([...Object.values(MENUS).filter(m => !/^(vars-|shortcut)/.test(m.id)).flatMap(pasted), ...CATALOG_EXTRA])
  for (const t of ['/', ...Y_TOKENS]) all.delete(t)
  return [...all]
}

registerTokens([...Object.values(MENUS).flatMap(pasted), ...CATALOG_EXTRA])
