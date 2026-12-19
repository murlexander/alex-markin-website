// What the calculator keys type in the Python app, and the [Fns…] / catalog / character menus.
// In pasted text '‸' marks where the cursor goes (default: the end); '\n' starts a new line
// at the current indent.

const CARET = '‸'

/** Split pasted text at the cursor mark: [before, after]. */
export const splitCaret = text => {
  const i = text.indexOf(CARET)
  return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 1)]
}

const call = name => `${name}(${CARET})`

// key cmd → text. Function keys paste name( ) with the cursor inside. [sin] [cos] [tan] are not
// here: on the CE they open the math module's Trig menu (TRIG_KEYS below).
export const KEY_TEXT = {
  ...Object.fromEntries('0123456789'.split('').map(d => [d, d])),
  dot: '.', add: '+', sub: '-', mul: '*', div: '/', neg: '-', lparen: '(', rparen: ')', comma: ',',
  pow: '**', sq: '**2', inv: '**-1', sto: '=', xtn: 'x',
  log: call('log10'), ln: call('log'), '2nd+log': '10**', '2nd+ln': call('exp'), '2nd+sq': call('sqrt'),
  '2nd+pow': 'pi', '2nd+div': 'e', '2nd+comma': 'E', '2nd+dot': 'j', '2nd+neg': '_',
  '2nd+lparen': '{', '2nd+rparen': '}', '2nd+mul': '[', '2nd+sub': ']',
  '2nd+1': 'L1', '2nd+2': 'L2', '2nd+3': 'L3', '2nd+4': 'L4', '2nd+5': 'L5', '2nd+6': 'L6',
  '2nd+7': 'u', '2nd+8': 'v', '2nd+9': 'w'
}

const item = (label, text = label) => ({ label, text })
const fn = (label, name = label.replace(/\(.*$/, '')) => ({ label, text: call(name) })
const na = label => ({ label, na: true })

const MATH = { id: 'math', tabs: [
  { name: 'Math', items: [item('from math import *', 'from math import *\n'), fn('fabs()'), fn('sqrt()'), fn('exp()'),
    fn('pow(x,y)'), fn('log(x,base)'), fn('fmod(x,y)'), fn('ceil()'), fn('floor()'), fn('trunc()'), fn('frexp()')] },
  { name: 'Const', items: [item('e'), item('pi')] },
  { name: 'Trig', items: [fn('radians()'), fn('degrees()'), fn('sin()'), fn('cos()'), fn('tan()'), fn('asin()'),
    fn('acos()'), fn('atan()'), fn('atan2(y,x)')] }
] }

const RANDOM = { id: 'random', tabs: [{ name: 'Random', items: [
  item('from random import *', 'from random import *\n'), fn('random()'), fn('uniform(min,max)'),
  fn('randint(min,max)'), fn('choice(sequence)'), fn('randrange(start,stop,step)'), fn('seed()')] }] }

const TIME = { id: 'time', tabs: [{ name: 'Time', items: [
  item('from time import *', 'from time import *\n'), fn('sleep(seconds)'), fn('monotonic()')] }] }

const TI_SYSTEM = { id: 'ti_system', tabs: [{ name: 'ti_system', items: [
  item('from ti_system import *', 'from ti_system import *\n'),
  item('var=recall_list("name")', `recall_list("${CARET}")`),
  item('store_list("name",var)', `store_list("${CARET}",)`),
  item('var=recall_RegEQ()', 'recall_RegEQ()'),
  item('while not escape():', 'while not escape():\n  '),
  item('if escape():break', 'if escape():break\n'),
  item('disp_at(row,"text","align")', `disp_at(${CARET},"","left")`),
  item('disp_clr()'), item('disp_wait()'), fn('disp_cursor()'), fn('sleep(seconds)'), item('wait_key()')] }] }

const plt = (label, text) => ({ label: 'plt.' + label, text: 'plt.' + (text ?? `${label.replace(/\(.*$/, '')}(${CARET})`) })

const TI_PLOTLIB = { id: 'ti_plotlib', tabs: [
  { name: 'Setup', items: [item('import ti_plotlib as plt', 'import ti_plotlib as plt\n'), plt('cls()', 'cls()\n'),
    plt('window(xmin,xmax,ymin,ymax)'), plt('auto_window(xlist,ylist)'), plt('grid(xscl,yscl,"style")'),
    plt('axes("mode")', `axes("${CARET}on")`), plt('labels("xlabel","ylabel",x,y)', `labels("${CARET}","",12,2)`),
    plt('title("title")', `title("${CARET}")`), plt('show_plot()', 'show_plot()\n')] },
  { name: 'Draw', items: [plt('color(r,g,b)'), plt('cls()', 'cls()\n'), plt('show_plot()', 'show_plot()\n'),
    plt('scatter(xlist,ylist,"mark")', `scatter(${CARET},,"o")`), plt('plot(xlist,ylist,"mark")', `plot(${CARET},,"o")`),
    plt('plot(x,y,"mark")', `plot(${CARET},,"o")`), plt('line(x1,y1,x2,y2,"mode")', `line(${CARET},,,,"")`),
    plt('lin_reg(xlist,ylist,"disp",row)', `lin_reg(${CARET},,"center",11)`), plt('pen("size","style")', `pen("${CARET}thin","solid")`),
    plt('text_at(row,"text","align")', `text_at(${CARET},"","left")`)] },
  { name: 'Properties', items: ['xmin', 'xmax', 'ymin', 'ymax', 'a', 'b'].map(p => item('plt.' + p)) }
] }

const TI_DRAW = { id: 'ti_draw', tabs: [{ name: 'ti_draw', items: [
  item('from ti_draw import *', 'from ti_draw import *\n'), item('clear()'), fn('set_color(r,g,b)'),
  fn('set_pen("size","style")'), fn('draw_line(x1,y1,x2,y2)'), fn('draw_rect(x,y,w,h)'), fn('fill_rect(x,y,w,h)'),
  fn('draw_circle(x,y,r)'), fn('fill_circle(x,y,r)'), fn('draw_poly(xlist,ylist)'), fn('fill_poly(xlist,ylist)'),
  fn('draw_text(x,y,"text")'), fn('plot_xy(x,y,shape)'), fn('clear_rect(x,y,w,h)'),
  fn('set_window(xmin,xmax,ymin,ymax)'), item('show_draw()', 'show_draw()\n')] }] }

const sub = (label, menu) => ({ label: label + '…', menu })

/** The [Fns…] menu. `tabOf` names let keys open it on a given tab. */
export const FNS = { id: 'fns', tabs: [
  { name: 'Func', items: [item('def function():', `def ${CARET}():\n  `), item('return', 'return ')] },
  { name: 'Ctl', items: [
    item('if ..', `if ${CARET}:\n  `),
    item('if .. else ..', `if ${CARET}:\n  \nelse:\n  `),
    item('if .. elif .. else ..', `if ${CARET}:\n  \nelif :\n  \nelse:\n  `),
    item('for i in range(size):', `for i in range(${CARET}):\n  `),
    item('for i in range(start,stop):', `for i in range(${CARET},):\n  `),
    item('for i in range(start,stop,step):', `for i in range(${CARET},,):\n  `),
    item('for i in list:', `for i in ${CARET}:\n  `),
    item('while condition:', `while ${CARET}:\n  `),
    item('elif :', `elif ${CARET}:\n  `), item('else:', 'else:\n  ')] },
  { name: 'Ops', items: [item('x=y', '='), item('x==y', '=='), item('x!=y', '!='), item('x>y', '>'), item('x>=y', '>='),
    item('x<y', '<'), item('x<=y', '<='), item('and', ' and '), item('or', ' or '), item('not', 'not '),
    item('True'), item('False')] },
  { name: 'List', items: [item('[]', `[${CARET}]`), fn('list(sequence)'), fn('len(list)'), fn('max(list)'), fn('min(list)'),
    fn('.append(x)'), fn('.remove(x)'), fn('range(start,stop,step)'),
    item('for index in range(start,stop,step)', `for index in range(${CARET},,):\n  `), fn('.insert(index,x)'),
    fn('.split(x,y)'), fn('sum(list)'), fn('sorted()'), item('.sort()')] },
  { name: 'Type', items: [fn('int()'), fn('float()'), fn('round(x,ndigits)'), fn('str()'), fn('complex(real,imag)'),
    fn('type()')] },
  { name: 'I/O', items: [fn('print()'), fn('input()'), fn('eval()'), fn('.format()')] },
  { name: 'Modul', items: [sub('math', MATH), sub('random', RANDOM), sub('time', TIME), sub('ti_system', TI_SYSTEM),
    sub('ti_plotlib', TI_PLOTLIB), na('ti_hub…'), na('ti_rover…'), sub('ti_draw', TI_DRAW)] }
] }

export const tabOf = name => FNS.tabs.findIndex(t => t.name === name)
export const MATH_MENU = MATH
export const TI_SYSTEM_MENU = TI_SYSTEM

// [sin] [cos] [tan] (and their 2nd functions) open math > Trig with the cursor on that function.
export const TRIG_TAB = 2
export const TRIG_KEYS = { sin: 2, cos: 3, tan: 4, '2nd+sin': 5, '2nd+cos': 6, '2nd+tan': 7 }

// 2nd+0: catalog, alphabetical; an alpha letter jumps to its first entry.
const WORDS = ['abs()', 'and', '.append(x)', 'as', 'asin()', 'assert', 'acos()', 'atan()', 'atan2(y,x)', 'bin()', 'bool()',
  'break', 'ceil()', 'choice(sequence)', 'chr()', 'class', 'complex(real,imag)', 'continue', 'cos()', '.count()', 'def',
  'degrees()', 'del', 'dict()', 'divmod(x,y)', 'e', 'elif', 'else', 'enumerate()', 'eval()', 'except', 'exp()', 'fabs()',
  'False', 'finally', 'float()', 'floor()', 'fmod(x,y)', 'for', '.format()', 'from', 'global', 'hex()', 'if', 'import',
  'in', '.index(x)', 'input()', '.insert(index,x)', 'int()', 'is', 'isinstance()', '.join()', 'lambda', 'len()', 'list()',
  'log(x,base)', 'log10()', '.lower()', 'max()', 'min()', 'monotonic()', 'None', 'not', 'oct()', 'or', 'ord()', 'pass',
  'pi', '.pop()', 'pow(x,y)', 'print()', 'radians()', 'raise', 'randint(min,max)', 'random()', 'randrange(start,stop,step)',
  'range(start,stop,step)', '.remove(x)', 'return', '.reverse()', 'reversed()', 'round(x,ndigits)', 'seed()', 'set()',
  'sin()', 'sleep(seconds)', '.sort()', 'sorted()', '.split()', 'sqrt()', 'str()', 'sum()', 'tan()', 'True', 'trunc()',
  'try', 'tuple()', 'type()', 'uniform(min,max)', '.upper()', 'while', 'with', 'yield', 'zip()']
const KEYWORDS = new Set(['and', 'as', 'assert', 'class', 'def', 'del', 'elif', 'except', 'for', 'from', 'global', 'if',
  'import', 'in', 'is', 'lambda', 'not', 'or', 'raise', 'return', 'while', 'with', 'yield'])
const bare = w => w.replace(/^\./, '').toLowerCase()

export const CATALOG = { id: 'catalog', cursor: true, tabs: [{ name: 'CATALOG', items: [
  item('#'), item("'"), item('"'), item('%'), item('//'), item('_'), item('\\n', '\\n'),
  ...WORDS.slice().sort((a, b) => bare(a).localeCompare(bare(b))).map(w =>
    /\(/.test(w) ? fn(w) : item(w, KEYWORDS.has(w) ? w + ' ' : w))
] }] }

// [a A #]: every character, for the ones the keypad does not have.
export const CHARS = [
  'abcdefghijklmnop', 'qrstuvwxyz_#\'":;', 'ABCDEFGHIJKLMNOP', 'QRSTUVWXYZ!?@$%&',
  '0123456789.,+-*/', '=<>()[]{}|\\^~` '
]

/** A script name as the CE accepts it: 1–8 characters, A–Z and 0–9, starting with a letter. */
export const validName = name => /^[A-Z][A-Z0-9]{0,7}$/.test(name)

/** state.stat.RegEQ (TI token text) as a Python expression in x, for ti_system.recall_RegEQ(). */
export function regEqToPython(src = '') {
  return String(src).replace(/⁻/g, '-').replace(/\^/g, '**').replace(/ᴇ/g, 'e').replace(/ℯ/g, 'e')
    .replace(/(\d|\))\s*X/g, '$1*x').replace(/X/g, 'x').replace(/ln\(/g, 'log(')
}

// ti_system.wait_key(): the CE's key codes, from the table in TI's Python guide (plain, 2nd, alpha).
const SECOND = { enter: 13, right: 15, left: 14, del: 11, mode: 64, 'y=': 48, window: 75, zoom: 87, trace: 59, graph: 74,
  xtn: 65, stat: 58, math: 51, apps: 57, prgm: 47, vars: 56, inv: 55, sin: 184, cos: 186, tan: 188, pow: 181, sq: 190,
  comma: 152, lparen: 236, rparen: 237, div: 239, log: 194, ln: 192, sto: 12, mul: 135, sub: 136, add: 54, dot: 238,
  neg: 197, 0: 62, 1: 243, 2: 244, 3: 245, 4: 246, 5: 247, 6: 248, 7: 249, 8: 250, 9: 251 }

export const KEY_CODES = {
  right: 1, left: 2, up: 3, down: 4, enter: 5, clear: 9, del: 10,
  add: 128, sub: 129, mul: 130, div: 131, pow: 132, lparen: 133, rparen: 134, comma: 139, neg: 140, dot: 141,
  0: 142, 1: 143, 2: 144, 3: 145, 4: 146, 5: 147, 6: 148, 7: 149, 8: 150, 9: 151,
  'y=': 73, window: 72, zoom: 46, trace: 90, graph: 68, mode: 69, stat: 49, math: 50, apps: 44, prgm: 45, vars: 53,
  sto: 138, sin: 183, cos: 185, tan: 187, log: 193, ln: 191, sq: 189, inv: 182, xtn: 180,
  ...Object.fromEntries(Object.entries(SECOND).map(([id, code]) => ['2nd+' + id, code])),
  ...Object.fromEntries('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c, i) => ['alpha:' + c, 154 + i])),
  'alpha+0': 153, 'alpha+3': 204, 'alpha+add': 203, 'alpha+dot': 198, 'alpha+neg': 202
}

/** The code wait_key() returns for a key event (0 when the key has none). */
export const keyCode = (ev, letter) =>
  KEY_CODES[ev.cmd] ?? (letter ? KEY_CODES['alpha:' + letter] : null) ?? (ev.shift === 'alpha' ? KEY_CODES[ev.id] : null) ?? 0
