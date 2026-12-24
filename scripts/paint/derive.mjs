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
export const mixLab = (tubes, parts) => xyzToLab(mixXyz(tubes, parts));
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
export function ladder(tube, white, rows) {
  return rows.map(row => {
    const share = row[0] / 100;
    const lab = mixLab([tube, white], [share, 1 - share]);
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

// An earth colour as a blend of measured absorptions with its own, lower scattering. Fitted to the whole ladder.
function earth(parts, white, rows) {
  const build = weights => ({
    k: BANDS.map((_, i) => parts.reduce((sum, part, j) => sum + weights[j] * part.k[i], 0)),
    s: BANDS.map((_, i) => weights[parts.length] * parts.reduce((sum, part, j) => sum + weights[j] * part.s[i], 0)),
  });
  const cost = weights => ladder(build(weights), white, rows).reduce((sum, step) => sum + step.error ** 2, 0);
  let weights = [...parts.map(() => 0.3), 1], best = cost(weights);
  for (let step = 0.5; step > 1e-4;) {
    let improved = false;
    for (let j = 0; j < weights.length; j++) for (const direction of [step, -step]) {
      const trial = weights.slice();
      trial[j] *= Math.exp(direction);
      const value = cost(trial);
      if (value < best) { weights = trial; best = value; improved = true; }
    }
    if (!improved) step /= 2;
  }
  return {tube: build(weights), weights};
}

/* The tubes on the page. `measured` names the Kimera paint the curves come from, `golden` the published
   Golden ladder that sets the strength. `on` marks the default starter set. */
export const TUBES = [
  {id: 'white', name: 'titanium white', pigment: 'PW6', measured: 'white', on: true},
  {id: 'lemon', name: 'lemon yellow', pigment: 'PY151', measured: 'cold yellow', golden: 'Hansa Yellow Opaque', on: true},
  {id: 'deep-yellow', name: 'deep yellow', pigment: 'PY83', measured: 'warm yellow', golden: 'Diarylide Yellow'},
  {id: 'ochre', name: 'yellow ochre', pigment: 'PY42', measured: 'yellow oxide', golden: 'Yellow Ochre', on: true},
  {id: 'red', name: 'naphthol red', pigment: 'PR170', measured: 'red', golden: 'Naphthol Red Medium', on: true},
  // Not on the page: Okumura's measured mixtures use this red. The curve is the naphthol's, the strength Pyrrole Red's.
  {id: 'pyrrole-red', name: 'pyrrole red', pigment: 'PR254', measured: 'red', golden: 'Pyrrole Red', test: true},
  {id: 'red-oxide', name: 'red oxide', pigment: 'PR101', measured: 'red oxide', golden: 'Red Oxide'},
  {id: 'magenta', name: 'magenta', pigment: 'PR122', measured: 'magenta', golden: 'Quinacridone Magenta', on: true},
  {id: 'purple', name: 'dioxazine purple', pigment: 'PV23', measured: 'violet', golden: 'Dioxazine Purple'},
  {id: 'ultramarine', name: 'ultramarine', pigment: 'PB29', revigo: '11', golden: 'Ultramarine Blue', on: true},
  {id: 'phthalo-blue', name: 'phthalo blue', pigment: 'PB15:4', measured: 'blue green shade', golden: 'Phthalo Blue (Green Shade)', on: true},
  {id: 'phthalo-green', name: 'phthalo green', pigment: 'PG7', measured: 'green', golden: 'Phthalo Green (Blue Shade)'},
  {id: 'sienna', name: 'burnt sienna', pigment: 'PBr7', blend: ['red oxide', 'yellow oxide', 'black'], golden: 'Burnt Sienna', on: true},
  {id: 'umber', name: 'burnt umber', pigment: 'PBr7', blend: ['red oxide', 'yellow oxide', 'black'], golden: 'Burnt Umber', on: true},
  {id: 'black', name: 'black', pigment: 'PBk7', measured: 'black', golden: 'Carbon Black', on: true},
];

// The ladder step that sets a tube's strength; every other step is left for the tests.
export const STRENGTH_STEP = 40;
export const published = JSON.parse(fs.readFileSync(data('okumura-2005-tints.json'), 'utf8')).paints;
export const mixtures = JSON.parse(fs.readFileSync(data('okumura-2005-mixtures.json'), 'utf8')).mixtures;

// The tubes for the page; with everything set, the test-only paints as well.
export function buildTubes({everything = false} = {}) {
  const kimera = kimeraPaints();
  const white = kimera.white;
  const round = values => values.map(value => Number(value.toPrecision(4)));
  return TUBES.filter(spec => everything || !spec.test).map(spec => {
    const rows = published[spec.golden];
    let tube;
    if (spec.id === 'white') tube = white;
    else if (spec.blend) tube = scaled(earth(spec.blend.map(name => kimera[name]), white, rows).tube, 1);
    else {
      const raw = spec.measured ? kimera[spec.measured] : revigo().pigment(spec.revigo);
      tube = scaled(raw, strength(raw, white, rows.find(row => Math.round(row[0] / 10) * 10 === STRENGTH_STEP)));
    }
    return {id: spec.id, name: spec.name, on: Boolean(spec.on), k: round(tube.k), s: round(tube.s)};
  });
}
