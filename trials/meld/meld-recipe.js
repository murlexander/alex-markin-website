/* meld for the browser: the recipe.
 *
 * A port of the ideas in Meld, the Mac app (Generation.swift, Stages.swift, Structure.swift):
 * full-bleed, turned and often strongly zoomed crops; colours taken from the photographs;
 * one base geometry per family; and a small budget of stages on top, so that quiet and bold
 * pictures take turns.
 *
 * This file only decides. It reads no pixels and draws nothing, so the same seed, settings and
 * photograph list always give the same recipe, in a browser or in node. meld.js draws it.
 *
 * Geometry: every picture is composed in a square whose side is the long edge of the screen.
 * A screen shows the middle of that square, so a link opened on a phone and on a desk shows
 * the same picture, cropped to each. Units are fractions of that side, x right and y down,
 * with the origin in the middle.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MeldRecipe = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FAMILIES = ["flow", "vortex", "blocks", "slits", "mosaic", "halftone"];
  const MAX_SEED = 9999999;
  const GRID = 16;
  // A link names its picture by a number, and that number draws from the album as it was when
  // the link was made. A link that doesn't say how many photographs that was means the first 22.
  const ALBUM_SIZE = 22;

  // ---- seeded randomness -------------------------------------------------------------------
  // sfc32, started from the seed and a stream number, so the family, the plan and the
  // composition of one picture never share numbers.
  function makeRandom(seed, stream) {
    let a = 0x9e3779b9, b = seed >>> 0, c = (stream >>> 0) ^ 0x85ebca6b, d = 1;
    function next() {
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return t >>> 0;
    }
    for (let i = 0; i < 15; i++) next();
    const random = {
      next,
      unit() { return next() / 4294967296; },
      value(low, high) { return low + random.unit() * (high - low); },
      pick(list) { return list[next() % list.length]; },
      chance(p) { return random.unit() < p; },
      weighted(items) {
        let total = 0;
        for (const item of items) total += item[1];
        let roll = random.value(0, total);
        for (const item of items) { roll -= item[1]; if (roll <= 0) return item[0]; }
        return items[items.length - 1][0];
      },
      shuffle(list) {
        const out = list.slice();
        for (let i = out.length - 1; i > 0; i--) {
          const j = next() % (i + 1);
          const t = out[i]; out[i] = out[j]; out[j] = t;
        }
        return out;
      }
    };
    return random;
  }

  // ---- colour ------------------------------------------------------------------------------
  const luminance = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const chroma = c => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
  const mixed = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  const round = (v, places = 4) => { const f = 10 ** places; return Math.round(v * f) / f; };
  const hex = c => "#" + c.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("");

  /** What a recipe needs to know about a photograph, from a 24 by 24 copy of it (rgba bytes,
   *  rows from the top): four main colours, dark to light, and a coarse grid of values. */
  function analyse(rgba, size = 24) {
    const samples = [];
    for (let i = 0; i < size * size; i++) samples.push([rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255]);
    const far = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    // Farthest-first centres keep small accents of colour instead of averaging them into grey.
    const centres = [samples[0]];
    for (let n = 1; n < 4; n++) {
      let best = samples[0], bestFar = -1;
      for (const s of samples) {
        let nearest = Infinity;
        for (const c of centres) nearest = Math.min(nearest, far(s, c));
        if (nearest > bestFar) { bestFar = nearest; best = s; }
      }
      centres.push(best);
    }
    for (let pass = 0; pass < 6; pass++) {
      const sums = centres.map(() => [0, 0, 0, 0]);
      for (const s of samples) {
        let nearest = 0, nearestFar = Infinity;
        for (let i = 0; i < centres.length; i++) { const f = far(s, centres[i]); if (f < nearestFar) { nearestFar = f; nearest = i; } }
        const sum = sums[nearest]; sum[0] += s[0]; sum[1] += s[1]; sum[2] += s[2]; sum[3]++;
      }
      sums.forEach((sum, i) => { if (sum[3]) centres[i] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]]; });
    }
    centres.sort((a, b) => luminance(a) - luminance(b));
    // The grid of values: each cell averages the samples that fall in it.
    const values = [];
    for (let row = 0; row < GRID; row++) for (let column = 0; column < GRID; column++) {
      let sum = 0, count = 0;
      const y0 = Math.floor(row * size / GRID), y1 = Math.max(y0 + 1, Math.floor((row + 1) * size / GRID));
      const x0 = Math.floor(column * size / GRID), x1 = Math.max(x0 + 1, Math.floor((column + 1) * size / GRID));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const s = samples[y * size + x];
        sum += s[0] * 0.299 + s[1] * 0.587 + s[2] * 0.114; count++;
      }
      values.push(Math.round(sum / count * 255));
    }
    return {
      colours: centres.map(c => c.map(v => round(v, 3))),
      values: values.map(v => v.toString(16).padStart(2, "0")).join("")
    };
  }

  /** A photograph ready for recipes: its analysis with the grid unpacked and a few sums. */
  function prepare(photo) {
    if (photo.grid) return photo;
    const grid = [];
    for (let i = 0; i < GRID * GRID; i++) grid.push(parseInt(photo.values.substr(i * 2, 2), 16) / 255);
    const mean = grid.reduce((a, b) => a + b, 0) / grid.length;
    const spread = Math.sqrt(grid.reduce((a, b) => a + (b - mean) ** 2, 0) / grid.length);
    return Object.assign({}, photo, {
      grid, mean, spread,
      aspect: photo.w / photo.h,
      colourful: Math.max(...photo.colours.map(chroma)) >= 0.16
    });
  }

  /** Spread of values in a window of the photograph (centre and half size as fractions from
   *  the left and top), with a little credit for light: higher reads as clearer shapes. */
  function valueStructure(photo, x, y, halfX, halfY = halfX) {
    const picked = [];
    for (let row = 0; row < GRID; row++) for (let column = 0; column < GRID; column++) {
      const u = (column + 0.5) / GRID, v = (row + 0.5) / GRID;
      if (Math.abs(u - x) <= halfX && Math.abs(v - y) <= halfY) picked.push(photo.grid[row * GRID + column]);
    }
    if (!picked.length) {
      picked.push(photo.grid[clamp(Math.floor(y * GRID), 0, GRID - 1) * GRID + clamp(Math.floor(x * GRID), 0, GRID - 1)]);
    }
    const mean = picked.reduce((a, b) => a + b, 0) / picked.length;
    const spread = Math.sqrt(picked.reduce((a, b) => a + (b - mean) ** 2, 0) / picked.length);
    // A window that is mostly black scores high on spread for one bright spot, and loses for it.
    const dark = picked.filter(value => value < 0.1).length / picked.length;
    return (spread + 0.2 * Math.min(mean, 0.45)) * (1 - 0.7 * Math.max(0, dark - 0.35) / 0.65);
  }

  /** How many thirds of a crop's own range of values its blocks fall into, from 1 to 3: the
   *  least of the whole square, the band a wide screen shows and the band a tall one shows.
   *  A part that is more than half black counts as two at most.
   *  Blocks of `size` are laid from (cx, cy) as the picture lays them. With darks, lights and
   *  something between, blocks read as a picture; with fewer they read as a pattern. */
  function valueGroups(photo, layer, size, cx, cy) {
    const width = Math.max(1, photo.aspect) * layer.scale, height = Math.max(1 / photo.aspect, 1) * layer.scale;
    const c = Math.cos(rad(layer.rotation)), s = Math.sin(rad(layer.rotation));
    const sc = Math.cos(rad(layer.stretchAngle)), ss = Math.sin(rad(layer.stretchAngle)), f = Math.max(0.01, layer.stretch);
    // Undo the stretch, then the turn, then the size, as the drawing does.
    const u = [sc * sc / f + ss * ss, sc * ss / f - sc * ss, sc * ss / f - sc * ss, ss * ss / f + sc * sc];
    const m = [(c * u[0] + s * u[2]) / width, (c * u[1] + s * u[3]) / width, (-s * u[0] + c * u[2]) / height, (-s * u[1] + c * u[3]) / height];
    const fold = t => { t = Math.abs(t) % 2; return t > 1 ? 2 - t : t; };
    const cell = t => Math.min(GRID - 1, Math.floor(fold(t) * GRID));
    const first = centre => centre + (Math.floor((-0.5 - centre) / size) + 0.5) * size;
    const blocks = [];
    for (let y = first(cy); y < 0.5; y += size) for (let x = first(cx); x < 0.5; x += size) {
      const dx = x - layer.x, dy = y - layer.y;
      blocks.push([x, y, photo.grid[cell(0.5 + m[2] * dx + m[3] * dy) * GRID + cell(0.5 + m[0] * dx + m[1] * dy)]]);
    }
    const groups = part => {
      const values = blocks.filter(part).map(block => block[2]).sort((a, b) => a - b);
      if (values.length < 6) return 3;
      const low = values[Math.floor(values.length * 0.04)], high = values[Math.ceil(values.length * 0.96) - 1];
      if (high - low < 0.12) return 1;
      const thirds = [0, 0, 0];
      for (const value of values) thirds[clamp(Math.floor((value - low) / (high - low) * 3), 0, 2)]++;
      const count = thirds.filter(share => share >= values.length * 0.12).length;
      // Blocks that are mostly black read as a few lights on nothing, whatever their groups.
      return values.filter(value => value < 0.1).length > values.length / 2 ? Math.min(count, 2) : count;
    };
    return Math.min(groups(() => true), groups(block => Math.abs(block[1]) <= 0.32), groups(block => Math.abs(block[0]) <= 0.25));
  }

  /** A dark ink and a lighter paper from a palette, far enough apart to read as dark and
   *  light without the black of a newspaper. `turn` steps through four kinds of print: the
   *  palette's strongest colour on pale paper, blue, the own colour on darker tinted paper,
   *  and green. Later turns start from the palette's next colours. */
  function inks(palette, turn = 0) {
    const ordered = palette.slice().sort((a, b) => chroma(b) - chroma(a));
    const strong = ordered.length ? ordered[Math.floor(turn / 4) % ordered.length] : [0.15, 0.2, 0.3];
    const grey = luminance(strong), dark = 0.26 / Math.max(0.26, grey);
    const ink = strong.map(c => clamp((grey + (c - grey) * 1.8) * dark, 0, 1));
    // Printed reds are brick, not signal red.
    ink[0] = Math.min(ink[0], Math.max(ink[1], ink[2]) + 0.26);
    const lightest = palette.reduce((a, b) => (luminance(b) > luminance(a) ? b : a), palette[0] || [1, 1, 1]);
    const pale = mixed(lightest, [0.98, 0.95, 0.88], 0.6);
    switch (turn % 4) {
      case 1: return [mixed(ink, [0.05, 0.17, 0.38], 0.75), mixed(pale, [0.88, 0.92, 0.93], 0.6)];
      case 2: return [mixed(ink, [0.05, 0.06, 0.1], 0.4), mixed(strong, [0.66, 0.66, 0.6], 0.7)];
      case 3: return [mixed(ink, [0.03, 0.24, 0.22], 0.75), mixed(pale, [0.76, 0.82, 0.74], 0.6)];
      default: return [ink, pale];
    }
  }

  // ---- full-bleed placement ---------------------------------------------------------------
  // A layer at scale 1 just fills the square unturned. It is centred at (x, y), turned by
  // `rotation` degrees and may be pulled `stretch` times longer along `stretchAngle`.
  const MARGIN = 1.02, FLAT = 0.17;
  // The side of a block at full strength, as a part of the square's side for each unit of `pixel`.
  const BLOCK = 0.12;
  const rad = degrees => degrees * Math.PI / 180;

  function minimumCoverScale(aspect, rotation, x, y, stretch = 1, stretchAngle = 0) {
    const width = Math.max(1, aspect), height = Math.max(1 / aspect, 1);
    const c = Math.cos(rad(rotation)), s = Math.sin(rad(rotation));
    const sc = Math.cos(rad(stretchAngle)), ss = Math.sin(rad(stretchAngle)), f = Math.max(1e-6, stretch);
    let needed = 0;
    for (const [px, py] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      let dx = px - x, dy = py - y;
      if (f !== 1) {
        const a = (sc * dx + ss * dy) / f, b = -ss * dx + sc * dy;
        dx = sc * a - ss * b; dy = ss * a + sc * b;
      }
      const u = c * dx + s * dy, v = -s * dx + c * dy;
      needed = Math.max(needed, 2 * Math.abs(u) / width, 2 * Math.abs(v) / height);
    }
    return needed;
  }

  /** Makes a layer cover the square with a little to spare. It keeps at least the scale asked
   *  for and pulls the centre back towards the middle as far as needed. */
  function fill(layer, aspect) {
    const needed = t => MARGIN * minimumCoverScale(aspect, layer.rotation, layer.x * t, layer.y * t, layer.stretch, layer.stretchAngle);
    const scale = Math.max(layer.scale, needed(0));
    let t = 1;
    if (needed(1) > scale) {
      let low = 0, high = 1;
      for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (needed(mid) <= scale) low = mid; else high = mid; }
      t = low;
    }
    layer.scale = scale; layer.x *= t; layer.y *= t;
  }

  // The album photographs are 640 pixels wide, so the zooms stop earlier than in the app,
  // where a crop may be enlarged four times.
  const MAX_SCALE = 3.3;
  function zoom(random) {
    const roll = random.unit();
    return roll < 0.22 ? 1 : roll < 0.64 ? random.value(1.15, 1.7) : random.value(1.8, 2.7);
  }
  /** Any angle occurs; small tilts and quarter turns are a little more likely than chance. */
  function angle(random) {
    const roll = random.unit();
    if (roll < 0.3) return random.value(-15, 15);
    if (roll < 0.45) return random.pick([90, 180, -90]) + random.value(-8, 8);
    return random.value(-180, 180);
  }
  /** A turned crop: `amount` times the scale that covers the square at that angle, with a
   *  point of the photograph moved to the middle. Zoomed crops try four points and keep the
   *  one with the clearest lights and darks, so a detail reads as shapes, not flat darkness.
   *  `fits` may refuse a crop; a refused one is kept only when every try was refused. */
  function place(layer, photo, amount, random, tries = amount > 1.15 ? 3 : 0, fits = null) {
    layer.rotation = angle(random);
    const cover = MARGIN * minimumCoverScale(photo.aspect, layer.rotation, 0, 0);
    layer.scale = Math.max(cover, Math.min(MAX_SCALE, cover * amount));
    // A layer that is already stretched is enlarged less, as the stretch enlarges it too.
    if (layer.stretch > 1.001) layer.scale = Math.min(layer.scale, Math.max(1, 4.5 / layer.stretch));
    const width = Math.max(1, photo.aspect) * layer.scale, height = Math.max(1 / photo.aspect, 1) * layer.scale;
    const c = Math.cos(rad(layer.rotation)), s = Math.sin(rad(layer.rotation));
    const reach = (Math.abs(c) + Math.abs(s)) / 2;
    // A point may lie too near the photograph's edge to be moved to the middle; `fill` then
    // pulls it back, and the crop is judged where it ends up.
    const settle = (u, v) => {
      layer.x = -(c * u - s * v); layer.y = -(s * u + c * v);
      fill(layer, photo.aspect);
      const cu = -(c * layer.x + s * layer.y), cv = -(-s * layer.x + c * layer.y);
      const score = valueStructure(photo, 0.5 + cu / width, 0.5 + cv / height, reach / width, reach / height);
      return { x: layer.x, y: layer.y, scale: layer.scale, score: fits && !fits(layer) ? score - 1 : score };
    };
    const point = () => settle(random.value(-0.5, 0.5) * width, random.value(-0.5, 0.5) * height);
    let best = point();
    // A crop that is still flat, or refused, after its tries gets a few more.
    for (let i = 0; i < tries || (tries > 0 && best.score < FLAT && i < tries + (fits ? 14 : 6)); i++) {
      const next = point();
      if (next.score > best.score) best = next;
    }
    layer.x = best.x; layer.y = best.y; layer.scale = best.scale;
  }

  // ---- stages ------------------------------------------------------------------------------
  // One choice per family of stages. Strong ones count 1, medium ones a half, fine ones nothing.
  const ODDS = {
    geometry: [["mirror", 0.25], ["stretch", 0.2]],
    layering: [["luminosity", 0.25], ["fade", 0.22], ["echo", 0.12], ["blend", 0.16]],
    colour: [["gradientMap", 0.24], ["paletteSwap", 0.18], ["posterize", 0.14], ["hue", 0.12]],
    surface: [["motionBlur", 0.2], ["zoomBlur", 0.08], ["grain", 0.12]]
  };
  const PARTS = ["geometry", "layering", "colour", "surface"];
  const STRONG = new Set(["mirror", "stretch", "luminosity", "gradientMap", "posterize", "motionBlur", "zoomBlur", "blendWild"]);
  const MEDIUM = new Set(["fade", "echo", "blend", "paletteSwap"]);
  const STRONG_LIMIT = 2, WEIGHT_LIMIT = 3, EXTRA_QUIET = 0.05;

  const stageNames = plan => PARTS.map(part => plan[part]).filter(name => name !== "none");
  const weight = names => names.reduce((sum, name) => sum + (STRONG.has(name) ? 1 : MEDIUM.has(name) ? 0.5 : 0), 0);
  const strongCount = names => names.filter(name => STRONG.has(name)).length;
  const overlap = (a, b) => PARTS.filter(part => a[part] === b[part] && a[part] !== "none").length;
  const planKey = plan => PARTS.map(part => plan[part]).join("/");

  /** One plan. A quiet plan has exactly one stage; the others have two to four within the budget. */
  function drawPlan(random, quiet) {
    const none = () => ({ geometry: "none", layering: "none", colour: "none", surface: "none" });
    const plan = none();
    if (quiet) {
      const part = random.weighted([["geometry", 0.2], ["layering", 0.35], ["colour", 0.35], ["surface", 0.1]]);
      plan[part] = random.weighted(ODDS[part]);
      return plan;
    }
    for (let attempt = 0; attempt < 200; attempt++) {
      const candidate = none();
      for (const part of PARTS) {
        const odds = ODDS[part], rest = Math.max(0, 1 - odds.reduce((sum, item) => sum + item[1], 0));
        candidate[part] = random.weighted(odds.concat([["none", rest]]));
      }
      const names = stageNames(candidate);
      if (names.length >= 2 && strongCount(names) <= STRONG_LIMIT && weight(names) <= WEIGHT_LIMIT - 0.5) return candidate;
    }
    return Object.assign(none(), { layering: "fade", colour: "paletteSwap" });
  }

  /** The six pictures that share a group: every family once, in a shuffled order, at least one
   *  quiet picture, no plan twice, and at most one stage shared between any two. */
  function group(index) {
    const families = makeRandom(index, 1).shuffle(FAMILIES);
    const random = makeRandom(index, 2);
    const plans = [], used = new Set(), quietSlot = random.next() % 6;
    for (let slot = 0; slot < 6; slot++) {
      const quiet = slot === quietSlot || random.unit() < EXTRA_QUIET;
      let best = null, bestScore = Infinity;
      for (let attempt = 0; attempt < 60; attempt++) {
        const candidate = drawPlan(random, quiet);
        let shared = 0;
        for (const earlier of plans) shared = Math.max(shared, overlap(candidate, earlier));
        const score = (used.has(planKey(candidate)) ? 10 : 0) + Math.max(0, shared - 1);
        if (score < bestScore) { best = candidate; bestScore = score; }
        if (score === 0) break;
      }
      best.quiet = quiet;
      plans.push(best); used.add(planKey(best));
    }
    return { families, plans };
  }

  function newLayer(photo) {
    return {
      photo, rotation: 0, scale: 1, x: 0, y: 0, stretch: 1, stretchAngle: 0,
      opacity: 1, blend: "normal", mask: "none", maskPosition: 0.5, maskSoftness: 0.15, maskAngle: 0, maskX: 0.5, maskY: 0.5
    };
  }
  const wrap = (value, half) => { let a = (value + half) % (2 * half); if (a < 0) a += 2 * half; return a - half; };
  const STRUCTURE_BLENDS = [["overlay", 3], ["hardLight", 2], ["luminosity", 1.5], ["color", 2], ["colorBurn", 1.5]];
  const WILD_BLENDS = [["difference", 1], ["exclusion", 1], ["colorDodge", 0.8]];

  function luminosityMask(layer, random) {
    layer.mask = random.pick(["bright", "dark"]);
    layer.maskPosition = random.value(0.35, 0.65); layer.maskSoftness = random.value(0.08, 0.2);
    layer.opacity = random.value(0.75, 1);
    layer.blend = random.weighted([["normal", 3], ["screen", 1]]);
  }
  function fade(layer, random) {
    if (random.unit() < 0.6) {
      layer.mask = "linear"; layer.maskAngle = random.value(-180, 180);
      layer.maskPosition = random.value(-0.15, 0.15); layer.maskSoftness = random.value(0.15, 0.35);
    } else {
      layer.mask = "radial"; layer.maskX = random.value(0.3, 0.7); layer.maskY = random.value(0.3, 0.7);
      layer.maskPosition = random.value(0.18, 0.38); layer.maskSoftness = random.value(0.1, 0.25);
    }
    layer.opacity = random.value(0.8, 1);
    layer.blend = random.weighted([["normal", 3], ["softLight", 1]]);
  }
  /** The base photograph again over itself, larger and turned. */
  function addEcho(recipe, photos, random) {
    const base = recipe.layers[0], photo = photos[base.photo];
    const echo = Object.assign({}, base, { mask: "none", stretch: 1, stretchAngle: 0, echo: true });
    echo.rotation = angle(random);
    echo.scale = Math.min(MAX_SCALE + 0.5, Math.max(1, base.scale) * random.value(1.3, 2.1));
    echo.x += random.value(-0.2, 0.2); echo.y += random.value(-0.2, 0.2);
    echo.opacity = random.value(0.3, 0.55);
    echo.blend = random.weighted([["normal", 1], ["softLight", 1], ["screen", 0.8], ["multiply", 0.6], ["overlay", 1]]);
    fill(echo, photo.aspect);
    recipe.layers.push(echo);
    return recipe.layers.length - 1;
  }

  /** Stops for a gradient map, dark to light, stretched to a clear range of values. */
  function mapStops(palette, middle) {
    const dark = mixed(palette[0], [0.02, 0.02, 0.03], 0.35);
    const light = mixed(palette[palette.length - 1], [0.98, 0.96, 0.9], 0.25);
    return middle ? [dark, middle, light] : [dark, light];
  }

  function applyStages(plan, recipe, picked, photos, sets, random) {
    const names = stageNames(plan);
    const roomForWild = strongCount(names) < STRONG_LIMIT;
    if (plan.layering === "echo") addEcho(recipe, photos, random);
    else if (plan.layering !== "none") {
      const target = recipe.layers.length > 1 ? 1 + random.next() % (recipe.layers.length - 1) : addEcho(recipe, photos, random);
      const layer = recipe.layers[target];
      if (plan.layering === "luminosity") luminosityMask(layer, random);
      else if (plan.layering === "fade") fade(layer, random);
      else {
        layer.mask = "none";
        layer.blend = random.weighted(STRUCTURE_BLENDS.concat(roomForWild ? WILD_BLENDS : []));
        const wild = WILD_BLENDS.some(item => item[0] === layer.blend);
        layer.opacity = wild ? random.value(0.3, 0.55) : random.value(0.45, 0.8);
      }
    }
    const fx = recipe.fx;
    if (plan.geometry === "mirror") {
      fx.symmetry = random.weighted([["vertical", 0.45], ["horizontal", 0.3], ["both", 0.25]]);
      fx.splitX = random.value(0.4, 0.6); fx.splitY = random.value(0.4, 0.6);
    } else if (plan.geometry === "stretch") {
      const others = recipe.layers.map((_, i) => i).filter(i => i > 0);
      const layer = recipe.layers[!others.length || random.unit() < 0.6 ? 0 : random.pick(others)];
      layer.stretch = random.value(1.5, 3);
      layer.stretchAngle = wrap(random.unit() < 0.5 ? random.pick([0, 90]) + random.value(-4, 4) : random.value(-90, 90), 90);
      layer.scale = Math.min(layer.scale, Math.max(1, 4.5 / layer.stretch));
      fill(layer, photos[layer.photo].aspect);
    }
    // Colours come from the base photograph. Most of the album is black and white, and a map
    // made from greys stays grey, so a grey base borrows the colours of a photograph that has some.
    const base = picked[0];
    const own = base.colourful || !sets.length ? base.colours : random.pick(sets).colours;
    const others = picked.slice(1).filter(p => p.colourful).map(p => p.colours).concat(sets.filter(s => s.colours !== own).map(s => s.colours));
    switch (plan.colour) {
      case "gradientMap": {
        fx.colour = "gradientMap";
        if (!base.colourful && sets.length && random.unit() < 0.5) fx.colours = inks(own, random.pick([0, 1, 2, 3, 5, 7]));
        else if (random.unit() < 0.5) fx.colours = mapStops(own);
        else {
          const middle = others.length && random.unit() < 0.5 ? random.pick(others)[random.pick([1, 2])] : own[random.pick([1, 2])];
          fx.colours = mapStops(own, middle);
        }
        fx.colourMix = random.unit() < 0.4 ? random.value(0.85, 1) : random.value(0.45, 0.75);
        break;
      }
      case "paletteSwap":
        fx.colour = "paletteSwap";
        fx.colours = others.length ? random.pick(others) : own.slice().reverse();
        fx.colourMix = random.value(0.55, 0.9);
        break;
      case "posterize":
        fx.colour = "posterize"; fx.levels = random.pick([4, 5, 6, 7]); fx.colourMix = random.value(0.4, 0.8);
        break;
      case "hue":
        // Greys have no hue to turn, so a black and white picture takes a tint of borrowed colours.
        if (!picked.some(p => p.colourful) && sets.length) { fx.colour = "paletteSwap"; fx.colours = own; fx.colourMix = random.value(0.4, 0.65); }
        else { fx.colour = "hue"; fx.hue = random.pick([-1, 1]) * random.value(8, 25); fx.colourMix = 1; }
        break;
    }
    switch (plan.surface) {
      case "motionBlur":
        fx.blur = "motion"; fx.blurAmount = random.value(0.02, 0.06);
        fx.blurAngle = random.unit() < 0.5 ? random.pick([0, 90]) : random.value(-90, 90);
        fx.blurMix = random.value(0.45, 0.8);
        break;
      case "zoomBlur":
        fx.blur = "zoom"; fx.blurAmount = random.value(0.02, 0.04); fx.blurMix = random.value(0.35, 0.6);
        break;
      case "grain":
        fx.grain = random.value(0.08, 0.16); fx.grainBlend = random.pick(["softLight", "overlay"]);
        break;
    }
  }

  // ---- composition --------------------------------------------------------------------------
  function seedOf(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? clamp(n, 0, MAX_SEED) : 0;
  }

  /** The recipe of picture `seed`. `family` overrides the one the seed's group gives it.
   *  `photos` are prepared photographs; a recipe names them by their place in that list.
   *  `count` is how many of them, from the start, the picture may draw from: photographs added
   *  to the end of the album later leave the pictures of earlier links as they were. */
  function compose(photos, seed, family, count) {
    seed = seedOf(seed);
    const album = photos.slice(0, clamp(Math.floor(Number(count)) || photos.length, 1, Math.max(1, photos.length)));
    const set = group(Math.floor(seed / 6)), slot = seed % 6;
    const plan = Object.assign({}, set.plans[slot]);
    family = FAMILIES.includes(family) ? family : set.families[slot];
    const random = makeRandom(seed, 3);
    const order = random.shuffle(album.map((_, i) => i));
    let indices = order.slice(0, Math.min(album.length, random.pick([2, 3])));
    const sets = album.filter(p => p.colourful);
    const recipe = {
      seed, family, plan, layers: [], pattern: null,
      warp: { wave: 0, wavelength: 3, twist: 0, bulge: 0, pixel: 0, x: 0, y: 0, saturation: 1, contrast: 1 },
      structure: { kind: "none", cell: 0.03, angle: 0, amount: 1, lines: false, reach: 0.25, waves: 1.5, squeeze: 0.5, inks: [] },
      fx: {
        symmetry: "none", splitX: 0.5, splitY: 0.5, colour: "none", colourMix: 0, colours: [], levels: 6, hue: 0,
        blur: "none", blurAmount: 0, blurAngle: 0, blurMix: 0.5, grain: 0, grainBlend: "softLight"
      }
    };
    if (!photos.length) return recipe;
    if (family === "slits" || family === "halftone" || family === "blocks") {
      // Strips, printed dots and blocks need clear lights and darks to work on, so the
      // photograph with the widest range of values that isn't dark all over becomes the base.
      const clarity = i => photos[i].spread + 0.6 * Math.min(photos[i].mean, 0.5);
      let clearest = 0;
      indices.forEach((index, i) => { if (clarity(index) > clarity(indices[clearest])) clearest = i; });
      indices = [indices[clearest]].concat(indices.filter((_, i) => i !== clearest));
    }
    const picked = indices.map(i => photos[i]);
    const colours = picked[0].colours;
    const paper = mixed(colours[colours.length - 1], [0.98, 0.96, 0.91], 0.5);
    const ink = random.pick(colours);
    recipe.layers = indices.map((index, i) => {
      const layer = newLayer(index);
      place(layer, photos[index], zoom(random), random);
      if (i > 0) { layer.opacity = random.value(0.2, 0.45); layer.blend = random.pick(["softLight", "screen", "normal"]); }
      return layer;
    });
    const pattern = (kind, opacity, blend, frequency, rotation) => ({ kind, opacity: Math.min(opacity, 0.3), blend, frequency, rotation, ink, paper });
    const warp = recipe.warp, base = recipe.layers[0];
    const grouped = crop => valueGroups(picked[0], crop, warp.pixel * BLOCK, warp.x, warp.y) >= 3;
    warp.x = random.value(-0.2, 0.2); warp.y = random.value(-0.2, 0.2);
    warp.saturation = random.value(0.8, 1.25);
    switch (family) {
      case "flow":
        recipe.pattern = pattern(random.pick(["dots", "noise"]), random.value(0.12, 0.26), "softLight", random.value(4, 17), random.value(-80, 80));
        warp.wave = random.value(0.17, 0.4); warp.wavelength = random.value(1.4, 4.5);
        warp.twist = random.value(-0.4, 0.4);
        break;
      case "vortex":
        recipe.pattern = pattern("rings", random.value(0.14, 0.28), "softLight", random.value(4, 12), 0);
        warp.twist = random.pick([-1, 1]) * random.value(1.2, 2.7);
        warp.bulge = random.value(-0.25, 0.4); warp.wave = random.value(0, 0.08);
        break;
      case "blocks":
        warp.pixel = random.value(0.45, 0.95); warp.contrast = random.value(1.02, 1.18);
        place(base, picked[0], random.value(1.3, 2.2), random, 7, grouped);
        recipe.pattern = pattern("checker", random.value(0.1, 0.24), "softLight", random.value(3, 9), random.pick([0, 45]));
        break;
      case "halftone":
        place(base, picked[0], random.value(1, 2.1), random, 5);
        recipe.structure = Object.assign(recipe.structure, {
          kind: "halftone", cell: 1 / random.value(15, 38), lines: random.unit() < 0.35,
          angle: random.pick([0, 15, 30, 45, -30, 75]) + random.value(-4, 4), amount: random.value(0.5, 0.9)
        });
        warp.saturation = random.value(0.75, 1.05);
        warp.wave = random.pick([0, random.value(0.05, 0.2)]); warp.contrast = random.value(1, 1.1);
        break;
      case "slits":
        recipe.layers.forEach((layer, i) => {
          place(layer, picked[i], random.value(1, 1.8), random, i ? 3 : 5);
          if (i > 0) layer.blend = random.pick(["softLight", "screen"]);
        });
        recipe.structure = Object.assign(recipe.structure, {
          kind: "slits", cell: 1 / random.value(18, 64), reach: random.value(0.22, 0.42), waves: random.value(0.6, 2.6),
          squeeze: random.value(0.25, 0.7), angle: random.unit() < 0.7 ? random.pick([0, 90]) : random.value(-60, 60)
        });
        // Contrast darkens everything below middle grey, so a dark photograph gets less of it.
        warp.contrast = 1 + random.value(0.5, 1) * Math.min(0.3, Math.max(0.04, picked[0].mean - 0.25));
        warp.saturation = random.value(1.1, 1.45);
        break;
      case "mosaic":
        place(base, picked[0], random.value(1.2, 2.3), random, 5);
        recipe.structure = Object.assign(recipe.structure, {
          kind: "mosaic", cell: 1 / random.value(16, 46), squeeze: random.value(0.3, 0.9), angle: random.value(-90, 90)
        });
        warp.wave = random.value(0, 0.12); warp.contrast = random.value(1, 1.06);
        break;
    }
    // Blur smears strips and printed lines into streaks.
    const smears = family === "slits" || (family === "halftone" && recipe.structure.lines);
    if (smears && plan.surface !== "grain") plan.surface = "none";
    applyStages(plan, recipe, picked, photos, sets, random);
    // A stretch changes what the base shows, so a stretched base of blocks is placed again.
    if (family === "blocks" && base.stretch > 1.001) place(base, picked[0], random.value(1.3, 2.2), random, 7, grouped);
    // A strong blur would dissolve the cells and blocks again.
    if (family === "mosaic" || family === "blocks") recipe.fx.blurMix *= 0.5;
    // A photograph marked `cool` is all soft pale folds, which read as bare skin once they are
    // toned warm. A picture with it reads every photograph in black and white and prints in
    // blue or green, or not at all.
    const fx = recipe.fx, cool = picked.some(p => p.cool), grey = cool || !picked.some(p => p.colourful);
    recipe.turn = cool ? random.pick([1, 3]) : random.pick([0, 0, 1, 1, 2, 3]);
    const inkSet = sets.length ? random.pick(sets).colours : colours;
    const print = () => { fx.colour = "gradientMap"; fx.colours = inks(inkSet, recipe.turn); fx.colourMix = random.value(0.7, 1); recipe.inked = true; };
    const tint = (low, high = 0.95) => { fx.colour = "paletteSwap"; fx.colours = inks(inkSet, recipe.turn); fx.colourMix = clamp(fx.colourMix, low, high); };
    const room = () => { const made = stagesOf(recipe); return strongCount(made) < STRONG_LIMIT && weight(made) <= WEIGHT_LIMIT - 1; };
    if (cool) {
      recipe.mono = true;
      if (fx.colour === "gradientMap") fx.colours = inks(inkSet, recipe.turn);
      else if (fx.colour === "paletteSwap") tint(0.5);
      else if (fx.colour === "hue") tint(0.5, 0.65);
    }
    if ((grey || !picked[0].colourful) && sets.length && family === "mosaic") {
      // Cells in plain greys look like a print that lost its ink, so a mosaic on a grey base
      // always gets some: two inks where the budget of strong stages has room, a tint where
      // it has none.
      if (fx.colour === "posterize") print();
      else if (fx.colour === "paletteSwap" || fx.colour === "hue") tint(0.75);
      else if (fx.colour === "none") {
        if (!room()) { fx.blur = "none"; fx.blurAmount = 0; }
        if (room()) print(); else tint(random.value(0.75, 0.95));
      }
    } else if (grey && fx.colour === "none" && room() && sets.length && family !== "halftone" && random.unit() < 0.7) {
      // A picture made only of black and white photographs is printed in two inks more often
      // than not, as long as the budget of strong stages has room for it.
      print();
    }
    if (family === "halftone") {
      const treated = (fx.colour === "gradientMap" || fx.colour === "paletteSwap") && fx.colourMix > 0.001 && fx.colours.length >= 2;
      const source = treated ? fx.colours : grey ? inkSet : picked.reduce((all, p) => all.concat(p.colours), []);
      recipe.structure.inks = inks(source, recipe.turn);
    }
    return recipe;
  }

  /** The stages a recipe has, read back from it, as the app does to check its budget. */
  function stagesOf(recipe) {
    const names = [], fx = recipe.fx;
    if (fx.symmetry !== "none") names.push("mirror");
    if (recipe.layers.some(layer => layer.stretch > 1.001)) names.push("stretch");
    const layering = new Set();
    recipe.layers.forEach((layer, i) => {
      if (i === 0) return;
      if (layer.echo) layering.add("echo");
      if (layer.mask === "bright" || layer.mask === "dark") layering.add("luminosity");
      else if (layer.mask === "linear" || layer.mask === "radial") layering.add("fade");
      else if (!layer.echo && WILD_BLENDS.some(item => item[0] === layer.blend)) layering.add("blendWild");
      else if (!layer.echo && STRUCTURE_BLENDS.some(item => item[0] === layer.blend)) layering.add("blend");
    });
    names.push(...Array.from(layering).sort());
    if (fx.colour !== "none" && fx.colourMix > 0.001) names.push(fx.colour);
    if (fx.blur !== "none" && fx.blurAmount > 0.0001 && fx.blurMix > 0.001) names.push(fx.blur === "motion" ? "motionBlur" : "zoomBlur");
    if (fx.grain > 0.001) names.push("grain");
    return names;
  }

  // ---- settings -----------------------------------------------------------------------------
  const DEFAULTS = Object.freeze({ seed: 0, family: "any", colour: "own", strength: 100, bend: [0, 0, 0, 0] });
  const STRENGTH = Object.freeze({ min: 0, max: 175, step: 5 });

  /** The recipe as the controls change it. Strength scales what bends, breaks up or smears
   *  the photographs; at 0 only the layered crops are left. `colour` is "own", "values" or
   *  the place of a colourful photograph among `photos`. */
  function adjust(recipe, settings, photos) {
    const out = JSON.parse(JSON.stringify(recipe));
    const v = clamp(Number(settings.strength), STRENGTH.min, STRENGTH.max) / 100;
    const warp = out.warp, structure = out.structure, fx = out.fx;
    warp.wave *= v; warp.twist *= v;
    warp.bulge = clamp(warp.bulge * v, -0.9, 0.9);
    warp.pixel = Math.min(1, warp.pixel * v);
    if (structure.kind === "slits") {
      structure.reach = Math.min(0.5, structure.reach * v);
      structure.squeeze = Math.max(0.1, 1 - (1 - structure.squeeze) * v);
    } else if (structure.kind === "mosaic") structure.cell = Math.min(0.1, structure.cell * v);
    else if (structure.kind === "halftone") structure.amount = Math.min(1, structure.amount * v);
    if (v < 0.01) fx.symmetry = "none";
    fx.blurAmount = Math.min(0.1, fx.blurAmount * v);
    out.layers.forEach((layer, i) => {
      if (layer.stretch === 1) return;
      const made = recipe.layers[i];
      layer.stretch = Math.min(4.5, Math.max(1, 1 + (made.stretch - 1) * v));
      layer.scale = made.scale; layer.x = made.x; layer.y = made.y;
      fill(layer, photos[layer.photo].aspect);
    });
    out.values = settings.colour === "values";
    const set = photos[Number(settings.colour)];
    if (settings.colour !== "own" && !out.values && set) {
      const middle = set.colours[1 + recipe.seed % 2];
      fx.colours = recipe.inked || recipe.mono || fx.colours.length === 2 ? inks(set.colours, recipe.turn) : mapStops(set.colours, middle);
      fx.colourMix = fx.colour === "gradientMap" ? Math.max(fx.colourMix, 0.7) : 0.85;
      fx.colour = "gradientMap";
      if (structure.kind === "halftone") structure.inks = inks(set.colours, recipe.turn);
    }
    const bend = (settings.bend || DEFAULTS.bend).map(Number);
    out.bend = bend.length === 4 && bend.every(Number.isFinite) ? bend.map(n => clamp(n, -1.5, 1.5)) : DEFAULTS.bend.slice();
    return out;
  }

  // ---- words --------------------------------------------------------------------------------
  const WORDS = {
    mirror: "mirror", stretch: "stretch", luminosity: "double exposure", fade: "fade", echo: "echo",
    blend: "blend", blendWild: "wild blend", paletteSwap: "borrowed colours", posterize: "value bands",
    hue: "hue shift", motionBlur: "motion blur", zoomBlur: "zoom blur", grain: "grain"
  };
  /** One line for the label: the number, the family and the stages, in a painter's words. */
  function describe(adjusted) {
    const names = stagesOf(adjusted).map(name => {
      if (name === "gradientMap") return adjusted.fx.colours.length === 2 ? "two inks" : "three inks";
      return WORDS[name];
    });
    if (adjusted.values) names.push("values only");
    return ["no. " + adjusted.seed, adjusted.family].concat(names.length ? [names.join(", ")] : []).join(" · ");
  }

  // ---- the address --------------------------------------------------------------------------
  // #n=1042&f=vortex&a=25&c=3&s=120&b=0.1,-0.2,0.3,0.05, with only what differs from the
  // defaults. `a` is how many album photographs the picture draws from.
  function parseAddress(hash, photos) {
    const params = new URLSearchParams(String(hash || "").replace(/^#/, ""));
    const settings = { seed: DEFAULTS.seed, family: "any", colour: "own", strength: 100, bend: [0, 0, 0, 0] };
    const album = /^\d{1,4}$/.test(params.get("a") || "") ? Number(params.get("a")) : ALBUM_SIZE;
    settings.album = clamp(album, 1, Math.max(1, photos.length));
    settings.hasSeed = /^\d{1,7}$/.test(params.get("n") || "");
    if (settings.hasSeed) settings.seed = seedOf(params.get("n"));
    if (FAMILIES.includes(params.get("f"))) settings.family = params.get("f");
    const colour = params.get("c");
    if (colour === "values") settings.colour = "values";
    else if (/^\d{1,3}$/.test(colour || "") && photos[Number(colour)] && photos[Number(colour)].colourful) settings.colour = String(Number(colour));
    const strength = Number(params.get("s"));
    if (params.has("s") && Number.isFinite(strength)) {
      settings.strength = clamp(Math.round(strength / STRENGTH.step) * STRENGTH.step, STRENGTH.min, STRENGTH.max);
    }
    const bend = (params.get("b") || "").split(",").map(Number);
    if (bend.length === 4 && bend.every(Number.isFinite)) settings.bend = bend.map(n => round(clamp(n, -1.5, 1.5), 3));
    return settings;
  }
  function formatAddress(settings) {
    const parts = ["n=" + seedOf(settings.seed)];
    if (FAMILIES.includes(settings.family)) parts.push("f=" + settings.family);
    if (settings.album && Number(settings.album) !== ALBUM_SIZE) parts.push("a=" + Number(settings.album));
    if (settings.colour !== "own") parts.push("c=" + settings.colour);
    if (Number(settings.strength) !== 100) parts.push("s=" + Number(settings.strength));
    if (settings.bend && settings.bend.some(n => Math.abs(n) >= 0.0005)) parts.push("b=" + settings.bend.map(n => round(n, 3)).join(","));
    return "#" + parts.join("&");
  }

  return {
    FAMILIES, MAX_SEED, ALBUM_SIZE, BLOCK, DEFAULTS, STRENGTH, STRONG_LIMIT, WEIGHT_LIMIT, valueGroups,
    analyse, prepare, compose, adjust, describe, stagesOf, group, inks, hex, luminance,
    minimumCoverScale, parseAddress, formatAddress, seedOf, makeRandom,
    budget: names => ({ strong: strongCount(names), weight: weight(names) })
  };
});
