/* Paint mixing for /paint: Kubelka-Munk two-constant theory over 31 wavelengths, 400 to 700 nm.
   Each tube has an absorption curve K and a scattering curve S per part of paint. A mixture adds
   them part by part, and K/S gives the reflectance of an opaque dry layer. The page loads this as
   window.PaintMix; scripts/test-paint-mix.mjs loads the same file in node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PaintMix = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BANDS = 31;
  // CIE 1931 2° observer and illuminant D65 at 400, 410 … 700 nm.
  const CMF_X = [0.01431, 0.04351, 0.13438, 0.2839, 0.34828, 0.3362, 0.2908, 0.19536, 0.09564, 0.03201, 0.0049, 0.0093, 0.06327, 0.1655, 0.2904, 0.43345, 0.5945, 0.7621, 0.9163, 1.0263, 1.0622, 1.0026, 0.85445, 0.6424, 0.4479, 0.2835, 0.1649, 0.0874, 0.04677, 0.0227, 0.011359];
  const CMF_Y = [0.000396, 0.00121, 0.004, 0.0116, 0.023, 0.038, 0.06, 0.09098, 0.13902, 0.20802, 0.323, 0.503, 0.71, 0.862, 0.954, 0.99495, 0.995, 0.952, 0.87, 0.757, 0.631, 0.503, 0.381, 0.265, 0.175, 0.107, 0.061, 0.032, 0.017, 0.00821, 0.004102];
  const CMF_Z = [0.06785, 0.2074, 0.6456, 1.3856, 1.74706, 1.77211, 1.6692, 1.28764, 0.81295, 0.46518, 0.272, 0.1582, 0.07825, 0.04216, 0.0203, 0.00875, 0.0039, 0.0021, 0.00165, 0.0011, 0.0008, 0.00034, 0.00019, 0.00005, 0.00002, 0, 0, 0, 0, 0, 0];
  const D65 = [82.7549, 91.486, 93.4318, 86.6823, 104.865, 117.008, 117.812, 114.861, 115.923, 108.811, 109.354, 107.802, 104.79, 107.689, 104.405, 104.046, 100, 96.3342, 95.788, 88.6856, 90.0062, 89.5991, 87.6987, 83.2886, 83.6992, 80.0268, 80.2146, 82.2778, 78.2842, 69.7213, 71.6091];
  // Weights scaled so a perfect white lands exactly on the sRGB white point.
  const WHITE = [0.95047, 1, 1.08883];
  const weights = [CMF_X, CMF_Y, CMF_Z].map((cmf, axis) => {
    const raw = cmf.map((value, i) => value * D65[i]);
    const sum = raw.reduce((a, b) => a + b, 0);
    return raw.map(value => value * WHITE[axis] / sum);
  });

  // Reflectance inside an opaque layer from absorption K and scattering S.
  const reflectance = (k, s) => { const q = k / s; return 1 + q - Math.sqrt(q * q + 2 * q); };
  // The same relation read backwards: K/S from a reflectance inside the layer.
  const ratio = r => (1 - r) * (1 - r) / (2 * r);
  /* Saunderson's correction for the paint's surface. K1 of the light bounces off the top without meeting
     pigment, and K2 of the light on its way out is turned back in. Without it the few percent every dark
     paint reflects are counted as pigment. The page shows a satin film looked at away from its glare, as
     Amsterdam acrylic dries: K1 is nine tenths of the darkest of Okumura's (2005) gloss-varnished Golden
     drawdowns, measured with the gloss excluded, and K2 is his 0.6. A dead matte film has K1 near 0.03
     and looks lighter and duller. */
  const K1 = 0.0034, K2 = 0.6;
  const surface = (r, k1 = K1, k2 = K2) => k1 + (1 - k1) * (1 - k2) * r / (1 - k2 * r);
  const interior = (r, k1 = K1, k2 = K2) => (r - k1) / ((1 - k1) * (1 - k2) + k2 * (r - k1));

  // tubes: [{k, s}], parts: amounts of each. Returns the mixture's XYZ under D65, seen through the given surface.
  function mixXyz(tubes, parts, k1 = K1, k2 = K2) {
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < BANDS; i++) {
      let k = 0, s = 0;
      for (let t = 0; t < tubes.length; t++) { k += parts[t] * tubes[t].k[i]; s += parts[t] * tubes[t].s[i]; }
      const r = surface(reflectance(k, s), k1, k2);
      x += r * weights[0][i]; y += r * weights[1][i]; z += r * weights[2][i];
    }
    return [x, y, z];
  }

  function spectrumXyz(r) {
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < BANDS; i++) { x += r[i] * weights[0][i]; y += r[i] * weights[1][i]; z += r[i] * weights[2][i]; }
    return [x, y, z];
  }

  const labF = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  function xyzToLab([x, y, z]) {
    const fx = labF(x / WHITE[0]), fy = labF(y / WHITE[1]), fz = labF(z / WHITE[2]);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  const decode = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const encode = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  // Linear-light sRGB (0 to 1) to XYZ and back.
  const linearToXyz = ([r, g, b]) => [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b];
  const xyzToLinear = ([x, y, z]) => [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z];
  // 8-bit sRGB to Lab, and XYZ to 8-bit sRGB clipped to what a screen can show.
  const srgbToLab = rgb => xyzToLab(linearToXyz(rgb.map(v => decode(v / 255))));
  const xyzToSrgb = xyz => xyzToLinear(xyz).map(v => Math.round(255 * encode(Math.min(1, Math.max(0, v)))));

  // CIEDE2000 colour difference. About 1 is the smallest step most people can see side by side.
  // kl above 1 counts a difference in lightness for less, as the formula's 2:1:1 form does.
  function deltaE(a, b, kl = 1) {
    const rad = Math.PI / 180;
    const c1 = Math.hypot(a[1], a[2]), c2 = Math.hypot(b[1], b[2]);
    const cm = (c1 + c2) / 2;
    const g = 0.5 * (1 - Math.sqrt(Math.pow(cm, 7) / (Math.pow(cm, 7) + 6103515625)));
    const a1 = (1 + g) * a[1], a2 = (1 + g) * b[1];
    const cp1 = Math.hypot(a1, a[2]), cp2 = Math.hypot(a2, b[2]);
    const hue = (x, y) => { const h = Math.atan2(y, x) / rad; return h < 0 ? h + 360 : h; };
    const h1 = cp1 ? hue(a1, a[2]) : 0, h2 = cp2 ? hue(a2, b[2]) : 0;
    const dL = b[0] - a[0], dC = cp2 - cp1;
    let dh = 0;
    if (cp1 && cp2) { dh = h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
    const dH = 2 * Math.sqrt(cp1 * cp2) * Math.sin(dh / 2 * rad);
    const lm = (a[0] + b[0]) / 2, cpm = (cp1 + cp2) / 2;
    let hm = h1 + h2;
    if (cp1 && cp2) hm = Math.abs(h1 - h2) <= 180 ? hm / 2 : (hm + (hm < 360 ? 360 : -360)) / 2;
    const t = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) +
      0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
    const sl = 1 + 0.015 * (lm - 50) * (lm - 50) / Math.sqrt(20 + (lm - 50) * (lm - 50));
    const sc = 1 + 0.045 * cpm, sh = 1 + 0.015 * cpm * t;
    const rc = 2 * Math.sqrt(Math.pow(cpm, 7) / (Math.pow(cpm, 7) + 6103515625));
    const rt = -Math.sin(2 * 30 * Math.exp(-Math.pow((hm - 275) / 25, 2)) * rad) * rc;
    return Math.sqrt(Math.pow(dL / (kl * sl), 2) + Math.pow(dC / sc, 2) + Math.pow(dH / sh, 2) + rt * (dC / sc) * (dH / sh));
  }

  /* Recipes. A recipe is whole parts of at most four tubes, where a part is an amount of paint as
     squeezed out, so a strong pigment such as phthalo gets a small number next to a weak one.
     A tube that needs well under one part is "a touch", counted as a quarter part. */
  const MAX_TUBES = 4;
  const MAX_PARTS = 12;   // the most parts of any one tube
  const TOUCH = 0.25;
  const BEAM = 14;        // pairs that get a third tube tried on them
  const PART_COST = 0.1;  // CIEDE2000 units a recipe may give up for each part it saves,
  const TUBE_COST = 0.5;  // and for each tube it leaves out: the simpler recipe wins when the loss is hard to see
  const CLOSE = 2;        // a mix this near its target is reported as a match,
  const NEAR = 5;         // and one further than this as a different colour
  /* When no mix comes near, the solver looks again with lightness counted at half weight. The plain formula
     forgives a loss of strength in a vivid colour more easily than a step in lightness, so it answers a
     saturated orange with ochre of the right value. A painter reaches for yellow and red: the second
     search keeps the hue and as much strength as the tubes have, and gives way on lightness. */
  const LIGHTNESS = 2;

  const gcd = (a, b) => b ? gcd(b, a % b) : a;

  // target: Lab. tubes: [{k, s, ...}]. Returns {parts: [{tube, parts}], lab, rgb, error}, or null without tubes.
  function solve(target, tubes) {
    if (!tubes.length) return null;
    let chosen = search(target, tubes, 1);
    if (deltaE(chosen.lab, target) > NEAR) chosen = search(target, tubes, LIGHTNESS);
    return {
      parts: chosen.set.map((tube, i) => ({tube, parts: chosen.parts[i]})).sort((a, b) => b.parts - a.parts),
      lab: chosen.lab,
      rgb: xyzToSrgb(chosen.xyz),
      error: deltaE(chosen.lab, target),
    };
  }

  // The recipe that costs least, with a lightness difference divided by kl.
  function search(target, tubes, kl) {
    const error = (set, weights) => deltaE(xyzToLab(mixXyz(set, weights)), target, kl);

    // Best continuous proportions for one set of tubes: the first weight stays 1, the rest move in log steps.
    function proportions(set, weights) {
      let best = error(set, weights);
      for (let step = 1; step > 0.04; step /= 2) {
        for (let moved = true, rounds = 0; moved && rounds < 8; rounds++) {
          moved = false;
          for (let i = 1; i < weights.length; i++) for (const factor of [Math.exp(step), Math.exp(-step)]) {
            const before = weights[i];
            weights[i] = Math.min(1e4, Math.max(1e-4, before * factor));
            const value = error(set, weights);
            if (value < best) { best = value; moved = true; } else weights[i] = before;
          }
        }
      }
      return {weights, error: best};
    }

    // Add one more tube to each base, closest bases first, starting it as a touch and as the main part.
    function grow(bases) {
      const seen = new Set();
      const grown = [];
      for (const base of bases) for (let i = 0; i < tubes.length; i++) {
        if (base.index.includes(i)) continue;
        const index = [...base.index, i];
        const key = index.slice().sort((a, b) => a - b).join();
        if (seen.has(key)) continue;
        seen.add(key);
        const set = index.map(j => tubes[j]);
        const results = [0.1, 5].map(share => proportions(set, [...base.weights, share]));
        grown.push({index, ...(results[0].error < results[1].error ? results[0] : results[1])});
      }
      return grown.sort((a, b) => a.error - b.error);
    }
    // Every single tube and pair. A third tube is tried on the pairs that came closest, a fourth on the
    // closest triples: with thirty tubes switched on, every triple would take too long while a finger drags.
    const singles = tubes.map((tube, i) => ({index: [i], weights: [1], error: error([tube], [1])})).sort((a, b) => a.error - b.error);
    const pairs = grow(singles);
    const triples = grow(pairs.slice(0, BEAM));
    const fours = MAX_TUBES > 3 ? grow(triples.slice(0, 6)) : [];

    // Whole-part versions of the closest candidates, from the fewest parts up.
    const recipes = [];
    const tried = new Set();
    for (const candidate of [...singles, ...pairs.slice(0, 16), ...triples.slice(0, 16), ...fours.slice(0, 8)]) {
      const set = candidate.index.map(i => tubes[i]);
      const largest = Math.max(...candidate.weights);
      for (let scale = 1; scale <= MAX_PARTS; scale++) {
        let parts = candidate.weights.map(weight => { const amount = weight / largest * scale; return amount >= 0.625 ? Math.round(amount) : TOUCH; });
        if (!parts.includes(TOUCH)) { const divisor = parts.reduce(gcd); parts = parts.map(part => part / divisor); }
        const key = candidate.index.join() + ':' + parts.join();
        if (tried.has(key)) continue;
        tried.add(key);
        const xyz = mixXyz(set, parts);
        const lab = xyzToLab(xyz);
        recipes.push({set, parts, xyz, lab, error: deltaE(lab, target, kl), total: parts.reduce((a, b) => a + b, 0)});
      }
    }
    const cost = recipe => recipe.error + PART_COST * recipe.total + TUBE_COST * recipe.set.length;
    return recipes.reduce((a, b) => cost(b) < cost(a) ? b : a);
  }

  /* How a mix misses its target, in a painter's words. level is 'close' (hard to tell apart),
     'near' (visible side by side) or 'far' (a different colour); words lists up to two ways the mix differs. */
  function describe(target, mix) {
    const distance = deltaE(target, mix);
    const chroma = Math.hypot(target[1], target[2]);
    const da = mix[1] - target[1], db = mix[2] - target[2];
    // Split the colour shift into more or less saturation and a turn of hue.
    const radial = chroma > 1e-6 ? (da * target[1] + db * target[2]) / chroma : Math.hypot(da, db);
    const ta = chroma > 1e-6 ? da - radial * target[1] / chroma : 0, tb = chroma > 1e-6 ? db - radial * target[2] / chroma : 0;
    // A turn of hue is named by the neighbour it moves towards: an orange turns redder or yellower.
    // A near-grey target has no hue to turn, so its shift is named by its larger axis.
    let hue = Math.abs(ta) > Math.abs(tb) ? (ta > 0 ? 'redder' : 'greener') : (tb > 0 ? 'yellower' : 'bluer');
    if (chroma >= 8) {
      const stops = [[25, 'redder'], [90, 'yellower'], [160, 'greener'], [270, 'bluer'], [385, 'redder']];
      const angle = ((Math.atan2(target[2], target[1]) * 180 / Math.PI - 25) % 360 + 360) % 360 + 25;
      const next = stops.findIndex(([stop]) => angle < stop);
      hue = stops[target[1] * mix[2] - target[2] * mix[1] > 0 ? next : next - 1][1];
    }
    const shifts = [
      [Math.abs(mix[0] - target[0]), mix[0] > target[0] ? 'lighter' : 'darker'],
      [Math.abs(radial), radial > 0 ? 'more vivid' : 'duller'],
      [Math.hypot(ta, tb), hue],
    ].filter(([size]) => size >= 2).sort((a, b) => b[0] - a[0]);
    return {level: distance <= CLOSE ? 'close' : distance <= NEAR ? 'near' : 'far', words: shifts.slice(0, 2).map(([, word]) => word)};
  }

  return {BANDS, TOUCH, SURFACE: [K1, K2], reflectance, ratio, surface, interior, mixXyz, spectrumXyz, xyzToLab, srgbToLab, xyzToSrgb, deltaE, solve, describe};
});
