// Paint mixer: the Kubelka-Munk model and the recipe solver, checked against published measurements.
// Run: node --test scripts/test-paint-mix.mjs   (set PAINT_REPORT=1 to print every error)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {PaintMix, TUBES, STRENGTH_STEP, published, ladder, revigo, mixLab} from './paint/derive.mjs';
import {source} from './paint/build-tubes.mjs';

const require = createRequire(import.meta.url);
const tubes = require('../paint-tubes.js');
const tube = id => tubes.find(item => item.id === id);
const {deltaE, solve, srgbToLab, xyzToSrgb, mixXyz, describe, TOUCH} = PaintMix;
const report = (...lines) => { if (process.env.PAINT_REPORT) console.log(lines.join('\n')); };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const hue = lab => (Math.atan2(lab[2], lab[1]) * 180 / Math.PI + 360) % 360;
const chroma = lab => Math.hypot(lab[1], lab[2]);

test('paint-tubes.js is what the build script generates', () => {
  assert.equal(fs.readFileSync(new URL('../paint-tubes.js', import.meta.url), 'utf8'), source());
});

test('CIEDE2000 matches the published test pairs (Sharma, Wu, Dalal 2005)', () => {
  const pairs = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0000],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, expected] of pairs) assert.ok(Math.abs(deltaE(a, b) - expected) < 0.0002, `${deltaE(a, b)} vs ${expected}`);
});

/* Golden Matte Fluid Acrylics tinted with titanium white (Okumura 2005, Table A-IIb): another brand of the
   same pigments. One step of each ladder set the tube's strength; the other steps are held out here. */
test('tints with white land near the published Golden tints', () => {
  const white = tube('white');
  const lines = [], tints = [], masstones = [];
  for (const spec of TUBES.filter(item => item.golden && !item.blend)) {
    const steps = ladder(tube(spec.id), white, published[spec.golden]).filter(step => Math.round(step.percent / 10) * 10 !== STRENGTH_STEP);
    for (const step of steps) (step.percent === 100 ? masstones : tints).push(step.error);
    lines.push(`  ${spec.name.padEnd(17)} ${steps.map(step => `${step.percent.toFixed(0)}%: ${step.error.toFixed(1)}`).join('  ')}`);
  }
  report('held-out Golden tint steps, CIEDE2000:', ...lines,
    `  tints: n ${tints.length}, mean ${mean(tints).toFixed(2)}, worst ${Math.max(...tints).toFixed(2)}`,
    `  masstones: n ${masstones.length}, mean ${mean(masstones).toFixed(2)}, worst ${Math.max(...masstones).toFixed(2)}`);
  assert.ok(mean(tints) < 3.5 && Math.max(...tints) < 6, 'tints');
  assert.ok(mean(masstones) < 5 && Math.max(...masstones) < 12, 'masstones');
});

test('the blended earth colours follow their published ladders', () => {
  const lines = [], all = [];
  for (const spec of TUBES.filter(item => item.blend)) {
    const steps = ladder(tube(spec.id), tube('white'), published[spec.golden]);
    all.push(...steps.map(step => step.error));
    lines.push(`  ${spec.name.padEnd(17)} ${steps.map(step => `${step.percent.toFixed(0)}%: ${step.error.toFixed(1)}`).join('  ')}`);
  }
  report('earth blends against the ladders they were fitted to, CIEDE2000:', ...lines, `  mean ${mean(all).toFixed(2)}, worst ${Math.max(...all).toFixed(2)}`);
  assert.ok(mean(all) < 3 && Math.max(...all) < 6);
});

/* Revigo oil paints (Geldof et al. 2018): each pigment is characterised from its masstone and a 10 % tint,
   then the model predicts the 50 % tint, which was measured but not used. */
test('the mixing law predicts held-out measured mixtures', () => {
  const {recipes, opaque, white, pigment} = revigo();
  const errors = [], lines = [];
  for (const series of ['01', '02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '14']) {
    const paint = pigment(series);
    const share = recipes[series + 'C'][paint.name];
    const error = deltaE(mixLab([paint, white], [share, 1 - share]), PaintMix.xyzToLab(PaintMix.spectrumXyz(opaque(series + 'C'))));
    errors.push(error);
    lines.push(`  ${paint.name.padEnd(17)} ${error.toFixed(1)}`);
  }
  const sorted = errors.slice().sort((a, b) => a - b);
  const median = (sorted[5] + sorted[6]) / 2;
  report('Revigo held-out 50 % tints, CIEDE2000:', ...lines, `  median ${median.toFixed(2)}, mean ${mean(errors).toFixed(2)}, worst ${sorted.at(-1).toFixed(2)}`);
  // The two worst are a translucent lake and Prussian blue, whose masstones are close to black.
  assert.ok(median < 3 && mean(errors) < 4.5 && sorted.at(-1) < 12);
});

test('blue and yellow make green, which averaging RGB does not', () => {
  for (const [blue, yellow, parts] of [['phthalo-blue', 'lemon', [1, 1]], ['ultramarine', 'lemon', [1, 1]], ['phthalo-blue', 'ochre', [1, 4]]]) {
    const lab = mixLab([tube(blue), tube(yellow)], parts);
    assert.ok(hue(lab) > 105 && hue(lab) < 200 && chroma(lab) > 15, `${blue} + ${yellow}: hue ${hue(lab).toFixed(0)}, chroma ${chroma(lab).toFixed(0)}`);
  }
  // The same two tubes averaged as RGB give a dull yellow-brown, not a green.
  const rgb = id => xyzToSrgb(mixXyz([tube(id)], [1]));
  const average = srgbToLab(rgb('phthalo-blue').map((value, i) => (value + rgb('lemon')[i]) / 2));
  assert.ok(hue(average) < 100, `RGB average hue ${hue(average).toFixed(0)}`);
});

test('strong pigments count for more than weak ones', () => {
  const equal = mixLab([tube('phthalo-blue'), tube('ochre')], [1, 1]);
  const near = id => deltaE(equal, mixLab([tube(id)], [1]));
  assert.ok(near('phthalo-blue') < near('ochre'), 'equal parts stay closer to phthalo');
  const recipe = solve(mixLab([tube('phthalo-blue'), tube('ochre')], [1, 6]), tubes.filter(item => item.on));
  const parts = id => recipe.parts.find(part => part.tube.id === id)?.parts || 0;
  assert.ok(parts('ochre') >= 4 * parts('phthalo-blue'), JSON.stringify(recipe.parts.map(part => [part.tube.id, part.parts])));
});

test('recipes are whole parts of at most four tubes and recover known mixtures', () => {
  const starter = tubes.filter(item => item.on);
  const known = [
    [['white', 'ultramarine', 'sienna'], [4, 2, 1]],
    [['white', 'ochre'], [3, 1]],
    [['lemon', 'red'], [3, 1]],
    [['white', 'phthalo-blue', 'umber'], [8, 1, 2]],
    [['ochre', 'sienna', 'ultramarine', 'white'], [2, 1, 1, 5]],
  ];
  for (const [ids, amounts] of known) {
    const recipe = solve(mixLab(ids.map(tube), amounts), starter);
    assert.ok(recipe.error <= 1.5, `${ids}: ${recipe.error}`);
    assert.ok(recipe.parts.length <= Math.min(4, ids.length), `${ids}: no more tubes than the mixture had`);
    for (const {parts} of recipe.parts) assert.ok(parts === TOUCH || (Number.isInteger(parts) && parts >= 1 && parts <= 12));
  }
  const example = solve(mixLab(['white', 'ultramarine', 'sienna'].map(tube), [4, 2, 1]), starter);
  assert.deepEqual(example.parts.map(part => [part.tube.name, part.parts]), [['titanium white', 4], ['ultramarine', 2], ['burnt sienna', 1]]);
});

test('the simpler recipe wins when the difference is hard to see', () => {
  const starter = tubes.filter(item => item.on);
  // A tube straight from itself, with a trace of something else that nobody would see.
  const recipe = solve(mixLab([tube('ochre'), tube('sienna')], [100, 1]), starter);
  assert.deepEqual(recipe.parts.map(part => part.tube.id), ['ochre']);
  assert.ok(recipe.error > 0.2 && recipe.error <= 1);
});

test('colours the tubes cannot reach are reported as such', () => {
  const starter = tubes.filter(item => item.on);
  const neon = srgbToLab([0, 255, 0]);
  const recipe = solve(neon, starter);
  assert.equal(describe(neon, recipe.lab).level, 'far');
  assert.ok(describe(neon, recipe.lab).words.includes('duller'));
  const shadow = srgbToLab([8, 8, 10]);
  assert.deepEqual(describe(shadow, solve(shadow, starter).lab), {level: 'far', words: ['lighter']});
  const reachable = mixLab([tube('white'), tube('red')], [5, 1]);
  assert.deepEqual(describe(reachable, solve(reachable, starter).lab), {level: 'close', words: []});
  // A turn of hue is named by the neighbour it moves towards.
  const at = hue => [50, 40 * Math.cos(hue * Math.PI / 180), 40 * Math.sin(hue * Math.PI / 180)];
  const turned = (hue, by) => describe(at(hue), at(hue + by)).words;
  assert.deepEqual([turned(45, -8), turned(45, 8), turned(120, 8), turned(200, 8), turned(300, 8), turned(300, -8)],
    [['redder'], ['yellower'], ['greener'], ['bluer'], ['redder'], ['bluer']]);
  assert.equal(solve(neon, []), null);
  // With one tube the answer is that tube, however far off.
  assert.deepEqual(solve(neon, [tube('black')]).parts.map(part => [part.tube.id, part.parts]), [['black', 1]]);
});
