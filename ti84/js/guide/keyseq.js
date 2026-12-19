// Small helpers for writing key sequences in lessons and practice tasks.
//   k('2nd trace 2')            → ['2nd','trace','2']
//   type('fnInt(X²,X,0,2)')     → the keys that type that text in Classic entry
//   seq(k('y= clear'), type('X²'), 'graph')  → one flat array

const ALPHA = {
  A: 'math', B: 'apps', C: 'prgm', D: 'inv', E: 'sin', F: 'cos', G: 'tan', H: 'pow', I: 'sq', J: 'comma',
  K: 'lparen', L: 'rparen', M: 'div', N: 'log', O: '7', P: '8', Q: '9', R: 'mul', S: 'ln', T: '4', U: '5',
  V: '6', W: 'sub', Y: '1', Z: '2', θ: '3',
};

export const k = (text) => text.trim().split(/\s+/).filter(Boolean);
export const seq = (...parts) => parts.flat(Infinity);
export const rep = (id, n) => Array.from({ length: n }, () => id);

// Longest text first. Menu paths follow docs/SPEC.md "Menu reference".
const TOKENS = [
  ['logBASE(', k('math alpha math')],        // MATH A
  ['nDeriv(', k('math 8')],
  ['fnInt(', k('math 9')],
  ['fMin(', k('math 6')],
  ['fMax(', k('math 7')],
  ['cumSum(', k('2nd stat right 6')],        // LIST OPS 6
  ['sin⁻¹(', k('2nd sin')],
  ['cos⁻¹(', k('2nd cos')],
  ['tan⁻¹(', k('2nd tan')],
  ['mean(', k('2nd stat right right 3')],    // LIST MATH 3
  ['►Frac', k('math 1')],
  ['sum(', k('2nd stat right right 5')],     // LIST MATH 5
  ['abs(', k('math right 1')],               // MATH NUM 1
  ['sin(', ['sin']], ['cos(', ['cos']], ['tan(', ['tan']], ['log(', ['log']],
  ['10^(', k('2nd log')],
  [' nCr ', k('math right right right 3')],  // MATH PROB 3
  ['nCr', k('math right right right 3')],
  ['Ans', k('2nd neg')],
  ['ln(', ['ln']],
  ['e^(', k('2nd ln')], ['ℯ^(', k('2nd ln')],
  ['√(', k('2nd sq')],
  ['Σ(', k('math 0')],
  ['⁻¹', ['inv']],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`L${n}`, ['2nd', String(n)]]),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`Y${n}`, ['vars', 'right', '1', String(n)]]), // Y-VARS 1:Function
  ['!', k('math right right right 4')],
  ['°', k('2nd apps 1')],                    // ANGLE 1
  ['=', k('2nd math 1')],                    // TEST 1
  ['π', k('2nd pow')],
  ['ᴇ', k('2nd comma')],
  ['ℯ', k('2nd div')],
  ['→', ['sto']],
  ['X', ['xtn']],
  ['²', ['sq']], ['³', k('math 3')],
  ['+', ['add']], ['-', ['sub']], ['*', ['mul']], ['/', ['div']], ['^', ['pow']],
  ['(', ['lparen']], [')', ['rparen']], [',', ['comma']], ['.', ['dot']],
  ['⁻', ['neg']], ['{', k('2nd lparen')], ['}', k('2nd rparen')],
  ...Object.entries(ALPHA).map(([ch, id]) => [ch, ['alpha', id]]),
  ...'0123456789'.split('').map((d) => [d, [d]]),
];

/** Keys that type `text` on the home screen (Classic entry). Throws on anything it cannot type. */
export function type(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === ' ' && !text.startsWith(' nCr ', i)) { i += 1; continue; }
    const hit = TOKENS.find(([t]) => text.startsWith(t, i));
    if (!hit) throw new Error(`keyseq.type: cannot type "${text.slice(i)}" (in "${text}")`);
    out.push(...hit[1]);
    i += hit[0].length;
  }
  return out;
}

/** Every "Show me" starts on a clean home screen: 2nd QUIT, then CLEAR. */
export const HOME = k('2nd mode clear');
export const showMe = (...parts) => seq(HOME, ...parts);

// Templates that differ between Classic entry (the simulator) and MathPrint (a real calculator
// straight after a reset). Each returns { classic, mathprint } key arrays.
export const fnInt = (expr, lo, hi, v = 'X') => ({
  classic: seq(type('fnInt('), type(expr), 'comma', type(v), 'comma', type(lo), 'comma', type(hi), 'rparen'),
  mathprint: seq(type('fnInt('), type(lo), 'right', type(hi), 'right', type(expr), 'right', type(v)),
});
export const nDeriv = (expr, at, v = 'X') => ({
  classic: seq(type('nDeriv('), type(expr), 'comma', type(v), 'comma', type(at), 'rparen'),
  mathprint: seq(type('nDeriv('), type(v), 'right', type(expr), 'right', type(at)),
});
export const sigma = (expr, v, lo, hi) => ({
  classic: seq(type('Σ('), type(expr), 'comma', type(v), 'comma', type(lo), 'comma', type(hi), 'rparen'),
  mathprint: seq(type('Σ('), type(v), 'right', type(lo), 'right', type(hi), 'right', type(expr)),
});
export const logBase = (x, base) => ({
  classic: seq(type('logBASE('), type(x), 'comma', type(base), 'rparen'),
  mathprint: seq(type('logBASE('), type(base), 'right', type(x)),
});

// DISTR wizards (STAT WIZARDS ON): type each field, ENTER moves on, ENTER on Paste, ENTER to run.
// The first token replaces the field's old value.
const field = (text) => [...type(text), 'enter'];
export const normalcdf = (lo, hi, mu, sd) => seq(k('2nd vars 2'), [lo, hi, mu, sd].map(field), 'enter', 'enter');
export const binompdf = (n, p, x) => seq(k('2nd vars alpha math'), [n, p, x].map(field), 'enter', 'enter');
export const binomcdf = (n, p, x) => seq(k('2nd vars alpha apps'), [n, p, x].map(field), 'enter', 'enter');
// invNorm has a Tail line between σ and Paste: ◄ ► choose LEFT / CENTER / RIGHT, ▼ moves on.
export const invNorm = (area, mu, sd, tail = 'LEFT') => seq(
  k('2nd vars 3'), field(area), field(mu), field(sd),
  rep('right', ['LEFT', 'CENTER', 'RIGHT'].indexOf(tail)), 'down', 'enter', 'enter',
);

// seq( (2nd list, OPS, 5). With STAT WIZARDS on it opens a form: Expr, Variable, start, end, step
// (left empty for 1) and Paste; the pasted command is complete, closing bracket included.
// type() deliberately has no 'seq(' token, so a sequence cannot be typed past the form by mistake.
export const seqWizard = (expr, v, start, end, step) => seq(
  k('2nd stat right 5'), [expr, v, start, end].map((f) => [...type(f), 'enter']),
  step ? [...type(step), 'enter'] : ['enter'], 'enter',
);

// List editor: open it, clear L1 and L2 from their name rows, then type the columns.
export const clearL1L2 = k('stat 1 up clear enter right clear enter left down');
export const enterList = (values) => values.flatMap((v) => [...type(String(v).replace('-', '⁻')), 'enter']);
export const enterL1L2 = (xs, ys) => seq(clearL1L2, enterList(xs), ys ? ['right', ...enterList(ys)] : []);

// TVM Solver: apps, 1:Finance, 1:TVM Solver. The lines are N, I%, PV, PMT, FV, P/Y, C/Y and
// PMT: END BEGIN. Each known value is typed over the old one and enter moves down;
// the unknown line is skipped with ▼. From the last line, ▲ goes back up to the unknown and
// alpha enter (SOLVE) works it out.
const TVM_LINES = ['N', 'I%', 'PV', 'PMT', 'FV', 'P/Y', 'C/Y'];
export const tvm = (values, unknown) => seq(
  k('apps 1 1'),
  TVM_LINES.map((line) => (line === unknown ? ['down'] : [...type(String(values[line]).replace('-', '⁻')), 'enter'])),
  rep('up', TVM_LINES.length - TVM_LINES.indexOf(unknown)),
  k('alpha enter'),
);
