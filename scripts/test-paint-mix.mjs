// Paint mixer: the Kubelka-Munk model and the recipe solver, checked against published measurements.
// Run: node --test scripts/test-paint-mix.mjs   (set PAINT_REPORT=1 to print every error)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {PaintMix, PIGMENTS, RECIPES, DEFAULT_SET, STRENGTH_STEP, MATTE, SATIN, published, varnished, mixtures, amsterdam, buildPigments, ladder, revigo, mixLab} from './paint/derive.mjs';
import {source} from './paint/build-tubes.mjs';

const require = createRequire(import.meta.url);
const tubes = require('../paint-tubes.js');
const tube = id => tubes.find(item => item.id === String(id));
const pigments = buildPigments();
const {deltaE, solve, srgbToLab, xyzToSrgb, mixXyz, describe, TOUCH} = PaintMix;
const report = (...lines) => { if (process.env.PAINT_REPORT) console.log(lines.join('\n')); };
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const median = values => { const sorted = values.slice().sort((a, b) => a - b), half = sorted.length >> 1; return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2; };
const summary = values => `n ${values.length}, mean ${mean(values).toFixed(2)}, worst ${Math.max(...values).toFixed(2)}`;
const hue = lab => (Math.atan2(lab[2], lab[1]) * 180 / Math.PI + 360) % 360;
const chroma = lab => Math.hypot(lab[1], lab[2]);
const starter = tubes.filter(item => item.on);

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

/* The tube list is Royal Talens's: nothing in it may differ from the copied table, and no pigment code may
   appear that Royal Talens does not print for that tube or that was not measured. */
test('every tube carries Royal Talens\'s number, name and pigments', () => {
  const measured = PIGMENTS.map(item => item.id);
  assert.equal(tubes.length, amsterdam.tubes.length);
  for (const [number, name, codes] of amsterdam.tubes) {
    const item = tube(number), recipe = RECIPES[number];
    assert.equal(item.name, name.toLowerCase());
    assert.equal(item.pigments, codes);
    const official = codes.split('/');
    assert.ok(official.every(code => /^P(W|Y|O|R|V|B|G|Br|Bk)\d+$/.test(code)), codes);
    assert.ok(recipe.mix.every(code => measured.includes(code)), `${number}: built only from measured pigments`);
    const standIns = recipe.for || {};
    assert.ok(Object.keys(standIns).every(code => official.includes(code) && !measured.includes(code)), `${number}: stand-ins are for its own unmeasured pigments`);
    assert.ok(official.every(code => measured.includes(code) ? recipe.mix.includes(code) : code in standIns), `${number}: every pigment is measured or has a named stand-in`);
    assert.equal(item.match, !Object.keys(standIns).length ? 'measured' : Object.keys(standIns).length < official.length ? 'part' : 'nearest');
  }
  const numbers = tubes.map(item => Number(item.id));
  assert.deepEqual(numbers, numbers.slice().sort((a, b) => a - b), 'in the order of the numbers on the tubes');
  for (const [size, set] of Object.entries(amsterdam.sets)) {
    assert.equal(set.tubes.length, Number(size));
    assert.deepEqual(tubes.filter(item => item.sets.includes(Number(size))).map(item => Number(item.id)).sort(), set.tubes.slice().sort());
  }
  assert.deepEqual(starter.map(item => Number(item.id)).sort(), amsterdam.sets[DEFAULT_SET].tubes.slice().sort());
});

/* Golden Matte Fluid Acrylics tinted with titanium white (Okumura 2005, Table A-IIb): another brand of the
   same pigments. One step of each ladder set the pigment's strength; the other steps are held out here. */
test('tints with white land near the published Golden tints', () => {
  const lines = [], tints = [], masstones = [];
  for (const spec of PIGMENTS.filter(item => item.golden)) {
    const steps = ladder(pigments[spec.id], pigments.PW6, published[spec.golden], MATTE).filter(step => Math.round(step.percent / 10) * 10 !== STRENGTH_STEP);
    for (const step of steps) (step.percent === 100 ? masstones : tints).push(step.error);
    lines.push(`  ${spec.id.padEnd(6)} ${steps.map(step => `${step.percent.toFixed(0)}%: ${step.error.toFixed(1)}`).join('  ')}`);
  }
  report('held-out Golden tint steps, matte, CIEDE2000:', ...lines, `  tints: ${summary(tints)}`, `  masstones: ${summary(masstones)}`);
  assert.ok(mean(tints) < 3 && Math.max(...tints) < 6, 'tints');
  assert.ok(mean(masstones) < 4.5 && Math.max(...masstones) < 12, 'masstones');
});

/* Okumura measured the same drawdowns again under a gloss varnish. Nothing in the curves knows about those
   values: they come from the matte samples, and only the surface changes, to the one the page uses. */
test('the same curves under the page\'s satin surface land near the varnished Golden paints', () => {
  const lines = [], tints = [], masstones = [];
  for (const spec of PIGMENTS.filter(item => item.golden)) {
    const steps = ladder(pigments[spec.id], pigments.PW6, varnished[spec.golden], SATIN);
    for (const step of steps) (step.percent === 100 ? masstones : tints).push(step.error);
    lines.push(`  ${spec.id.padEnd(6)} ${steps.map(step => `${step.percent.toFixed(0)}%: ${step.error.toFixed(1)}`).join('  ')}`);
  }
  // The same samples with the matte surface left on, to show what the change of surface is worth.
  const matte = PIGMENTS.filter(item => item.golden).flatMap(spec => ladder(pigments[spec.id], pigments.PW6, varnished[spec.golden], MATTE));
  const part = (steps, whole) => steps.filter(step => (step.percent === 100) === whole).map(step => step.error);
  report('varnished Golden steps, satin surface, CIEDE2000:', ...lines, `  tints: ${summary(tints)}`, `  masstones: ${summary(masstones)}`,
    `  with the matte surface instead: tints ${summary(part(matte, false))}; masstones ${summary(part(matte, true))}`);
  assert.ok(mean(tints) < 3 && Math.max(...tints) < 6, 'tints');
  assert.ok(mean(masstones) < 6 && Math.max(...masstones) < 12, 'masstones');
  assert.ok(mean(part(matte, true)) > mean(masstones) + 3, 'the satin surface is what brings the masstones in');
  // The darkest paint: Golden's varnished carbon black reads L* 8.6, its matte one 26.1.
  const black = mixLab([pigments.PBk7], [1])[0];
  assert.ok(black > 6 && black < 13, `black L* ${black.toFixed(1)}`);
});

/* Golden Hansa Yellow Opaque, Pyrrole Red and Ultramarine Blue mixed two at a time, with and without white,
   and measured unvarnished (Okumura 2005, Table A-IV and Figure 27). Nothing here was used to fit a curve.
   The curves are the page's yellow, red and ultramarine pigments. */
test('two colours mixed without white land near the measured mixtures', () => {
  const set = ['PW6', 'PY151', 'PB29', 'PR170'].map(id => pigments[id]);
  const groups = {}, lines = [];
  // How much of the red's own strength a mix keeps, in the model and in Golden's measured masstone.
  const modelRed = chroma(mixLab([pigments.PR170], [1], MATTE)), measuredRed = published['Pyrrole Red'].at(-1)[2];
  for (const [white, yellow, blue, red, measured] of mixtures) {
    const lab = mixLab(set, [white, yellow, blue, red], MATTE);
    const pair = yellow && red ? 'yellow + red' : yellow && blue ? 'blue + yellow' : 'red + blue';
    const error = deltaE(lab, measured);
    (groups[white ? 'with white' : pair] ||= []).push(error);
    if (!white) lines.push(`  ${pair.padEnd(14)} ${[yellow, blue, red].filter(Boolean).map(Math.round).join(':').padEnd(6)} measured ${measured.join(' ').padEnd(17)} model ${lab.map(value => value.toFixed(1)).join(' ').padEnd(17)} ${error.toFixed(1)}`);
    // The complaint this guards against: red and yellow losing strength when mixed, which the real paints do not.
    if (!white && yellow && red) assert.ok(chroma(lab) / modelRed > chroma(measured) / measuredRed - 0.05,
      `yellow + red keeps ${(chroma(lab) / modelRed).toFixed(2)} of the red's chroma, measured ${(chroma(measured) / measuredRed).toFixed(2)}`);
  }
  const none = ['yellow + red', 'blue + yellow', 'red + blue'].flatMap(pair => groups[pair]);
  report('Okumura mixtures of two Golden paints, matte, CIEDE2000:', ...lines,
    ...Object.entries(groups).map(([name, errors]) => `  ${name}: ${summary(errors)}`), `  all without white: ${summary(none)}`);
  assert.ok(mean(groups['yellow + red']) < 3.5 && Math.max(...groups['yellow + red']) < 4, 'yellow + red');
  assert.ok(mean(groups['blue + yellow']) < 7.5 && Math.max(...groups['blue + yellow']) < 8, 'blue + yellow');
  assert.ok(mean(groups['red + blue']) < 5.5 && Math.max(...groups['red + blue']) < 6.5, 'red + blue');
  assert.ok(mean(groups['with white']) < 3 && Math.max(...groups['with white']) < 5, 'with white');
});

// On the page's satin surface no mixture has been measured. The measured matte ones keep 96 to 99 % of the
// red's chroma; the model keeps 93 to 96 % matte and at least 85 % satin.
test('red and yellow make an orange nearly as strong as the red', () => {
  const red = chroma(mixLab([tube(315)], [1]));
  for (const yellow of [275, 269]) for (const parts of [[16, 1], [4, 1], [1, 1], [1, 4]]) {
    const lab = mixLab([tube(yellow), tube(315)], parts);
    assert.ok(chroma(lab) > 0.85 * red, `${yellow} ${parts.join(':')}: chroma ${chroma(lab).toFixed(0)} against the red's ${red.toFixed(0)}`);
  }
  // More yellow turns the mix steadily from red through orange.
  const hues = [[1, 4], [1, 1], [4, 1], [16, 1]].map(parts => hue(mixLab([tube(275), tube(315)], parts)));
  assert.ok(hues.every((value, i) => i === 0 || value > hues[i - 1]) && hues[0] > 20 && hues.at(-1) < 85, hues.map(value => value.toFixed(0)).join());
});

/* Revigo oil paints (Geldof et al. 2018): each pigment is characterised from its masstone and a 10 % tint,
   then the model predicts the 50 % tint, which was measured but not used. */
const REVIGO = ['01', '02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '14']; // the series with a masstone and a tint
test('the mixing law predicts held-out measured mixtures', () => {
  const {recipes, opaque, white, pigment, lab} = revigo();
  const errors = [], lines = [];
  for (const series of REVIGO) {
    const paint = pigment(series);
    const share = recipes[series + 'C'][paint.name];
    const error = deltaE(lab([paint, white], [share, 1 - share]), PaintMix.xyzToLab(PaintMix.spectrumXyz(opaque(series + 'C'))));
    errors.push(error);
    lines.push(`  ${paint.name.padEnd(17)} ${error.toFixed(1)}`);
  }
  report('Revigo held-out 50 % tints, CIEDE2000:', ...lines, `  median ${median(errors).toFixed(2)}, ${summary(errors)}`);
  // The two worst are a translucent lake and Prussian blue, whose masstones are close to black.
  assert.ok(median(errors) < 3 && mean(errors) < 4 && Math.max(...errors) < 12.5);
});

/* The same set has each pigment mixed with bone black and no white. Bone black has no masstone there, so its
   curves come from two of its tints with white; the third tint and every pigment mixture are held out. */
test('the mixing law predicts held-out mixtures without white', () => {
  const {recipes, opaque, white, pigment, black, lab} = revigo();
  const measured = id => PaintMix.xyzToLab(PaintMix.spectrumXyz(opaque(id)));
  const bone = black();
  const third = deltaE(lab([bone, white], [recipes['07E'].BoneBlack, recipes['07E'].ZincWhite]), measured('07E'));
  const errors = [], lines = [];
  for (const [id, recipe] of Object.entries(recipes)) {
    if (!recipe.BoneBlack || recipe.ZincWhite || !REVIGO.includes(id.slice(0, 2)) || id === '12E') continue; // 12E has no spectra
    const paint = pigment(id.slice(0, 2));
    const error = deltaE(lab([paint, bone], [recipe[paint.name], recipe.BoneBlack]), measured(id));
    errors.push(error);
    lines.push(`  ${id} ${paint.name.padEnd(17)} ${error.toFixed(1)}`);
  }
  report('Revigo pigments with bone black, no white, CIEDE2000:', ...lines, `  bone black's third tint ${third.toFixed(2)}`, `  median ${median(errors).toFixed(2)}, ${summary(errors)}`);
  assert.ok(third < 1.5, 'bone black');
  assert.equal(errors.length, 17);
  assert.ok(median(errors) < 4 && mean(errors) < 4.5 && Math.max(...errors) < 13);
});

test('blue and yellow make green, which averaging RGB does not', () => {
  for (const [blue, yellow, parts] of [[570, 275, [1, 1]], [504, 275, [1, 1]], [570, 227, [1, 4]]]) {
    const lab = mixLab([tube(blue), tube(yellow)], parts);
    assert.ok(hue(lab) > 105 && hue(lab) < 200 && chroma(lab) > 15, `${blue} + ${yellow}: hue ${hue(lab).toFixed(0)}, chroma ${chroma(lab).toFixed(0)}`);
  }
  // The same two tubes averaged as RGB give a dull yellow-brown, not a green.
  const rgb = id => xyzToSrgb(mixXyz([tube(id)], [1]));
  const average = srgbToLab(rgb(570).map((value, i) => (value + rgb(275)[i]) / 2));
  assert.ok(hue(average) < 100, `RGB average hue ${hue(average).toFixed(0)}`);
});

test('strong pigments count for more than weak ones', () => {
  const equal = mixLab([tube(570), tube(227)], [1, 1]);
  const near = id => deltaE(equal, mixLab([tube(id)], [1]));
  assert.ok(near(570) < near(227), 'equal parts stay closer to phthalo');
  const recipe = solve(mixLab([tube(504), tube(227)], [1, 6]), starter);
  const parts = id => recipe.parts.find(part => part.tube.id === String(id))?.parts || 0;
  assert.ok(parts(227) >= 4 * parts(504), JSON.stringify(recipe.parts.map(part => [part.tube.id, part.parts])));
});

test('recipes are whole parts of at most four tubes and recover known mixtures', () => {
  const known = [
    [[105, 504, 409], [4, 2, 1]],
    [[105, 227], [3, 1]],
    [[275, 315], [3, 1]],
    [[105, 572, 409], [8, 1, 2]],
    [[227, 409, 504, 105], [2, 1, 1, 5]],
    [[105, 619, 311], [6, 2, 1]],
  ];
  for (const [ids, amounts] of known) {
    const recipe = solve(mixLab(ids.map(tube), amounts), starter);
    assert.ok(recipe.error <= 1.5, `${ids}: ${recipe.error}`);
    assert.ok(recipe.parts.length <= Math.min(4, ids.length), `${ids}: no more tubes than the mixture had`);
    for (const {parts} of recipe.parts) assert.ok(parts === TOUCH || (Number.isInteger(parts) && parts >= 1 && parts <= 12));
  }
  const example = solve(mixLab([105, 504, 409].map(tube), [4, 2, 1]), starter);
  assert.deepEqual(example.parts.map(part => [part.tube.name, part.parts]), [['titanium white', 4], ['ultramarine', 2], ['burnt umber', 1]]);
});

test('the simpler recipe wins when the difference is hard to see', () => {
  // A tube straight from itself, with a trace of something else that nobody would see.
  const recipe = solve(mixLab([tube(227), tube(409)], [1000, 1]), starter);
  assert.deepEqual(recipe.parts.map(part => part.tube.id), ['227']);
  assert.ok(recipe.error > 0.1 && recipe.error <= 1, String(recipe.error));
});

test('every tube switched on still answers while a finger drags', () => {
  const started = performance.now();
  for (const rgb of [[190, 62, 28], [70, 110, 50], [120, 170, 220], [224, 172, 140]]) solve(srgbToLab(rgb), tubes);
  assert.ok((performance.now() - started) / 4 < 400, `${((performance.now() - started) / 4).toFixed(0)} ms a recipe`);
});

test('colours the tubes cannot reach are reported as such', () => {
  const neon = srgbToLab([0, 255, 0]);
  const recipe = solve(neon, starter);
  assert.equal(describe(neon, recipe.lab).level, 'far');
  assert.ok(describe(neon, recipe.lab).words.includes('duller'));
  // No paint is as dark as a black screen, but a deep shadow is within reach of a satin black.
  const screen = srgbToLab([0, 0, 0]);
  assert.deepEqual(describe(screen, solve(screen, starter).lab), {level: 'far', words: ['lighter']});
  const shadow = srgbToLab([30, 28, 30]);
  assert.notEqual(describe(shadow, solve(shadow, starter).lab).level, 'far');
  const reachable = mixLab([tube(105), tube(315)], [5, 1]);
  assert.deepEqual(describe(reachable, solve(reachable, starter).lab), {level: 'close', words: []});
  // A turn of hue is named by the neighbour it moves towards.
  const at = hue => [50, 40 * Math.cos(hue * Math.PI / 180), 40 * Math.sin(hue * Math.PI / 180)];
  const turned = (hue, by) => describe(at(hue), at(hue + by)).words;
  assert.deepEqual([turned(45, -8), turned(45, 8), turned(120, 8), turned(200, 8), turned(300, 8), turned(300, -8)],
    [['redder'], ['yellower'], ['greener'], ['bluer'], ['redder'], ['bluer']]);
  // A saturated red-orange is within reach of the starter set, through its vermilion.
  const orange = srgbToLab([190, 62, 28]);
  const match = solve(orange, starter);
  assert.ok(match.parts.some(part => part.tube.id === '311') && describe(orange, match.lab).level === 'close', JSON.stringify(match.parts.map(part => [part.tube.id, part.parts])));
  // Out of reach, the answer keeps the hue: without the vermilion it is yellow and red, not ochre of the right value.
  const without = starter.filter(item => item.id !== '311');
  const nearest = solve(srgbToLab([255, 110, 0]), without);
  assert.ok(nearest.parts.every(part => ['275', '269', '315'].includes(part.tube.id)), JSON.stringify(nearest.parts.map(part => [part.tube.id, part.parts])));
  assert.ok(Math.abs(hue(nearest.lab) - hue(srgbToLab([255, 110, 0]))) < 8 && chroma(nearest.lab) > 60);
  assert.equal(solve(neon, []), null);
  // With one tube the answer is that tube, however far off.
  assert.deepEqual(solve(neon, [tube(735)]).parts.map(part => [part.tube.id, part.parts]), [['735', 1]]);
});
