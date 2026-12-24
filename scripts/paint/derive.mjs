// Derives the tube curves in paint-tubes.js from the measurements in data/.
// build-tubes.mjs writes the result; ../test-paint-mix.mjs checks it against published values.
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
export const PaintMix = require('../../paint-mix.js');
const {ratio, mixXyz, spectrumXyz, xyzToLab, deltaE} = PaintMix;
const data = name => new URL('./data/' + name, import.meta.url);
export const BANDS = Array.from({length: 31}, (_, i) => 400 + 10 * i);

export const lchToLab = ([, l, c, h]) => [l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)];
export const mixLab = (tubes, parts) => xyzToLab(mixXyz(tubes, parts));
/* A tube at a given strength. Its scattering is capped at titanium white's, the strongest scatterer there is.
   Where a paint reflects nearly everything, the masstone and tint barely differ and the derived scattering
   runs far above white's; the cap keeps the masstone's K/S and stops yellows and reds from lightening blues. */
const scaled = (tube, factor) => {
  const s = tube.s.map(v => Math.min(1, v * factor));
  return {k: s.map((v, i) => v * tube.k[i] / tube.s[i]), s};
};

// A paint's K and S from its masstone and one tint with a white whose S is 1 by definition.
// share is the paint's part of the tint. Both inputs are K/S curves of opaque samples.
function fromMasstoneAndTint(masstone, tint, share, white) {
  const s = BANDS.map((_, i) => Math.max(1e-4, (1 - share) * (tint[i] - white.k[i]) / (share * (masstone[i] - tint[i]))));
  return {k: s.map((v, i) => v * masstone[i]), s};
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
  const paints = {white: {k: masstones.white.map(ratio), s: BANDS.map(() => 1)}};
  for (const {bands, components} of kimeraSpectra('kimera-tints.json')) {
    const name = Object.keys(components).find(key => key !== 'white');
    const share = components[name] / (components[name] + components.white);
    paints[name] = fromMasstoneAndTint(masstones[name].map(ratio), bands.map(ratio), share, paints.white);
  }
  return paints;
}

/* Revigo oil paints (Geldof, Proaño Gaibor, Kirchner, Ligterink 2018, Heritage Science 6:17; data CC0 at
   github.com/fligt/revigo-spectra). Every mixture was drawn down over black and over white. */
export function revigo() {
  const spectra = {};
  for (const line of fs.readFileSync(data('revigo-spectra.txt'), 'utf8').trim().split('\n').slice(1)) {
    const [name, ...values] = line.split('\t');
    spectra[name] = values.map(value => Number(value) / 100);
  }
  const recipes = {};
  for (const line of fs.readFileSync(data('revigo-mixtures.txt'), 'utf8').trim().split('\n')) {
    const [id, recipe] = line.split('\t');
    const [names, amounts] = recipe.split('|');
    recipes[id] = Object.fromEntries(names.split('-').map((name, i) => [name, Number(amounts.split('-')[i]) / 100]));
  }
  // Reflectance of a layer too thick to see through, from one layer over two known backgrounds.
  const opaque = id => BANDS.map((_, i) => {
    const overBlack = spectra[id + '_ob'][i], black = spectra[id + '_b'][i];
    const overWhite = spectra[id + '_ow'][i], white = spectra[id + '_w'][i];
    if (overWhite - overBlack < 0.004) return (overBlack + overWhite) / 2; // already opaque
    const a = ((1 + overBlack * black) / (overBlack - black) - (1 + overWhite * white) / (overWhite - white)) /
      ((overBlack + black) / (overBlack - black) - (overWhite + white) / (overWhite - white));
    return a > 1 ? a - Math.sqrt(a * a - 1) : (overBlack + overWhite) / 2; // noise can push a just under 1
  });
  const white = {k: opaque('07A').map(ratio), s: BANDS.map(() => 1)};
  // Masstone A and the roughly 10 % tint B characterise a pigment; the roughly 50 % tint C is not used.
  const pigment = series => {
    const name = Object.keys(recipes[series + 'A'])[0];
    return {name, ...fromMasstoneAndTint(opaque(series + 'A').map(ratio), opaque(series + 'B').map(ratio), recipes[series + 'B'][name], white)};
  };
  return {recipes, opaque, white, pigment};
}

// How far the model lands from each measured step of a published tint ladder.
export function ladder(tube, white, rows) {
  return rows.map(row => {
    const share = row[0] / 100;
    const lab = mixLab([tube, white], [share, 1 - share]);
    return {percent: row[0], lab, error: deltaE(lab, lchToLab(row))};
  });
}

// One number per tube: how concentrated it is next to the white, set from a single ladder step.
function strength(tube, white, row) {
  const error = exponent => ladder(scaled(tube, 2 ** exponent), white, [row])[0].error;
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

export function buildTubes() {
  const kimera = kimeraPaints();
  const white = kimera.white;
  const round = values => values.map(value => Number(value.toPrecision(4)));
  return TUBES.map(spec => {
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
