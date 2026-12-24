// Derives the tube curves in paint-tubes.js from the measurements in data/.
// build-tubes.mjs writes the result; ../test-paint-mix.mjs checks it against published values.
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
export const PaintMix = require('../../paint-mix.js');
const {ratio, reflectance, surface, interior, mixXyz, spectrumXyz, xyzToLab, deltaE} = PaintMix;
const data = name => new URL('./data/' + name, import.meta.url);
export const BANDS = Array.from({length: 31}, (_, i) => 400 + 10 * i);

export const lchToLab = ([, l, c, h]) => [l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)];
/* Two surfaces. MATTE is Golden Matte Fluid Acrylic as Okumura drew it down (his K1 and K2): every curve is
   derived and checked against it. SATIN is the page's surface, set in paint-mix.js. */
export const MATTE = [0.03, 0.6];
export const SATIN = PaintMix.SURFACE;
export const mixLab = (tubes, parts, surface = SATIN) => xyzToLab(mixXyz(tubes, parts, ...surface));
// A tube at a given strength: more or less pigment for the same white. The masstone does not change.
const scaled = (tube, factor) => ({k: tube.k.map(v => v * factor), s: tube.s.map(v => v * factor)});

/* Every instrument sees some light bounce off the paint's surface, so no reading goes below a floor.
   The surface share for a set of readings is taken as nine tenths of its lowest one (Okumura starts from
   the lowest reading for the same reason: more would make the darkest paint reflect less than nothing).
   The share turned back inside the paint is Okumura's 0.6. */
const surfaceOf = lowest => [0.9 * lowest, 0.6];
// K/S inside the layer from a measured reflectance.
const inside = (r, [k1, k2]) => ratio(Math.max(1e-4, interior(r, k1, k2)));

/* A paint's K and S from its masstone and one tint with a white whose S is 1 by definition.
   All three inputs are measured reflectances of opaque samples; share is the paint's part of the tint.
   The two samples only fix the scattering where they tell three things apart: the tint from the white by
   more than BRIGHT of reflectance, and the masstone from the tint by more than DARK. Where a paint reflects
   nearly everything, or the tint is as dark as the masstone, the ratio that gives S is noise over noise and
   comes out too high. There S is carried over from the nearest wavelengths where it is known, and K is taken
   from the sample that still says something: the masstone in the bright bands, the tint in the dark ones. */
const BRIGHT = 0.1, DARK = 0.03;
function fromMasstoneAndTint(masstone, tint, share, white, constants) {
  const am = masstone.map(r => inside(r, constants)), ax = tint.map(r => inside(r, constants)), kw = white.map(r => inside(r, constants));
  const bright = BANDS.map((_, i) => white[i] - tint[i] <= BRIGHT);
  const told = BANDS.map((_, i) => !bright[i] && tint[i] - masstone[i] > DARK && am[i] > ax[i] && ax[i] > kw[i]);
  const raw = BANDS.map((_, i) => (1 - share) * (ax[i] - kw[i]) / (share * (am[i] - ax[i])));
  const known = BANDS.map((_, i) => i).filter(i => told[i]);
  if (!known.length) throw new Error('no band tells this paint\'s scattering');
  const s = BANDS.map((_, i) => {
    if (told[i]) return raw[i];
    const before = known.filter(j => j < i).pop(), after = known.find(j => j > i);
    if (before === undefined) return raw[after];
    if (after === undefined) return raw[before];
    return Math.exp(Math.log(raw[before]) + (Math.log(raw[after]) - Math.log(raw[before])) * (i - before) / (after - before));
  });
  const k = s.map((v, i) => Math.max(1e-6, told[i] || bright[i] ? am[i] * v : (ax[i] * (share * v + 1 - share) - (1 - share) * kw[i]) / share));
  return {k, s};
}

/* Kimera Kolors acrylics, measured by Michał Iwanicki (github.com/miciwan/PaintMixing, MIT).
   Three readings per patch, about 2.3 nm apart; each band is the mean of the readings within 5 nm. */
function kimeraSpectra(file) {
  const rows = JSON.parse(fs.readFileSync(data(file), 'utf8'));
  const wavelengths = rows.find(row => row.type === 'wavelengths').values;
  const groups = {};
  for (const row of rows) if (row.reflectance) (groups[row.name] ||= {readings: [], components: row.components}).readings.push(row.reflectance);
  return Object.entries(groups).map(([name, {readings, components}]) => {
    const mean = wavelengths.map((_, i) => readings.reduce((sum, reading) => sum + reading[i], 0) / readings.length / 100);
    const bands = BANDS.map(centre => {
      const near = mean.filter((_, i) => Math.abs(wavelengths[i] - centre) <= 5);
      return near.reduce((a, b) => a + b, 0) / near.length;
    });
    return {name, bands, components};
  });
}

export function kimeraPaints() {
  const masstones = Object.fromEntries(kimeraSpectra('kimera-masstone.json').map(({name, bands}) => [name, bands]));
  const tints = kimeraSpectra('kimera-tints.json');
  const constants = surfaceOf(Math.min(...Object.values(masstones).flat(), ...tints.flatMap(tint => tint.bands)));
  const paints = {white: {k: masstones.white.map(r => inside(r, constants)), s: BANDS.map(() => 1)}};
  for (const {bands, components} of tints) {
    const name = Object.keys(components).find(key => key !== 'white');
    const share = components[name] / (components[name] + components.white);
    paints[name] = fromMasstoneAndTint(masstones[name], bands, share, masstones.white, constants);
  }
  return paints;
}

/* Revigo oil paints (Geldof, Proaño Gaibor, Kirchner, Ligterink 2018, Heritage Science 6:17; data CC0 at
   github.com/fligt/revigo-spectra). Every mixture was drawn down over black and over white. */
export function revigo() {
  const spectra = {};
  for (const line of fs.readFileSync(data('revigo-spectra.txt'), 'utf8').trim().split('\n').slice(1)) {
    const [name, ...values] = line.split('\t');
    spectra[name] = values.slice(0, BANDS.length).map(value => Number(value) / 100);
  }
  const recipes = {};
  for (const line of fs.readFileSync(data('revigo-mixtures.txt'), 'utf8').trim().split('\n')) {
    const [id, recipe] = line.split('\t');
    const [names, amounts] = recipe.split('|');
    recipes[id] = Object.fromEntries(names.split('-').map((name, i) => [name, Number(amounts.split('-')[i]) / 100]));
  }
  const constants = surfaceOf(Math.min(...Object.values(spectra).flat().filter(value => value > 0)));
  const within = r => Math.max(1e-4, interior(r, ...constants));
  // Reflectance of a layer too thick to see through, from one layer over two known backgrounds,
  // worked inside the paint and brought back out through its surface.
  const opaque = id => BANDS.map((_, i) => {
    const overBlack = within(spectra[id + '_ob'][i]), black = within(spectra[id + '_b'][i]);
    const overWhite = within(spectra[id + '_ow'][i]), white = within(spectra[id + '_w'][i]);
    let inner = (overBlack + overWhite) / 2; // already opaque
    if (overWhite - overBlack >= 0.004) {
      const a = ((1 + overBlack * black) / (overBlack - black) - (1 + overWhite * white) / (overWhite - white)) /
        ((overBlack + black) / (overBlack - black) - (overWhite + white) / (overWhite - white));
      if (a > 1) inner = a - Math.sqrt(a * a - 1); // noise can push a just under 1
    }
    return surface(inner, ...constants);
  });
  const whiteCurve = opaque('07A');
  const white = {k: whiteCurve.map(r => inside(r, constants)), s: BANDS.map(() => 1)};
  // Masstone A and the roughly 10 % tint B characterise a pigment; the roughly 50 % tint C is not used.
  const pigment = series => {
    const name = Object.keys(recipes[series + 'A'])[0];
    return {name, ...fromMasstoneAndTint(opaque(series + 'A'), opaque(series + 'B'), recipes[series + 'B'][name], whiteCurve, constants)};
  };
  // Colour of a mixture as this instrument would read it.
  const lab = (tubes, parts) => xyzToLab(spectrumXyz(BANDS.map((_, i) => {
    let k = 0, s = 0;
    tubes.forEach((tube, t) => { k += parts[t] * tube.k[i]; s += parts[t] * tube.s[i]; });
    return surface(reflectance(k, s), ...constants);
  })));
  /* Bone black has no masstone in the set. Two of its tints with zinc white give two equations per band,
     c K - c a S = (1 - c)(a - Kw), for its K and S; a is the tint's K/S and c the black's share. */
  const black = (first = '07D', second = '07F') => {
    const tints = [first, second].map(id => ({a: opaque(id).map(r => inside(r, constants)), c: recipes[id].BoneBlack}));
    const k = [], s = [];
    BANDS.forEach((_, i) => {
      const [p, q] = tints.map(({a, c}) => [c, -c * a[i], (1 - c) * (a[i] - white.k[i])]);
      const det = p[0] * q[1] - p[1] * q[0];
      s.push(Math.max(1e-4, (p[0] * q[2] - p[2] * q[0]) / det));
      k.push(Math.max(1e-6, (p[2] * q[1] - p[1] * q[2]) / det));
    });
    return {name: 'BoneBlack', k, s};
  };
  return {recipes, opaque, white, pigment, black, lab};
}

// How far the model lands from each measured step of a published tint ladder.
export function ladder(tube, white, rows, surface = MATTE) {
  return rows.map(row => {
    const share = row[0] / 100;
    const lab = mixLab([tube, white], [share, 1 - share], surface);
    return {percent: row[0], lab, error: deltaE(lab, lchToLab(row))};
  });
}

/* One number per tube: how concentrated it is next to the white, set from a single ladder step.
   Depth is how far a tint sits from white. Matching it sets how much pigment the tube holds without
   letting a difference in hue between the measured paint and the published one pull the strength. */
function strength(tube, white, row) {
  const depth = lab => Math.hypot(100 - lab[0], lab[1], lab[2]);
  const error = exponent => Math.abs(depth(ladder(scaled(tube, 2 ** exponent), white, [row])[0].lab) - depth(lchToLab(row)));
  let best = 0;
  for (let step = 1; step > 1e-4; step /= 2) {
    for (const candidate of [best - step, best + step]) if (error(candidate) < error(best)) best = candidate;
    // A second pass at the same step keeps walking while it still helps.
    for (let moved = true; moved;) {
      moved = false;
      for (const candidate of [best - step, best + step]) if (error(candidate) < error(best)) { best = candidate; moved = true; }
    }
  }
  return 2 ** best;
}

/* The measured pigments. `measured` names the Kimera paint the curves come from, `revigo` the Revigo series,
   `golden` the published Golden ladder of the same pigment that sets the strength against white.
   PY151 stands in for the arylide yellows and takes its strength from Golden's PY74. The measured red is a
   naphthol, PR170, whose masstone sits 2 units from Golden's Pyrrole Red and 6 from its naphthol, so it takes
   Pyrrole Red's strength. The orange has no ladder: it keeps its measured strength, scaled as the middle
   one of the other Kimera paints is. */
export const PIGMENTS = [
  {id: 'PW6', measured: 'white'},
  {id: 'PY151', measured: 'cold yellow', golden: 'Hansa Yellow Opaque'},
  {id: 'PY83', measured: 'warm yellow', golden: 'Diarylide Yellow'},
  {id: 'PY42', measured: 'yellow oxide', golden: 'Yellow Ochre'},
  {id: 'PO34', measured: 'orange'},
  {id: 'PR170', measured: 'red', golden: 'Pyrrole Red'},
  {id: 'PR101', measured: 'red oxide', golden: 'Red Oxide'},
  {id: 'PR122', measured: 'magenta', golden: 'Quinacridone Magenta'},
  {id: 'PV23', measured: 'violet', golden: 'Dioxazine Purple'},
  {id: 'PB29', revigo: '11', golden: 'Ultramarine Blue'},
  {id: 'PB15', measured: 'blue green shade', golden: 'Phthalo Blue (Green Shade)'},
  {id: 'PG7', measured: 'green', golden: 'Phthalo Green (Blue Shade)'},
  {id: 'PBk7', measured: 'black', golden: 'Carbon Black'},
];

// The ladder step that sets a pigment's strength; every other step is left for the tests.
export const STRENGTH_STEP = 40;
const okumura = JSON.parse(fs.readFileSync(data('okumura-2005-tints.json'), 'utf8'));
export const published = okumura.paints;      // unvarnished, matte
export const varnished = okumura.varnished;   // the same drawdowns under a gloss varnish
export const mixtures = JSON.parse(fs.readFileSync(data('okumura-2005-mixtures.json'), 'utf8')).mixtures;
export const amsterdam = JSON.parse(fs.readFileSync(data('amsterdam-standard.json'), 'utf8'));

let pigments;
// Curves per part of paint for each measured pigment, keyed by pigment code.
export function buildPigments() {
  if (pigments) return pigments;
  const kimera = kimeraPaints();
  const white = kimera.white;
  const built = {PW6: white}, factors = [];
  for (const spec of PIGMENTS.filter(item => item.golden)) {
    const raw = spec.measured ? kimera[spec.measured] : revigo().pigment(spec.revigo);
    const factor = strength(raw, white, published[spec.golden].find(row => Math.round(row[0] / 10) * 10 === STRENGTH_STEP));
    if (spec.measured) factors.push(factor);
    built[spec.id] = scaled(raw, factor);
  }
  const middle = factors.sort((a, b) => a - b)[factors.length >> 1];
  for (const spec of PIGMENTS.filter(item => !item.golden && item.id !== 'PW6')) built[spec.id] = scaled(kimera[spec.measured], middle);
  return pigments = built;
}

/* How each Amsterdam tube on the page is built from the measured pigments. A tube of one pigment is that
   pigment. A tube of several is a blend of them whose proportions Royal Talens does not publish: they are
   set so the blend comes nearest to Royal Talens's own swatch colour, with lightness at half weight. A
   swatch of a dark transparent paint shows it spread thin, so a blend without white of its own is compared
   at whichever thinning with white comes nearest. `for` lists every pigment that is not measured and the
   measured one that stands in for it. */
export const RECIPES = {
  105: {mix: ['PW6']},
  223: {mix: ['PW6', 'PY151', 'PY42'], for: {PBr24: 'PY42', PY154: 'PY151'}},
  224: {mix: ['PW6', 'PY42', 'PO34'], for: {PBr24: 'PY42', PO73: 'PO34'}},
  227: {mix: ['PY42']},
  267: {mix: ['PY151'], for: {PY3: 'PY151'}},
  269: {mix: ['PY151', 'PY83'], for: {PY74: 'PY151 and PY83'}},
  270: {mix: ['PY151', 'PO34'], for: {PY74: 'PY151'}},
  275: {mix: ['PY151'], for: {PY3: 'PY151', PY74: 'PY151'}},
  276: {mix: ['PO34', 'PY151'], for: {PY74: 'PY151'}},
  311: {mix: ['PO34', 'PY151'], for: {PY74: 'PY151'}},
  315: {mix: ['PR170'], for: {PR254: 'PR170'}},
  318: {mix: ['PR170', 'PR122'], for: {PR23: 'PR122', PR254: 'PR170'}},
  369: {mix: ['PR122'], for: {PV19: 'PR122'}},
  409: {mix: ['PR101', 'PBk7'], for: {PBk11: 'PBk7'}},
  411: {mix: ['PR101']},
  504: {mix: ['PB29']},
  522: {mix: ['PW6', 'PB15', 'PG7']},
  564: {mix: ['PW6', 'PB15', 'PG7']},
  567: {mix: ['PR122', 'PV23'], for: {PV19: 'PR122'}},
  568: {mix: ['PV23', 'PR122'], for: {PV19: 'PR122'}},
  570: {mix: ['PB15']},
  572: {mix: ['PW6', 'PB15']},
  617: {mix: ['PY151', 'PG7'], for: {PY74: 'PY151'}},
  618: {mix: ['PY151', 'PG7'], for: {PY74: 'PY151'}},
  619: {mix: ['PY151', 'PG7'], for: {PY74: 'PY151'}},
  623: {mix: ['PY42', 'PG7', 'PR101']},
  675: {mix: ['PG7']},
  702: {mix: ['PBk7']},
  735: {mix: ['PBk7'], for: {PBk11: 'PBk7'}},
};
// The set the page starts with: Royal Talens's general selection of 12.
export const DEFAULT_SET = '12';

const hexToLab = hex => PaintMix.srgbToLab([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
const blend = (parts, weights) => {
  const total = weights.reduce((a, b) => a + b, 0);
  const sum = key => BANDS.map((_, i) => parts.reduce((value, part, j) => value + weights[j] / total * part[key][i], 0));
  return {k: sum('k'), s: sum('s')};
};
// Proportions of a blend that comes nearest to a swatch colour. The first weight stays 1.
function proportions(parts, swatch, white) {
  const thinnings = white ? [0, 0.25, 0.5, 1, 2, 4, 8, 16] : [0];
  const cost = weights => { const tube = blend(parts, weights); return Math.min(...thinnings.map(amount => deltaE(mixLab([tube, white || tube], [1, amount]), swatch, 2))); };
  let weights = parts.map(() => 1), best = cost(weights);
  for (let step = 2; step > 1e-3;) {
    let improved = false;
    for (let j = 1; j < weights.length; j++) for (const direction of [step, -step]) {
      const trial = weights.slice();
      trial[j] = Math.min(1e4, Math.max(1e-4, trial[j] * Math.exp(direction)));
      const value = cost(trial);
      if (value < best) { weights = trial; best = value; improved = true; }
    }
    if (!improved) step /= 2;
  }
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map(weight => weight / total);
}

// The tubes for the page, in Royal Talens's order.
export function buildTubes() {
  const base = buildPigments();
  const round = values => values.map(value => Number(value.toPrecision(4)));
  return amsterdam.tubes.map(([number, name, codes, , hex]) => {
    const recipe = RECIPES[number];
    const parts = recipe.mix.map(id => base[id]);
    const shares = parts.length > 1 ? proportions(parts, hexToLab(hex), recipe.mix.includes('PW6') ? null : base.PW6) : [1];
    const tube = blend(parts, shares);
    const standIns = Object.keys(recipe.for || {});
    return {
      id: String(number), name: name.toLowerCase(), pigments: codes,
      // measured: every pigment in the tube is measured. part: some are. nearest: none is.
      match: !standIns.length ? 'measured' : standIns.length < codes.split('/').length ? 'part' : 'nearest',
      made: recipe.mix.map((id, i) => `${id} ${Math.round(100 * shares[i])}%`).join(', '),
      sets: Object.keys(amsterdam.sets).filter(set => amsterdam.sets[set].tubes.includes(number)).map(Number),
      on: amsterdam.sets[DEFAULT_SET].tubes.includes(number),
      k: round(tube.k), s: round(tube.s),
    };
  });
}
