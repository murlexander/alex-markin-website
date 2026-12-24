/* Paint mixer: a photo is drawn to a canvas in this tab, a tap samples a small area, and
   paint-mix.js turns that colour into parts of the tubes that are switched on. Nothing is uploaded. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {solve, describe, srgbToLab, mixXyz, xyzToLab, xyzToSrgb, TOUCH} = window.PaintMix;
  const tubes = window.PaintTubes;
  const canvas = $('paint-canvas');
  const picker = $('paint-picker');
  const context = canvas.getContext('2d', {willReadFrequently: true});
  const LONGEST_SIDE = 1600; // the photo is sampled at this size at most
  const SAMPLE = 0.012;      // radius of the sampled disc, as a share of the photo's shorter side
  let pixels = null;
  let point = {x: 0.5, y: 0.5}; // sample centre, as shares of width and height
  let target = null;            // sampled colour, 8-bit sRGB
  let queued = false;

  const css = rgb => `rgb(${rgb.join(' ')})`;

  // A tube's chip shows the paint thinned with white to its most vivid point. Straight from
  // the tube, the dark blues, magenta and purple are hard to tell apart. Black stays black.
  const white = tubes.find(tube => tube.pigments === 'PW6');
  const chips = new Map(tubes.map(tube => {
    let best = null;
    for (const whiteParts of [0, 0.5, 1, 2, 4]) {
      const xyz = mixXyz([tube, white], [1, whiteParts]);
      const [, a, b] = xyzToLab(xyz);
      const chroma = Math.hypot(a, b);
      if (!best || (chroma > 12 && chroma > best.chroma + 2)) best = {chroma, xyz};
    }
    return [tube.id, css(xyzToSrgb(best.xyz))];
  }));
  const tubeColour = tube => chips.get(tube.id);

  // Tubes switched on, remembered on this device. Ids are the numbers printed on the tubes.
  function ownedIds() {
    try {
      const stored = JSON.parse(localStorage.getItem('paint-tubes'));
      if (Array.isArray(stored) && stored.every(id => tubes.some(tube => tube.id === id))) return stored;
    } catch (_) { /* storage blocked or empty: fall back to the starter set */ }
    return tubes.filter(tube => tube.on).map(tube => tube.id);
  }
  const owned = () => tubes.filter(tube => $('tube-' + tube.id).checked);
  // A set button is pressed while the tubes switched on are exactly that boxed set.
  function markSets() {
    const on = owned().map(tube => tube.id).join();
    for (const button of $('paint-sets').children) {
      const set = Number(button.dataset.set);
      button.setAttribute('aria-pressed', String(on === tubes.filter(tube => tube.sets.includes(set)).map(tube => tube.id).join()));
    }
  }
  function remember() {
    try { localStorage.setItem('paint-tubes', JSON.stringify(owned().map(tube => tube.id))); } catch (_) { /* storage blocked: nothing to remember */ }
    markSets();
    schedule();
  }
  // The number printed on the tube, then its name. The numbers line up, so a tube is found by scanning down them.
  function tubeLabel(tube) {
    const number = document.createElement('span');
    const name = document.createElement('span');
    number.className = 'paint-number';
    number.textContent = tube.id;
    name.textContent = tube.name;
    return [number, name];
  }

  function buildTubes() {
    const on = ownedIds();
    $('paint-tubes').replaceChildren(...tubes.map(tube => {
      const item = document.createElement('li');
      const label = document.createElement('label');
      const input = document.createElement('input');
      const chip = document.createElement('span');
      label.className = 'paint-tube';
      input.type = 'checkbox';
      input.id = 'tube-' + tube.id;
      input.checked = on.includes(tube.id);
      chip.className = 'paint-chip';
      chip.style.setProperty('--tube', tubeColour(tube));
      label.append(input, chip, ...tubeLabel(tube));
      item.append(label);
      return item;
    }));
    markSets();
  }

  // Mean colour of a small disc, averaged as light rather than as stored values, so noise and grain cancel.
  const decode = value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  const encode = value => value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  const linear = Float64Array.from({length: 256}, (_, value) => decode(value / 255));
  const sampleRadius = () => Math.max(2, Math.round(Math.min(canvas.width, canvas.height) * SAMPLE));

  function sample() {
    const radius = sampleRadius();
    const cx = Math.round(point.x * (canvas.width - 1)), cy = Math.round(point.y * (canvas.height - 1));
    const sum = [0, 0, 0];
    let count = 0;
    for (let y = Math.max(0, cy - radius); y <= Math.min(canvas.height - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(canvas.width - 1, cx + radius); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > radius * radius) continue;
        const i = (y * canvas.width + x) * 4;
        if (pixels[i + 3] === 0) continue; // transparent pixels carry no colour
        sum[0] += linear[pixels[i]]; sum[1] += linear[pixels[i + 1]]; sum[2] += linear[pixels[i + 2]];
        count++;
      }
    }
    return count ? sum.map(channel => Math.round(255 * encode(channel / count))) : null;
  }

  // A plain name for a colour, for people who hear the page instead of seeing it.
  function colourName(lab) {
    const chroma = Math.hypot(lab[1], lab[2]);
    const hue = (Math.atan2(lab[2], lab[1]) * 180 / Math.PI + 360) % 360;
    const light = lab[0] < 20 ? 'very dark ' : lab[0] < 40 ? 'dark ' : lab[0] < 65 ? '' : lab[0] < 85 ? 'light ' : 'pale ';
    if (chroma < 5) return lab[0] > 92 ? 'white' : lab[0] < 12 ? 'black' : light + 'grey';
    const names = [[20, 'red'], [50, 'orange'], [100, 'yellow'], [135, 'yellow-green'], [180, 'green'], [220, 'blue-green'], [275, 'blue'], [310, 'violet'], [345, 'pink'], [361, 'red']];
    let name = names.find(([limit]) => hue < limit)[1];
    if (lab[0] < 50 && hue >= 20 && hue < 100 && chroma < 50) name = 'brown';
    return light + (chroma < 15 ? 'greyish ' : '') + name;
  }

  const amount = parts => parts === TOUCH ? 'a touch' : parts === 1 ? '1 part' : parts + ' parts';

  function render() {
    queued = false;
    if (!pixels) return;
    target = sample();
    if (!target) return;
    const lab = srgbToLab(target);
    const recipe = solve(lab, owned());
    const radius = sampleRadius();
    const marker = $('paint-marker');
    marker.style.left = point.x * 100 + '%';
    marker.style.top = point.y * 100 + '%';
    marker.style.width = (2 * radius + 1) / canvas.width * 100 + '%';
    $('swatch-photo').style.background = css(target);
    $('mix-empty').hidden = true;
    $('mix').hidden = false;
    if (!recipe) {
      $('swatch-mix').style.background = 'transparent';
      $('mix-recipe').replaceChildren();
      $('mix-note').textContent = 'switch on at least one tube.';
      $('mix-status').textContent = `photo colour: ${colourName(lab)}. no tubes are switched on.`;
      return;
    }
    $('swatch-mix').style.background = css(recipe.rgb);
    $('mix-recipe').replaceChildren(...recipe.parts.map(({tube, parts}) => {
      const row = document.createElement('li');
      row.className = 'row';
      const chip = document.createElement('span');
      chip.className = 'paint-chip';
      chip.style.background = tubeColour(tube);
      const leader = document.createElement('span');
      leader.className = 'leader';
      const count = document.createElement('span');
      count.className = 'paint-parts';
      count.textContent = amount(parts);
      row.append(chip, ...tubeLabel(tube), leader, count);
      return row;
    }));
    const {level, words} = describe(lab, recipe.lab);
    const miss = words.join(' and ');
    const note = level === 'close' ? '' :
      level === 'near' ? (miss ? `close, but the mix is a little ${miss}.` : 'close, but not exact.') :
      'out of reach with these tubes.' + (miss ? ` the closest mix is ${miss}.` : '');
    $('mix-note').textContent = note;
    const spoken = recipe.parts.map(({tube, parts}) => parts === TOUCH ? `a touch of ${tube.name} ${tube.id}` : `${amount(parts)} ${tube.name} ${tube.id}`).join(', ');
    $('mix-status').textContent = `photo colour: ${colourName(lab)}. mix: ${spoken}. ${note || 'close match.'}`;
  }

  // Many pointer moves arrive per frame; one recipe per frame is enough.
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }

  const clamp = value => Math.min(1, Math.max(0, value));
  function moveTo(event) {
    const box = canvas.getBoundingClientRect();
    point = {x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height)};
    schedule();
  }

  async function open(file) {
    $('photo-error').textContent = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
      const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (_) {
      $('photo-error').textContent = 'that file did not open as a picture. try a jpeg or png.';
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    point = {x: 0.5, y: 0.5};
    $('paint-empty').hidden = true;
    picker.hidden = $('change-photo').hidden = false;
    render();
  }

  const input = $('photo-file');
  for (const id of ['open-photo', 'change-photo']) $(id).addEventListener('click', () => input.click());
  input.addEventListener('change', () => { open(input.files[0]); input.value = ''; });

  picker.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    picker.setPointerCapture(event.pointerId);
    moveTo(event);
  });
  picker.addEventListener('pointermove', event => { if (picker.hasPointerCapture(event.pointerId)) moveTo(event); });
  picker.addEventListener('keydown', event => {
    const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.005 : 0.02;
    point = {x: clamp(point.x + direction[0] * step), y: clamp(point.y + direction[1] * step)};
    schedule();
  });

  // A picture can also be dropped on the page or pasted.
  const source = $('paint-source');
  const picture = list => [...list].find(file => file.type.startsWith('image/'));
  source.addEventListener('dragover', event => { event.preventDefault(); source.classList.add('is-dropping'); });
  source.addEventListener('dragleave', () => source.classList.remove('is-dropping'));
  source.addEventListener('drop', event => {
    event.preventDefault();
    source.classList.remove('is-dropping');
    open(picture(event.dataTransfer.files));
  });
  document.addEventListener('paste', event => { const file = picture(event.clipboardData.files); if (file) open(file); });

  $('paint-tubes').addEventListener('change', remember);
  // A boxed set switches on its own tubes and nothing else; single tubes are added after.
  $('paint-sets').addEventListener('click', event => {
    const set = Number(event.target.dataset.set);
    if (!set) return;
    for (const tube of tubes) $('tube-' + tube.id).checked = tube.sets.includes(set);
    remember();
  });

  // Keep the screen on beside the palette; browsers release the lock when the tab hides.
  async function keepAwake() {
    if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try { await navigator.wakeLock.request('screen'); } catch (_) { /* unsupported or denied: the screen sleeps as usual */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();

  buildTubes();
  $('paint-app').hidden = false;
})();
