// /trials/meld/: the recipe a picture is drawn from. Run with `node --test scripts/test-meld.cjs`.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const R = require('../trials/meld/meld-recipe.js');
const listed = require('../trials/meld/photos.js');
const photos = listed.map(R.prepare);

const picture = (address, pool = photos, recipe = R) => {
  const settings = recipe.parseAddress(address, pool);
  return recipe.adjust(recipe.compose(pool, settings.seed, settings.family, settings.album), settings, pool);
};
// Numbers are rounded to six places, so the last bits of a sine don't decide a digest.
const digest = value => createHash('sha256')
  .update(JSON.stringify(value, (key, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)))
  .digest('hex').slice(0, 16);

test('the same address gives the same picture', () => {
  const addresses = ['#n=3', '#n=1042&f=vortex', '#n=77&f=halftone&c=1&s=140', '#n=500&c=values&s=45&b=0.1,-0.2,0.3,0.05', '#n=9999999&f=slits'];
  // A second copy of the generator, loaded from the file as a browser would load it.
  const sandbox = { self: {}, URLSearchParams };
  vm.runInNewContext(readFileSync(path.join(root, 'trials/meld/meld-recipe.js'), 'utf8'), sandbox);
  const again = sandbox.self.MeldRecipe, pool = listed.map(again.prepare);
  for (const address of addresses) {
    const first = JSON.stringify(picture(address));
    assert.equal(JSON.stringify(picture(address)), first, address);
    assert.equal(JSON.stringify(picture(address, pool, again)), first, address + ' in a fresh copy');
  }
  assert.notEqual(digest(picture('#n=3')), digest(picture('#n=4')));
  assert.notEqual(digest(picture('#n=3')), digest(picture('#n=3&s=95')));
  assert.notEqual(digest(picture('#n=3')), digest(picture('#n=3&c=values')));
});

test('links made today rebuild the same pictures later', () => {
  // These digests pin the generator. If a change to it is meant, pictures behind shared links
  // change too: say so in the commit and replace the digests with the ones this test prints.
  const pinned = {
    '#n=3': '9398262889566cd7',
    '#n=1042&f=vortex': '6290b40a4cbecf96',
    '#n=77&f=halftone&c=1&s=140': '48acb63d92f9a03e',
    '#n=500&c=values&s=45&b=0.1,-0.2,0.3,0.05': '75a01369db1ee533',
    '#n=12&f=mosaic': '31f01fba94d9d321',
    '#n=17&f=blocks': '9f4e1f3f3c217888',
    '#n=1216': '9280c8e6fdc1a8ec'
  };
  const now = Object.fromEntries(Object.keys(pinned).map(address => [address, digest(picture(address))]));
  assert.deepEqual(now, pinned, 'now: ' + JSON.stringify(now));
});

test('photographs added to the end of the album leave earlier links alone', () => {
  // Three more photographs, as a later album would have them: appended, nothing moved.
  const later = photos.concat(photos.slice(0, 3).map((photo, i) => Object.assign({}, photo, { file: 'later-' + i + '.jpg' })));
  assert.equal(R.ALBUM_SIZE, 22, 'a link without a= means the first 22 photographs, for good');
  for (let seed = 0; seed < 400; seed++) {
    for (const address of ['#n=' + seed, '#n=' + seed + '&f=' + R.FAMILIES[seed % 6], '#n=' + seed + '&c=1&s=140']) {
      assert.equal(JSON.stringify(picture(address, later)), JSON.stringify(picture(address)), address);
    }
  }
  // A picture made from the larger album says so in its link, and that link gives it back.
  const made = Object.assign(R.parseAddress('#n=7', later), { album: later.length });
  const address = R.formatAddress(made);
  assert.equal(address, '#n=7&a=25');
  assert.equal(R.parseAddress(address, later).album, 25);
  assert.equal(JSON.stringify(picture(address, later)), JSON.stringify(R.adjust(R.compose(later, 7, 'any', 25), made, later)));
  let changed = 0;
  for (let seed = 0; seed < 100; seed++) if (JSON.stringify(picture('#n=' + seed + '&a=25', later)) !== JSON.stringify(picture('#n=' + seed, later))) changed++;
  assert.ok(changed > 90, 'the larger album is used when a link names it: ' + changed);
  // An album smaller than a link says is used whole.
  assert.equal(R.parseAddress('#n=7&a=25', photos).album, 22);
  assert.equal(R.parseAddress('#n=7&a=0', photos).album, 1);
  assert.equal(R.formatAddress(R.parseAddress('#n=7&a=22', later)), '#n=7');
});

test('grey mosaics take ink, blocks get three groups of values, and soft folds stay cool', () => {
  let blocks = 0, grouped = 0, cool = 0;
  for (let seed = 0; seed < 1200; seed++) {
    const mosaic = R.compose(photos, seed, 'mosaic');
    if (mosaic.mono || !photos[mosaic.layers[0].photo].colourful) {
      assert.ok(['gradientMap', 'paletteSwap'].includes(mosaic.fx.colour) && mosaic.fx.colourMix >= 0.45, 'seed ' + seed + ' is a grey mosaic');
    }
    const made = R.compose(photos, seed, 'blocks'), base = made.layers[0];
    blocks++;
    if (R.valueGroups(photos[base.photo], base, made.warp.pixel * R.BLOCK, made.warp.x, made.warp.y) >= 3) grouped++;
    for (const recipe of [R.compose(photos, seed), mosaic, made]) {
      const soft = recipe.layers.some(layer => photos[layer.photo].cool);
      assert.equal(!!recipe.mono, soft, 'seed ' + seed);
      if (!soft) continue;
      cool++;
      for (const colour of ['own', '1']) {
        const shown = R.adjust(recipe, { strength: 100, colour }, photos);
        const inks = shown.fx.colours.concat(shown.structure.inks);
        if (shown.fx.colour === 'none' || shown.fx.colour === 'posterize') assert.equal(shown.fx.colours.length, 0);
        else assert.ok(['gradientMap', 'paletteSwap'].includes(shown.fx.colour), 'seed ' + seed + ' ' + shown.fx.colour);
        // Blue or green ink: red is never the strongest part of the dark stop.
        for (let i = 0; i < inks.length; i += 2) assert.ok(inks[i][0] < Math.max(inks[i][1], inks[i][2]), 'seed ' + seed + ' has a warm ink');
      }
    }
  }
  assert.ok(photos.filter(photo => photo.cool).length === 1 && cool > 100);
  assert.ok(grouped / blocks > 0.95, 'blocks with three groups of values: ' + grouped + ' of ' + blocks);
});

test('an address round-trips, and a broken one falls back to something drawable', () => {
  for (const address of ['#n=0', '#n=12&f=mosaic', '#n=8&c=2', '#n=8&c=values&s=0', '#n=31&s=175&b=-0.25,0.1,0.7,-0.7']) {
    assert.equal(R.formatAddress(R.parseAddress(address, photos)), address);
  }
  const first = photos.findIndex(photo => !photo.colourful);
  for (const address of ['', '#', '#n=-4', '#n=1e9', '#n=abc&f=spiral&c=900&s=NaN&b=1,2', '#f=flow', '#n=5&c=' + first, '#n=5&b=9,9,9,9&s=9999']) {
    const settings = R.parseAddress(address, photos);
    assert.ok(Number.isInteger(settings.seed) && settings.seed >= 0 && settings.seed <= R.MAX_SEED, address);
    assert.ok(settings.family === 'any' || R.FAMILIES.includes(settings.family), address);
    assert.ok(settings.colour === 'own' || settings.colour === 'values' || photos[settings.colour].colourful, address);
    assert.ok(settings.strength >= R.STRENGTH.min && settings.strength <= R.STRENGTH.max, address);
    assert.ok(settings.bend.length === 4 && settings.bend.every(n => Math.abs(n) <= 1.5), address);
    assert.ok(picture(address).layers.length >= 1, address);
  }
  assert.equal(R.parseAddress('#f=flow', photos).hasSeed, false);
  assert.equal(R.parseAddress('#n=5&c=' + first, photos).colour, 'own');
});

test('every photograph fills the picture at every strength', () => {
  for (let seed = 0; seed < 900; seed++) {
    for (const family of seed % 3 ? [undefined] : R.FAMILIES) {
      const recipe = R.compose(photos, seed, family);
      for (const strength of [0, 100, 175]) {
        const made = R.adjust(recipe, { strength, colour: 'own' }, photos);
        made.layers.forEach((layer, i) => {
          const needed = R.minimumCoverScale(photos[layer.photo].aspect, layer.rotation, layer.x, layer.y, layer.stretch, layer.stretchAngle);
          assert.ok(needed <= layer.scale + 1e-9, `seed ${seed} ${made.family} layer ${i} at ${strength}%: needs ${needed}, has ${layer.scale}`);
          assert.ok(layer.scale <= 4.6 && layer.stretch >= 1 && layer.stretch <= 4.5, `seed ${seed} layer ${i} scale ${layer.scale}`);
        });
        assert.ok(made.layers.length >= 1 && made.layers.length <= 4, `seed ${seed}: ${made.layers.length} layers`);
      }
    }
  }
});

test('a picture has at most two strong stages, and six in a row take turns', () => {
  const seen = new Set();
  let quiet = 0;
  for (let index = 0; index < 500; index++) {
    const group = R.group(index);
    assert.deepEqual(group.families.slice().sort(), R.FAMILIES.slice().sort());
    assert.ok(group.plans.some(plan => plan.quiet), 'group ' + index + ' has no quiet picture');
    const plans = group.plans.map(plan => ['geometry', 'layering', 'colour', 'surface'].map(part => plan[part]).join('/'));
    assert.equal(new Set(plans).size, 6, 'group ' + index + ' repeats a plan');
    for (let slot = 0; slot < 6; slot++) {
      const recipe = R.compose(photos, index * 6 + slot);
      assert.equal(recipe.family, group.families[slot]);
      const stages = R.stagesOf(recipe), budget = R.budget(stages);
      assert.ok(budget.strong <= R.STRONG_LIMIT && budget.weight <= R.WEIGHT_LIMIT, `seed ${recipe.seed}: ${stages}`);
      stages.forEach(stage => seen.add(stage));
      if (group.plans[slot].quiet) quiet++;
    }
  }
  for (const stage of ['mirror', 'stretch', 'luminosity', 'fade', 'echo', 'blend', 'blendWild', 'gradientMap', 'paletteSwap', 'posterize', 'hue', 'motionBlur', 'zoomBlur', 'grain']) {
    assert.ok(seen.has(stage), stage + ' never occurs');
  }
  assert.ok(quiet / 3000 > 0.16 && quiet / 3000 < 0.3, 'quiet share ' + quiet / 3000);
});

test('strength at zero leaves the layered crops, and the colour choices recolour', () => {
  for (let seed = 0; seed < 120; seed++) {
    const recipe = R.compose(photos, seed);
    const bare = R.adjust(recipe, { strength: 0, colour: 'own' }, photos);
    assert.deepEqual([bare.warp.wave, bare.warp.twist, bare.warp.bulge, bare.warp.pixel, bare.fx.blurAmount].map(Math.abs), [0, 0, 0, 0, 0]);
    assert.equal(bare.fx.symmetry, 'none');
    assert.ok(bare.layers.every(layer => layer.stretch === 1));
    if (bare.structure.kind === 'slits') assert.deepEqual([bare.structure.reach, bare.structure.squeeze], [0, 1]);
    if (bare.structure.kind === 'mosaic') assert.equal(bare.structure.cell, 0);
    if (bare.structure.kind === 'halftone') assert.equal(bare.structure.amount, 0);
    const colourful = photos.findIndex(photo => photo.colourful);
    const inked = R.adjust(recipe, { strength: 100, colour: String(colourful) }, photos);
    assert.equal(inked.fx.colour, 'gradientMap');
    assert.ok(inked.fx.colours.length >= 2 && inked.fx.colourMix >= 0.7);
    assert.equal(R.adjust(recipe, { strength: 100, colour: 'values' }, photos).values, true);
    assert.match(R.describe(inked), new RegExp('^no\\. ' + seed + ' · (' + R.FAMILIES.join('|') + ')'));
  }
});

test('the listed photographs are in the album, with their sizes and colours', () => {
  const album = JSON.parse(readFileSync(path.join(root, 'flickr-photos.json'), 'utf8'));
  assert.ok(listed.length >= 12);
  assert.equal(new Set(listed.map(photo => photo.file)).size, listed.length);
  for (const photo of listed) {
    assert.ok(existsSync(path.join(root, 'flickr-photos', photo.file)), photo.file);
    const entry = album.find(item => item.src === 'flickr-photos/' + photo.file);
    if (entry) assert.deepEqual([photo.w, photo.h], [entry.width, entry.height], photo.file);
    assert.equal(photo.colours.length, 4);
    assert.equal(photo.values.length, 16 * 16 * 2);
    const lights = photo.colours.map(R.luminance);
    assert.deepEqual(lights, lights.slice().sort((a, b) => a - b), photo.file + ' colours run dark to light');
  }
  assert.ok(photos.some(photo => photo.colourful) && photos.some(photo => !photo.colourful));
});

test('a photograph is analysed the same way in a browser and here', () => {
  const pixels = new Uint8Array(24 * 24 * 4);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    const i = (y * 24 + x) * 4, left = x < 12;
    pixels[i] = left ? 200 : 20; pixels[i + 1] = left ? 60 : 30; pixels[i + 2] = left ? 40 : 90; pixels[i + 3] = 255;
  }
  const photo = R.prepare(Object.assign({ file: 'two-fields', w: 300, h: 200 }, R.analyse(pixels)));
  assert.equal(photo.colourful, true);
  assert.equal(photo.aspect, 1.5);
  assert.ok(photo.grid[0] > photo.grid[15], 'the left half is lighter');
  assert.ok(photo.spread > 0.1);
  // One photograph is enough for a picture.
  const alone = R.adjust(R.compose([photo], 11), { strength: 100, colour: 'own' }, [photo]);
  assert.ok(alone.layers.length >= 1 && alone.layers.every(layer => layer.photo === 0));
});

test('the page is wired into the site', () => {
  const page = readFileSync(path.join(root, 'trials/meld/index.html'), 'utf8');
  for (const file of ['photos.js', 'meld-recipe.js', 'meld-draw.js', 'meld.js', 'still.jpg']) {
    assert.ok(page.includes(file), file + ' is not referenced');
    assert.ok(existsSync(path.join(root, 'trials/meld', file)), file + ' is missing');
  }
  assert.match(page, /<link rel="canonical" href="https:\/\/alex-markin\.com\/trials\/meld\/">/);
  assert.ok(!/https?:\/\/(?!alex-markin\.com)[^"'\s]+\.(js|css)/.test(page), 'no script or style from another site');
  assert.match(readFileSync(path.join(root, 'trials/index.html'), 'utf8'), /href="meld\/"/);
  assert.match(readFileSync(path.join(root, 'sitemap.xml'), 'utf8'), /https:\/\/alex-markin\.com\/trials\/meld\//);
});
