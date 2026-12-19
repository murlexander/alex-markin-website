// Python sources written into MicroPython's file system (/lib) when the runtime starts.
// `_gdc` is the JS bridge registered by engine.js. Everything a script can do to the calculator
// goes through it, so the same code runs in a Web Worker, a Node worker or on the main thread.

// Runs scripts and shell lines, replaces input() and time.sleep().
const BOOT = `
import sys, io, gc, builtins, random, time
import _gdc

class _Abort(BaseException):
    pass

def ask(kind, prompt=""):
    # A blocking question (input, wait_key, show_plot). None means "not answered yet":
    # the run unwinds here and is replayed from the top once the answer is known.
    r = _gdc.ask(kind, prompt)
    if r is None:
        raise _Abort()
    return r

def _input(prompt=""):
    return ask("input", str(prompt))

builtins.input = _input

# MicroPython's float printing is approximate (8.8654 prints as 8.865399999999999), which
# spoils round() results. print() and the shell echo format floats in JS instead: the shortest
# digits that give the same number, as CPython prints them.
_print = builtins.print

def text(v, top=False):
    t = type(v)
    if t is float:
        return _gdc.fstr(v)
    if t is list:
        return "[" + ", ".join([text(i) for i in v]) + "]"
    if t is tuple:
        return "(" + ", ".join([text(i) for i in v]) + ("," if len(v) == 1 else "") + ")"
    if t is dict:
        return "{" + ", ".join([text(k) + ": " + text(v[k]) for k in v]) + "}"
    return str(v) if top else repr(v)

def _print_(*args, **kw):
    _print(*[text(a, True) for a in args], **kw)

def _echo(v):
    if v is not None:
        _print(text(v))

builtins.print = _print_
builtins.__repl_print__ = _echo
time.sleep = lambda s: _gdc.sleep(float(s) * 1000)
time.monotonic = lambda: _gdc.now() / 1000

SHIMS = ("ti_system", "ti_plotlib", "ti_draw")
g = {"__name__": "__main__"}
saved = dict(g)

def show(e):
    b = io.StringIO()
    sys.print_exception(e, b)
    for ln in b.getvalue().split("\\n"):
        own = ln.startswith("  File") and ("_gdcboot" in ln or "/lib/" in ln)
        if ln and not own:
            print(ln)

def run(src, name, mode):
    try:
        exec(compile(src, name, mode), g)
    except (_Abort, SystemExit):
        pass
    except BaseException as e:
        show(e)
    _gdc.names(",".join(sorted(k for k in g if not k.startswith("_"))))

def script():
    global g
    for m in list(sys.modules):
        if m in SHIMS or _gdc.is_user(m):
            del sys.modules[m]
    g = {"__name__": "__main__"}
    gc.collect()
    random.seed(_gdc.seed())
    run(_gdc.src(), _gdc.name() + ".py", "exec")

def line():
    global saved
    if _gdc.replay():
        g.clear()
        g.update(saved)
    else:
        saved = dict(g)
    random.seed(_gdc.seed())
    run(_gdc.src(), "<stdin>", "single")
`

const TI_SYSTEM = `
import json as _json
import time as _time
import _gdc
from _gdcboot import ask as _ask

def _listname(name):
    s = str(name).upper()
    if s in ("1", "2", "3", "4", "5", "6"):
        return "L" + s
    if len(s) == 2 and s[0] == "L" and s[1] in "123456":
        return s
    ok = 0 < len(s) <= 5 and s[0].isalpha()
    for c in s:
        ok = ok and (c.isalpha() or c.isdigit())
    if not ok:
        raise ValueError("invalid list name '" + str(name) + "'")
    return s

def _number(v):
    v = float(v)
    if v != v or v in (float("inf"), float("-inf")):
        raise ValueError("lists and variables hold real numbers")
    return v

def store_list(name, values):
    vals = [_number(v) for v in values]
    if len(vals) > 100:
        raise ValueError("store_list takes at most 100 elements")
    _gdc.store("list", _listname(name), _json.dumps(vals))

def recall_list(name):
    r = _gdc.recall("list", _listname(name))
    if r is None:
        raise ValueError("list '" + str(name) + "' is not defined")
    return [float(v) for v in _json.loads(r)]

def _varname(name):
    s = str(name).upper()
    if len(s) != 1 or not ("A" <= s <= "Z"):
        raise ValueError("variable names are A to Z")
    return s

def store_value(name, value):
    _gdc.store("var", _varname(name), _json.dumps(_number(value)))

def recall_value(name):
    return float(_json.loads(_gdc.recall("var", _varname(name)) or "0"))

def recall_RegEQ():
    return _gdc.regeq()

def escape():
    return _gdc.escape()

def disp_at(row, a, b="left", *colors):
    # disp_at(row,"text","align") clears the row first; disp_at(row,col,"text") writes at a column.
    # The optional colour arguments of the CE are accepted and ignored.
    row = int(row)
    if not 1 <= row <= 11:
        raise ValueError("row must be 1 to 11")
    if isinstance(a, (int, float)) and not isinstance(a, bool) and isinstance(b, str) and b not in ("left", "center", "right"):
        col = int(a)
        if not 1 <= col <= 32:
            raise ValueError("col must be 1 to 32")
        text = b[:33 - col]
        x, y = (col - 1) * 10, 30 + (row - 1) * 17
        _gdc.gl("rect", x, y, len(text) * 10, 17, "rgb(255,255,255)", 1, 1)
        _gdc.gl("txt", x, y, text, "left", "rgb(0,0,0)", "py")
        return
    if b not in ("left", "center", "right"):
        raise ValueError("align must be 'left', 'center' or 'right'")
    _gdc.gl("row", row, str(a), b)

def disp_clr(row=None):
    if row:
        if not 1 <= int(row) <= 11:
            raise ValueError("row must be 0 to 11")
        _gdc.gl("row", int(row), "", "left")
    else:
        _gdc.gl("clr")

def disp_cursor(on=1):
    _gdc.gl("cur", 1 if on else 0)

def disp_wait():
    _ask("wait")

def wait_key():
    return _ask("key")

def sleep(seconds):
    _time.sleep(seconds)

def wall_time():
    return _time.time()
`

const TI_PLOTLIB = `
import _gdc
from _gdcboot import ask as _ask

xmin = -10.0
xmax = 10.0
ymin = -6.56
ymax = 6.56
xscl = 1.0
yscl = 1.0
a = 0.0
b = 0.0

_W = 320
_H = 210
_TOP = 30
_ROW = 17.5
_col = "rgb(0,0,0)"
_pw = 1
_ps = "solid"
_SIZES = {"thin": 1, "medium": 2, "thick": 3}
_STYLES = ("solid", "dot", "dash")

def _sx(x):
    return (x - xmin) / (xmax - xmin) * (_W - 1)

def _sy(y):
    return _TOP + (ymax - y) / (ymax - ymin) * (_H - 1)

def _seq(v):
    return isinstance(v, (list, tuple))

def _pair(xs, ys):
    if len(xs) != len(ys):
        raise ValueError("lists must have the same length")
    if len(xs) == 0:
        raise ValueError("lists are empty")

def _fmt(v):
    s = "%.4g" % v
    return "0" if s == "-0" else s

def cls():
    _gdc.g("clr")

def window(x0, x1, y0, y1):
    global xmin, xmax, ymin, ymax
    if not (x0 < x1 and y0 < y1):
        raise ValueError("window needs xmin<xmax and ymin<ymax")
    xmin, xmax, ymin, ymax = float(x0), float(x1), float(y0), float(y1)

def auto_window(xlist, ylist):
    _pair(xlist, ylist)
    x0, x1, y0, y1 = min(xlist), max(xlist), min(ylist), max(ylist)
    dx = (x1 - x0) or abs(x0) or 1
    dy = (y1 - y0) or abs(y0) or 1
    window(x0 - dx / 10, x1 + dx / 10, y0 - dy / 10, y1 + dy / 10)

def grid(xs=1, ys=1, style="dot", rgb=(192, 192, 192)):
    global xscl, yscl
    style = {"dotted": "dot", "dashed": "dash"}.get(style, style)
    if style not in ("solid", "dot", "dash", "point"):
        raise ValueError("grid style: 'dot', 'dash', 'solid' or 'point'")
    if not (xs > 0 and ys > 0) or xs < (xmax - xmin) / 50 or ys < (ymax - ymin) / 50:
        raise ValueError("Invalid grid scale value.")
    xscl, yscl = float(xs), float(ys)
    kind = style if style != "point" else None
    gray = "rgb(%d,%d,%d)" % tuple(rgb)
    i0 = int(-(-xmin // xscl))
    j0 = int(-(-ymin // yscl))
    xs_ = []
    i = i0
    while i * xscl <= xmax:
        xs_.append(_sx(i * xscl))
        i += 1
    ys_ = []
    j = j0
    while j * yscl <= ymax:
        ys_.append(_sy(j * yscl))
        j += 1
    if kind:
        for px in xs_:
            _gdc.g("line", px, _TOP, px, _TOP + _H - 1, gray, 1, kind)
        for py in ys_:
            _gdc.g("line", 0, py, _W - 1, py, gray, 1, kind)
    else:
        for px in xs_:
            for py in ys_:
                _gdc.g("px", px, py, gray, 1)

def axes(mode="on"):
    if mode not in ("off", "on", "axes", "window"):
        raise ValueError("axes mode: 'off', 'on', 'axes' or 'window'")
    if mode in ("on", "axes"):
        if ymin <= 0 <= ymax:
            _gdc.g("line", 0, _sy(0), _W - 1, _sy(0), "rgb(0,0,0)", 1, "solid")
        if xmin <= 0 <= xmax:
            _gdc.g("line", _sx(0), _TOP, _sx(0), _TOP + _H - 1, "rgb(0,0,0)", 1, "solid")
    if mode in ("on", "window"):
        # window limits: x values just under the x-axis, y values just right of the y-axis
        lx = min(max(_sy(0) + 2, _TOP + 1), _TOP + _H - 15)
        ly = min(max(_sx(0) + 3, 2), _W - 60)
        low = _TOP + _H - 15
        high = _TOP + 1
        if ly < 70 and lx > low - 14:
            low = lx - 14
        if ly < 70 and lx < high + 14:
            high = lx + 14
        _gdc.g("txt", 2, lx, _fmt(xmin), "left", "rgb(0,0,0)", "small")
        _gdc.g("txt", _W - 2, lx, _fmt(xmax), "right", "rgb(0,0,0)", "small")
        _gdc.g("txt", ly, low, _fmt(ymin), "left", "rgb(0,0,0)", "small")
        _gdc.g("txt", ly, high, _fmt(ymax), "left", "rgb(0,0,0)", "small")

def text_at(row, text, align="left", clear=1):
    # the CE's 'clear' argument (blank the row first) is accepted; the row is not blanked here
    row = int(row)
    if not 1 <= row <= 12:
        raise ValueError("row must be 1 to 12")
    if align not in ("left", "center", "right"):
        raise ValueError("align must be 'left', 'center' or 'right'")
    x = {"left": 2, "center": _W / 2, "right": _W - 2}[align]
    _gdc.g("txt", x, _TOP + (row - 1) * _ROW, str(text), align, _col, "py")

def title(text):
    text_at(1, text, "center")

def labels(xlabel, ylabel, xrow=12, yrow=2):
    text_at(xrow, xlabel, "right")
    text_at(yrow, ylabel, "left")

def color(r, g, b):
    global _col
    for v in (r, g, b):
        if not 0 <= v <= 255:
            raise ValueError("colour values are 0 to 255")
    _col = "rgb(%d,%d,%d)" % (r, g, b)

def pen(size="thin", style="solid"):
    global _pw, _ps
    if size not in _SIZES:
        raise ValueError("pen size: 'thin', 'medium' or 'thick'")
    if style not in _STYLES:
        raise ValueError("pen style: 'solid', 'dot' or 'dash'")
    _pw = _SIZES[size]
    _ps = style

def _mark(x, y, mark):
    px, py = _sx(x), _sy(y)
    if mark == "o":
        _gdc.g("circ", px, py, 2 + _pw, _col, 1)
    elif mark == "+":
        _gdc.g("line", px - 3, py, px + 3, py, _col, _pw, "solid")
        _gdc.g("line", px, py - 3, px, py + 3, _col, _pw, "solid")
    elif mark == "x":
        _gdc.g("line", px - 3, py - 3, px + 3, py + 3, _col, _pw, "solid")
        _gdc.g("line", px - 3, py + 3, px + 3, py - 3, _col, _pw, "solid")
    elif mark == ".":
        _gdc.g("px", px, py, _col, 1 + _pw)
    elif mark:
        raise ValueError("mark: 'o', '+', 'x' or '.'")

def scatter(xlist, ylist, mark="o"):
    if not _seq(xlist):
        xlist, ylist = [xlist], [ylist]
    _pair(xlist, ylist)
    for i in range(len(xlist)):
        _mark(xlist[i], ylist[i], mark or "o")

def plot(x, y, mark="o"):
    if not _seq(x):
        _mark(x, y, mark or "o")
        return
    _pair(x, y)
    for i in range(len(x) - 1):
        _gdc.g("line", _sx(x[i]), _sy(y[i]), _sx(x[i + 1]), _sy(y[i + 1]), _col, _pw, _ps)
    if mark:
        for i in range(len(x)):
            _mark(x[i], y[i], mark)

def line(x1, y1, x2, y2, mode=""):
    if mode not in ("", "arrow"):
        raise ValueError("line mode: '' or 'arrow'")
    ax, ay, bx, by = _sx(x1), _sy(y1), _sx(x2), _sy(y2)
    _gdc.g("line", ax, ay, bx, by, _col, _pw, _ps)
    if mode == "arrow":
        dx, dy = bx - ax, by - ay
        d = (dx * dx + dy * dy) ** 0.5
        if d > 0:
            ux, uy = dx / d * 8, dy / d * 8
            _gdc.g("line", bx, by, bx - ux + uy / 2, by - uy - ux / 2, _col, _pw, "solid")
            _gdc.g("line", bx, by, bx - ux - uy / 2, by - uy + ux / 2, _col, _pw, "solid")

def lin_reg(xlist, ylist, disp="center", row=11):
    global a, b
    _pair(xlist, ylist)
    n = len(xlist)
    sx, sy = sum(xlist), sum(ylist)
    sxx = sum(v * v for v in xlist)
    sxy = sum(xlist[i] * ylist[i] for i in range(n))
    d = n * sxx - sx * sx
    if n < 2 or d == 0:
        raise ValueError("lin_reg needs two or more different x values")
    a = (n * sxy - sx * sy) / d
    b = (sy - a * sx) / n
    _gdc.g("line", _sx(xmin), _sy(a * xmin + b), _sx(xmax), _sy(a * xmax + b), _col, _pw, _ps)
    if disp in ("left", "center", "right"):
        text_at(row, "y=" + _fmt(a) + "x" + ("+" if b >= 0 else "-") + _fmt(abs(b)), disp)

def show_plot():
    _gdc.g("show")
    _ask("plot")
`

const TI_DRAW = `
import _gdc
from _gdcboot import ask as _ask

_col = "rgb(0,0,0)"
_pw = 1
_ps = "solid"
_TOP = 30
_SIZES = {"thin": 1, "medium": 2, "thick": 3}
_STYLES = {"solid": "solid", "dotted": "dot", "dashed": "dash"}
_win = None

# pixels by default: (0,0) top left to (319,209); set_window() switches to its own coordinates
def _x(x):
    return x if _win is None else (x - _win[0]) / (_win[1] - _win[0]) * 319

def _y(y):
    return _TOP + (y if _win is None else (_win[3] - y) / (_win[3] - _win[2]) * 209)

def _w(w):
    return w if _win is None else w / (_win[1] - _win[0]) * 319

def _h(h):
    return h if _win is None else h / (_win[3] - _win[2]) * 209

def _box(x, y, w, h):
    # in window coordinates y grows upwards, so the box's top edge is y+h
    return (_x(x), _y(y) if _win is None else _y(y + h), _w(w), _h(h))

def set_window(x0, x1, y0, y1):
    global _win
    if not (x0 < x1 and y0 < y1):
        raise ValueError("set_window needs xmin<xmax and ymin<ymax")
    _win = (x0, x1, y0, y1)

def clear():
    _gdc.gl("clr")

def clear_rect(x, y, w, h, rgb=(255, 255, 255)):
    bx, by, bw, bh = _box(x, y, w, h)
    _gdc.gl("rect", bx, by, bw, bh, "rgb(%d,%d,%d)" % tuple(rgb), 1, 1)

def show_draw():
    _ask("plot")

def get_screen_dim():
    return (320, 210)

def set_color(r, g, b):
    global _col
    _col = "rgb(%d,%d,%d)" % (r, g, b)

def set_pen(size="thin", style="solid"):
    global _pw, _ps
    if size not in _SIZES or style not in _STYLES:
        raise ValueError("set_pen('thin'|'medium'|'thick', 'solid'|'dotted'|'dashed')")
    _pw = _SIZES[size]
    _ps = _STYLES[style]

def draw_line(x1, y1, x2, y2):
    _gdc.gl("line", _x(x1), _y(y1), _x(x2), _y(y2), _col, _pw, _ps)

def draw_rect(x, y, w, h):
    bx, by, bw, bh = _box(x, y, w, h)
    _gdc.gl("rect", bx, by, bw, bh, _col, 0, _pw)

def fill_rect(x, y, w, h):
    bx, by, bw, bh = _box(x, y, w, h)
    _gdc.gl("rect", bx, by, bw, bh, _col, 1, _pw)

def draw_circle(x, y, r):
    _gdc.gl("circ", _x(x), _y(y), _w(r), _col, 0, _pw)

def fill_circle(x, y, r):
    _gdc.gl("circ", _x(x), _y(y), _w(r), _col, 1, _pw)

def _poly(xs, ys, fill):
    if len(xs) != len(ys) or len(xs) < 2:
        raise ValueError("draw_poly needs two lists of the same length")
    pts = []
    for i in range(len(xs)):
        pts.append("%g,%g" % (_x(xs[i]), _y(ys[i])))
    _gdc.gl("poly", " ".join(pts), _col, fill, _pw)

def draw_poly(xs, ys):
    _poly(xs, ys, 0)

def fill_poly(xs, ys):
    _poly(xs, ys, 1)

def plot_xy(x, y, shape=1):
    _gdc.gl("circ", _x(x), _y(y), 2, _col, 1, 1)

poly_xy = plot_xy

def draw_text(x, y, text):
    _gdc.gl("txt", _x(x), _y(y) - 15, str(text), "left", _col, "py")
`

export const MODULES = { _gdcboot: BOOT, ti_system: TI_SYSTEM, ti_plotlib: TI_PLOTLIB, ti_draw: TI_DRAW }
