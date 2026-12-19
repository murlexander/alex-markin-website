// "Where is it?" quick reference: the function, the keys, and the lesson that explains it.
// Menu paths follow docs/SPEC.md "Menu reference" (TI-84 Plus CE, OS 5.x).

import { k, seq, rep, type } from './keyseq.js';

const row = (what, keys, lesson, note = '', needs = undefined) => ({ what, keys, lesson, note, needs });

export const REFERENCE = [
  { title: 'Set-up', rows: [
    row('Classic entry mode', k('mode up right enter'), 'exam-checklist', 'Top line of the mode screen. This guide and the simulator use CLASSIC.'),
    row('Radian mode', k('mode up down down down left enter'), 'exam-checklist', 'Fourth line of the mode screen.'),
    row('Stat diagnostics on (shows r)', seq('mode', rep('down', 16), k('up up up right enter')), 'exam-checklist', 'Fourth line from the bottom.'),
    row('Leave any screen (quit)', k('2nd mode'), 'home-basics'),
    row('Clear all lists', k('2nd add 4 enter'), 'exam-checklist', 'mem, 4: ClrAllLists.'),
    row('Reset menu (know it by sight)', k('2nd add 7'), 'exam-checklist', 'mem, 7: Reset. 1: All RAM deletes lists, programs and stored values; 2: Defaults restores the mode settings only. In an exam the invigilator does this.'),
  ] },
  { title: 'Home screen', rows: [
    row('Negative number', k('neg'), 'home-basics', 'The (−) key, not subtraction.'),
    row('× 10 to a power', k('2nd comma'), 'home-basics', 'EE: 6.4ᴇ7 means 6.4 × 10⁷.'),
    row('Last answer', k('2nd neg'), 'home-basics'),
    row('Bring back the last line', k('2nd enter'), 'home-basics'),
    row('Store in A', k('sto alpha math enter'), 'store-round'),
    row('Degree symbol', k('2nd apps 1'), 'radians-degrees', 'angle, 1: °. Works inside radian mode.'),
    row('Decimal to fraction', k('math 1 enter'), 'home-basics', '►Frac.'),
    row('π and e', k('2nd pow 2nd div'), 'home-basics'),
  ] },
  { title: 'Number and algebra', rows: [
    row('Sum Σ(', k('math 0'), 'sequences', 'Σ(expression, variable, start, end).'),
    row('Log to any base', k('math alpha math'), 'logs', 'logBASE(. Or use log(x)/log(b).'),
    row('nCr', k('math right right right 3'), 'ncr', 'Type n first: 7 nCr 4.'),
    row('Numeric Solver', k('math alpha prgm'), 'numeric-solver', 'math, C. Enter both sides, then graph (OK) and graph (SOLVE).'),
    row('Absolute value', k('math right 1'), 'kinematics', 'abs(.'),
    row('Test with =', k('2nd math 1'), 'check-identity', 'TEST, 1: = answers 1 for true and 0 for false. A check, not a proof.'),
    row('solve( with bounds', k('2nd 0 ln'), 'numeric-solver', 'catalog, S, then ▼ to solve(: expression, variable, guess, {lower, upper}.'),
    row('TVM Solver', k('apps 1 1'), 'tvm-solver', 'apps, 1: Finance, 1: TVM Solver, on a real calculator. The simulator may not have the Finance app yet.', 'finance'),
  ] },
  { title: 'Graphs', rows: [
    row('Enter a function', k('y='), 'graph-window'),
    row('Standard window', k('zoom 6'), 'graph-window', '−10 to 10 on both axes.'),
    row('Fit the y-range', k('zoom 0'), 'graph-window', 'ZoomFit.'),
    row('Set the window', k('window'), 'graph-window'),
    row('Zero', k('2nd trace 2'), 'zeros-extrema', 'Left bound, right bound, guess.'),
    row('Minimum, maximum', k('2nd trace 3'), 'zeros-extrema', '3: minimum, 4: maximum.'),
    row('Intersection', k('2nd trace 5'), 'intersect', 'enter, enter, then a guess.'),
    row('Value of y at an x', k('2nd trace 1'), 'graph-window'),
    row('Gradient at a point', k('2nd trace 6'), 'nderiv', 'dy/dx.'),
    row('Table', k('2nd graph'), 'table-asymptotes'),
    row('Table set-up', k('2nd window'), 'table-asymptotes', 'TblStart and ΔTbl.'),
    row('Shade and integrate', k('2nd trace 7'), 'fnint-area', '∫f(x)dx: lower limit, then upper limit.'),
    row('Y1 in a calculation', k('vars right 1 1'), 'composite-inverse', 'Y-VARS, 1: Function, 1: Y1.'),
  ] },
  { title: 'Statistics', rows: [
    row('List editor', k('stat 1'), 'lists-one-var'),
    row('Clear one list', k('stat 1 up clear enter'), 'lists-one-var', 'On the list name: clear, then enter.'),
    row('1-Var Stats', k('stat right 1'), 'lists-one-var', 'IB standard deviation is σx.'),
    row('Linear regression', k('stat right 4'), 'linreg', 'LinReg(ax+b). Store RegEQ: vars ▶ 1 1.'),
    row('L1 … L6', k('2nd 1'), 'lists-one-var'),
    row('Sum of a list', k('2nd stat right right 5'), 'lists-one-var', 'LIST MATH, 5: sum(.'),
    row('Cumulative frequencies', k('2nd stat right 6'), 'grouped-cumulative', 'LIST OPS, 6: cumSum(. Store the result in a list.'),
    row('Stat plot set-up', k('2nd y= 1'), 'stat-plots', 'On, then the type: scatter, line, histogram or box plot, and the lists.'),
    row('Fit the window to the data', k('zoom 9'), 'stat-plots', 'ZoomStat.'),
    row('Switch all stat plots off', k('2nd y= 4 enter'), 'stat-plots', 'PlotsOff. Do this before graphing a function.'),
  ] },
  { title: 'Distributions', dist: true, rows: [
    row('normalcdf(', k('2nd vars 2'), 'normal-dist', 'lower, upper, μ, σ. Use ⁻1ᴇ99 and 1ᴇ99 for the tails.'),
    row('invNorm(', k('2nd vars 3'), 'normal-dist', 'area to the left, μ, σ. Tail: LEFT, CENTER or RIGHT.'),
    row('z-value', k('2nd vars 3'), 'normal-unknowns', 'invNorm( with μ = 0 and σ = 1.'),
    row('binompdf(', k('2nd vars alpha math'), 'binomial-dist', 'P(X = x).'),
    row('binomcdf(', k('2nd vars alpha apps'), 'binomial-dist', 'P(X ≤ x).'),
  ] },
  { title: 'Calculus', rows: [
    row('Derivative at a point', k('math 8'), 'nderiv', 'nDeriv(expression, X, value).'),
    row('Definite integral', k('math 9'), 'fnint-area', 'fnInt(expression, X, lower, upper).'),
    row('Distance travelled', seq(k('math 9'), type('abs(')), 'kinematics', 'fnInt(abs(v), …).'),
  ] },
  { title: 'Python app', rows: [
    row('Open the Python app', k('apps 6'), 'python-app', 'Item 6 in this simulator; find Python App in your own list.'),
  ] },
];
