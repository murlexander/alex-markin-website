const assert = require('node:assert/strict');
const { test } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const source = readFileSync(path.join(root, 'site.js'), 'utf8');
const portraits = JSON.parse(readFileSync(path.join(root, 'flickr-portraits.json'), 'utf8'));
const fallback = 'photo-720.webp?v=20260909-2';

function storage(initial = {}, broken = false) {
  const values = { ...initial };
  return {
    values,
    getItem(key) { if (broken) throw Error('blocked'); return key in values ? values[key] : null; },
    setItem(key, value) { if (broken) throw Error('blocked'); values[key] = String(value); }
  };
}

async function run({ random = 0, data = portraits, ok = true, offline = false, session = storage() } = {}) {
  const classes = new Set(['photo']);
  const image = { src: fallback, alt: 'Portrait of alex markin',
    classList: { add: name => classes.add(name), contains: name => classes.has(name) } };
  const previews = [], calls = [];
  vm.runInNewContext(source, {
    document: { querySelectorAll: () => [],
      querySelector: selector => selector === '[data-flickr-portrait]' ? image : null,
      documentElement: { getAttribute: () => null } },
    window: {}, sessionStorage: session,
    Math: Object.assign(Object.create(Math), { random: () => random }),
    Image: function () { previews.push(this); },
    fetch: (url, options) => { calls.push({ url, options }); return offline ? Promise.reject(Error('offline'))
      : Promise.resolve({ ok, json: async () => data }); }
  });
  await new Promise(setImmediate);
  return { image, classes, previews, calls, session };
}

test('the committed manifest holds several local square-croppable self-portraits', () => {
  assert.ok(portraits.length >= 4);
  for (const photo of portraits) {
    assert.match(photo.src, /^flickr-portraits\/\d+\.jpg$/);
    assert.ok(existsSync(path.join(root, photo.src)), photo.src);
    // The 148px frame at 3x needs a short side of at least 444px after the centre crop.
    assert.ok(Math.min(photo.width, photo.height) >= 444, photo.src);
    assert.match(photo.href, /^https:\/\/www\.flickr\.com\/photos\/194911743@N06\/\d+\/in\/set-\d+\/$/);
  }
});

test('every portrait can be selected and only replaces the fallback once loaded', async () => {
  for (let i = 0; i < portraits.length; i++) {
    const result = await run({ random: (i + 0.5) / portraits.length });
    assert.equal(result.calls.length, 1);
    assert.equal(result.calls[0].url, 'flickr-portraits.json');
    assert.equal(result.calls[0].options.cache, 'no-cache');
    assert.equal(result.image.src, fallback);
    assert.equal(result.classes.has('photo--flickr'), false);
    assert.equal(result.previews[0].src, portraits[i].src);
    result.previews[0].onload();
    assert.equal(result.image.src, portraits[i].src);
    assert.equal(result.image.alt, 'Self-portrait of alex markin');
    assert.equal(result.classes.has('photo--flickr'), true);
    assert.equal(result.session.values['flickr-portrait-last'], portraits[i].src);
  }
});

test('a reload in the same tab never repeats the previous portrait', async () => {
  const data = [{ src: 'flickr-portraits/1.jpg' }, { src: 'flickr-portraits/2.jpg' }, { src: 'flickr-portraits/3.jpg' }];
  for (const random of [0, 0.5, 0.99]) {
    const result = await run({ data, random, session: storage({ 'flickr-portrait-last': 'flickr-portraits/2.jpg' }) });
    assert.notEqual(result.previews[0].src, 'flickr-portraits/2.jpg');
  }
  const single = await run({ data: [data[0]], session: storage({ 'flickr-portrait-last': data[0].src }) });
  assert.equal(single.previews[0].src, data[0].src);
});

test('the swap waits for decoding when the browser supports it', async () => {
  const result = await run();
  let finish;
  result.previews[0].decode = () => new Promise(resolve => { finish = resolve; });
  result.previews[0].onload();
  assert.equal(result.image.src, fallback);
  finish();
  await new Promise(setImmediate);
  assert.equal(result.image.src, portraits[0].src);
});

test('blocked storage still selects and shows a portrait', async () => {
  const result = await run({ session: storage({}, true) });
  result.previews[0].onload();
  assert.equal(result.image.src, portraits[0].src);
});

test('failed manifests, and images that never load, retain the authored portrait', async () => {
  for (const options of [{ offline: true }, { ok: false }, { data: [] }, { data: null }, { data: {} }, {}]) {
    const result = await run(options);
    assert.equal(result.image.src, fallback);
    assert.equal(result.image.alt, 'Portrait of alex markin');
    assert.equal(result.classes.has('photo--flickr'), false);
  }
});
