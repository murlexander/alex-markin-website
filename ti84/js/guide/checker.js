// Answer checking for practice tasks. Pure functions, no DOM.
//
// IB rule: an answer is exact or correct to 3 significant figures. So:
//   - more figures than 3 are fine, as long as they round to the right 3 s.f. value
//   - fewer than 3 figures is "too few s.f." (unless the exact answer needs fewer)
//   - anything else is wrong; some wrong values get a specific message (task.wrongs)

/** Round to n significant figures, halves away from zero. */
export function roundSf(x, n = 3) {
  if (x === 0 || !Number.isFinite(x)) return x;
  const e = Math.floor(Math.log10(Math.abs(x)));
  const f = 10 ** (n - 1 - e);
  const r = Math.round(Math.abs(x) * f + 1e-9) / f;
  return Math.sign(x) * Number(r.toPrecision(12));
}

/** Cut (not round) to n significant figures: used to recognise a truncated answer. */
export function truncSf(x, n = 3) {
  if (x === 0 || !Number.isFinite(x)) return x;
  const e = Math.floor(Math.log10(Math.abs(x)));
  const f = 10 ** (n - 1 - e);
  return Math.sign(x) * Number((Math.floor(Math.abs(x) * f + 1e-9) / f).toPrecision(12));
}

/** Plain decimal text of x to 3 s.f., e.g. 4.27, 0.0127, 11300, 40.0 (never with an exponent). */
export function sf3(x) {
  if (x === 0) return '0';
  const r = roundSf(x, 3);
  const e = Math.floor(Math.log10(Math.abs(r)));
  return r.toFixed(Math.max(0, 2 - e));
}

/** True when x is already exact at 3 s.f. or fewer (12, 0.5, 44.5, −7 …). */
export const isShort = (x) => Math.abs(roundSf(x, 3) - x) <= 1e-9 * Math.max(1, Math.abs(x));

/** Text shown for an expected answer: exact values as they are, others to 3 s.f. */
export function answerText(x, tol = '3sf') {
  if (tol !== '3sf' || isShort(x)) return String(Number(x.toPrecision(12))).replace('-', '−');
  return sf3(x).replace('-', '−');
}

const close = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

// Units that may follow a number. Anything else after the number makes the whole entry unreadable:
// "0.0305/0" or "4.27abc" must not be marked on the part that happens to parse.
const UNIT_WORD = '(?:radians?|degrees?|seconds?|minutes?|months?|litres?|hours?|weeks?|years?|units?|secs?|mins?|days?|hrs?|yrs?|deg|rad|mm|cm|km|kg|ml|m|g|l|s|h)';
const UNIT_POWER = '(?:[²³]|\\^\\s*-?\\d|-[¹²³\\d])?';
const UNIT = `(?:%|°|º|(?:sq(?:uare)?\\s+)?${UNIT_WORD}${UNIT_POWER}(?:\\s*(?:/|·|per\\s)?\\s*${UNIT_WORD}${UNIT_POWER})?)`;
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const EXPONENT = `(?:[eEᴇ]|[×x*]\\s*10\\s*\\^?\\s*)\\(?([-+]?\\d+)\\)?|[×x*]\\s*10(-?[${SUPERSCRIPT}]+)`;
const FRACTION = new RegExp(`^([-+]?\\d+)\\s*/\\s*(\\d+)\\s*(?:${UNIT})?$`, 'i');
const DECIMAL = new RegExp(`^([-+]?)(\\d+\\.?\\d*|\\.\\d+)(?:\\s*(?:${EXPONENT}))?\\s*(?:${UNIT})?$`, 'i');

/**
 * Read a typed number. Accepts 4.27, .5, −3.1, ⁻3.1, 1.2e5, 1.2ᴇ5, 1.2×10^5, 1.2*10^-3, 1.2×10⁵,
 * 3/8 and 12 300, with an optional "x =" in front and an optional unit or % sign behind.
 * The whole text has to be one number: anything left over (as in "0.0305/0") gives null.
 * Returns { value, sf } or null. sf is the number of significant figures written (Infinity for
 * a fraction).
 */
export function parseNumber(text) {
  let t = String(text ?? '').trim().replace(/[−⁻–]/g, '-').replace(/\s+/g, ' ');
  if (!t) return null;
  t = t.replace(/^[a-zA-Zθμσ][\w′']{0,2}\s*[=≈]\s*/, '');      // "x = 1.24"
  t = t.replace(/^([-+]?)\s*[$€£]\s*/, '$1');                  // "$2694.70"
  if (/^[-+]?\d{1,3}(?: \d{3})+(?:\.\d+)?(?:\D|$)/.test(t)) t = t.replace(/(\d) (?=\d{3})/g, '$1');   // "12 300"
  const frac = FRACTION.exec(t);
  if (frac) {
    if (Number(frac[2]) === 0) return null;
    return { value: Number(frac[1]) / Number(frac[2]), sf: Infinity };
  }
  const m = DECIMAL.exec(t);
  if (!m) return null;
  const mantissa = m[2];
  const power = m[3] ?? (m[4] ? m[4].replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUPERSCRIPT.indexOf(c)) : '');
  const value = Number(`${m[1]}${mantissa.startsWith('.') ? '0' : ''}${mantissa}${power ? `e${power}` : ''}`);
  if (!Number.isFinite(value)) return null;
  const digits = mantissa.replace('.', '').replace(/^0+/, '');
  return { value, sf: Math.max(1, digits.length) };
}

/**
 * Compare one typed number with one expected value.
 * Returns { status: 'correct' | 'few-sf' | 'wrong', note? }.
 * note: 'trailing-zero' (0.99 for 0.990), 'truncated', 'sign', 'power-of-ten'.
 */
export function compareNumber(parsed, answer, tol = '3sf') {
  const { value, sf } = parsed;
  if (typeof tol === 'number') {
    return { status: Math.abs(value - answer) <= tol + 1e-12 * Math.max(1, Math.abs(answer)) ? 'correct' : 'wrong' };
  }
  if (close(value, answer)) return { status: 'correct' };
  const r3 = roundSf(answer, 3);
  if (sf >= 3) {
    if (close(roundSf(value, 3), r3)) return { status: 'correct' };
    if (close(value, truncSf(answer, 3)) || close(value, truncSf(answer, sf))) return { status: 'wrong', note: 'truncated' };
  } else {
    if (close(value, r3)) return { status: 'correct', note: 'trailing-zero' };
    if (close(value, roundSf(answer, sf))) return { status: 'few-sf' };
  }
  if (close(roundSf(-value, 3), r3)) return { status: 'wrong', note: 'sign' };
  if (answer !== 0 && value !== 0) {
    const ratio = Math.log10(Math.abs(value / answer));
    if (Math.abs(ratio) > 0.5 && Math.abs(ratio - Math.round(ratio)) < 0.002) return { status: 'wrong', note: 'power-of-ten' };
  }
  return { status: 'wrong' };
}

/** Split one input box into several numbers: "−2.21, 1.24" or "−2.21 and 1.24". */
export function splitList(text) {
  return String(text ?? '').split(/[;,\n]|\s+(?:and|or)\s+/i).map((s) => s.trim()).filter(Boolean);
}

const NOTES = {
  'trailing-zero': 'Right value. On paper keep the final zero so the answer shows 3 significant figures.',
  truncated: 'That looks cut off, not rounded. Look at the next digit before you round.',
  sign: 'Right size, wrong sign.',
  'power-of-ten': 'The digits are right but the size is out by a power of ten.',
};

/**
 * Check a numeric task. `inputs` is an array of strings: one per part when task.parts is set,
 * otherwise a single string that may hold a comma-separated list.
 * Returns { status, message, parts } with status 'correct' | 'few-sf' | 'wrong' | 'invalid'.
 */
export function checkAnswer(task, inputs) {
  const expected = Array.isArray(task.answer) ? task.answer : [task.answer];
  const tol = task.tol ?? '3sf';
  const texts = task.parts ? inputs.map((s) => String(s ?? '').trim()) : splitList(inputs[0]);
  if (!texts.length || texts.every((s) => !s)) return { status: 'invalid', message: 'Type an answer first.', parts: [] };
  const parsed = texts.map(parseNumber);
  if (parsed.some((p) => !p)) {
    return { status: 'invalid', message: 'That is not one number I can read. Type a single value, for example 4.27, 3/8 or 1.2e5; a unit after it is fine.', parts: [] };
  }
  if (parsed.length !== expected.length) {
    const n = expected.length;
    const got = parsed.length;
    const hit = parsed.filter((p) => expected.some((a) => compareNumber(p, a, tol).status === 'correct')).length;
    const lead = got < n ? `This question has more answers than the ${got} you gave` : `You gave ${got} values, which is too many`;
    const trap = (task.wrongs ?? []).find((w) => parsed.some((p) => compareNumber(p, w.value, '3sf').status === 'correct'));
    return { status: 'wrong', message: `${lead}${hit ? ` (${hit} of yours ${hit === 1 ? 'is' : 'are'} right)` : ''}. Separate answers with commas.${trap ? ` ${trap.msg}` : ''}`, parts: [] };
  }
  let pairs = parsed.map((p, i) => [p, expected[i]]);
  if (task.unordered) {
    const want = [...expected].sort((a, b) => a - b);
    pairs = [...parsed].sort((a, b) => a.value - b.value).map((p, i) => [p, want[i]]);
  }
  const parts = pairs.map(([p, a]) => compareNumber(p, a, tol));
  const allCorrect = parts.every((r) => r.status === 'correct');
  const noneWrong = parts.every((r) => r.status !== 'wrong');
  const status = allCorrect ? 'correct' : noneWrong ? 'few-sf' : 'wrong';

  let message;
  if (status === 'correct') {
    const exact = tol !== '3sf' || expected.every(isShort);
    message = exact ? 'Correct.' : 'Correct to 3 significant figures.';
    const note = parts.find((r) => r.note)?.note;
    if (note) message += ` ${NOTES[note]}`;
  } else if (status === 'few-sf') {
    message = 'Too few significant figures. The value is right as far as it goes; give at least 3 s.f.';
  } else {
    const known = (task.wrongs ?? []).find((w) => parsed.some((p) => compareNumber(p, w.value, '3sf').status === 'correct'));
    const note = parts.find((r) => r.note)?.note;
    const which = parts.length > 1 && task.parts
      ? ` Check ${parts.map((r, i) => (r.status === 'wrong' ? task.parts[i] : null)).filter(Boolean).join(' and ')}.`
      : '';
    message = known ? `Not correct. ${known.msg}` : note ? `Not correct. ${NOTES[note]}` : `Not correct.${which}`;
  }
  return { status, message, parts };
}

/** Check a state task against the simulator's state. */
export function checkState(task, state) {
  let ok = false;
  try { ok = !!task.check(state); } catch { ok = false; }
  return { status: ok ? 'correct' : 'wrong', message: ok ? 'Correct: the calculator is set up as asked.' : (task.notYet ?? 'Not yet. Look at the hint, then check again.'), parts: [] };
}

/** The expected answer as text for the "Answer" reveal. */
export function expectedText(task) {
  if (task.answer == null) return '';
  const list = Array.isArray(task.answer) ? task.answer : [task.answer];
  const texts = list.map((a) => answerText(a, task.tol ?? '3sf'));
  if (task.parts) return texts.map((t, i) => `${task.parts[i]} = ${t}`).join(', ');
  return texts.join(', ');
}
