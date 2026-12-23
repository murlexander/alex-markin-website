/* meld for the browser: the drawing.
 *
 * Takes a recipe from meld-recipe.js and draws it with WebGL2. Core Image in the app runs a
 * chain of filters over a finished composite; here every screen pixel walks that chain
 * backwards to find where in the photographs it comes from, so slits, cells, blocks and dots
 * stay sharp at any size while the 640-pixel photographs underneath are only ever enlarged.
 *
 * Passes: a small copy of the whole square (for the stages that need a picture's surroundings:
 * blur, value bands, the tone of a halftone, and how light the picture is), an optional blur
 * of that copy, the picture itself, and a last pass that shows it, fading from the one before.
 * The small copy is the whole square on every screen, so a link gives a wide and a tall
 * screen the same picture, cropped to each.
 */
(function (root) {
  "use strict";

  const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColour;
`;

  // Shared by the passes: colour, sampling and blends. Everything is linear light, as in the app.
  const COMMON = `
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) {
  ivec2 i = ivec2(floor(p));
  uint x = uint(i.x) * 0x9E3779B1u ^ (uint(i.y) * 0x85EBCA77u + 0xC2B2AE3Du);
  x ^= x >> 15; x *= 0x2C1B3C6Du; x ^= x >> 12; x *= 0x297A2D39u; x ^= x >> 15;
  return float(x >> 8) / 16777216.0;
}
vec4 cubic(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x, y = s.y - 4.0 * s.x, z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) / 6.0;
}
// A smooth enlargement: bilinear steps show as diamonds once a photograph is ten times its size.
vec4 bicubic(sampler2D t, vec2 uv, float lod) {
  vec2 size = vec2(textureSize(t, int(lod)));
  vec2 c = uv * size - 0.5;
  vec2 f = fract(c);
  c -= f;
  vec4 xc = cubic(f.x), yc = cubic(f.y);
  vec4 at = c.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 off = (at + vec4(xc.yw, yc.yw) / s) / size.xxyy;
  float sx = s.x / (s.x + s.y), sy = s.z / (s.z + s.w);
  return mix(mix(textureLod(t, off.yw, lod), textureLod(t, off.xw, lod), sx),
             mix(textureLod(t, off.yz, lod), textureLod(t, off.xz, lod), sx), sy);
}
vec3 softer(sampler2D t, vec2 uv, float lod) {
  float low = floor(lod);
  return mix(bicubic(t, uv, low).rgb, bicubic(t, uv, low + 1.0).rgb, lod - low);
}
vec3 setLum(vec3 c, float l) {
  c += l - lum(c);
  float m = lum(c), low = min(min(c.r, c.g), c.b), high = max(max(c.r, c.g), c.b);
  if (low < 0.0) c = m + (c - m) * m / (m - low);
  if (high > 1.0) c = m + (c - m) * (1.0 - m) / (high - m);
  return c;
}
vec3 hardLight(vec3 b, vec3 s) { return mix(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, step(s, vec3(0.5))); }
vec3 blend(int mode, vec3 b, vec3 s) {
  b = clamp(b, 0.0, 1.0); s = clamp(s, 0.0, 1.0);
  if (mode == 1) {
    vec3 d = mix(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25)));
    return mix(b + (2.0 * s - 1.0) * (d - b), b - (1.0 - 2.0 * s) * b * (1.0 - b), step(s, vec3(0.5)));
  }
  if (mode == 2) return b + s - b * s;
  if (mode == 3) return b * s;
  if (mode == 4) return hardLight(s, b);
  if (mode == 5) return hardLight(b, s);
  if (mode == 6) return setLum(b, lum(s));
  if (mode == 7) return setLum(s, lum(b));
  if (mode == 8) return 1.0 - min(vec3(1.0), (1.0 - b) / max(s, vec3(0.004)));
  if (mode == 9) return abs(b - s);
  if (mode == 10) return b + s - 2.0 * b * s;
  if (mode == 11) return min(vec3(1.0), b / max(1.0 - s, vec3(0.004)));
  return s;
}
`;

  // The picture before its whole-picture stages: where a point comes from, and what is there.
  const SCENE = `
uniform vec2 uExtent;
uniform sampler2D uTex0, uTex1, uTex2, uTex3;
uniform int uCount;
uniform vec3 uMa[4], uMb[4];
uniform vec4 uLa[4], uLb[4], uLc[4];
uniform vec4 uPat;
uniform float uPixel;
uniform vec2 uPatTurn;
uniform vec3 uPatInk, uPatPaper;
uniform vec4 uBend;
uniform float uBendR;
uniform vec3 uMirror;
uniform vec4 uWarp;
uniform vec3 uCentre;
uniform vec4 uSt, uSt2;
uniform float uMono;

vec3 layer(int i, vec2 p) {
  vec2 uv = vec2(dot(uMa[i], vec3(p, 1.0)), dot(uMb[i], vec3(p, 1.0)));
  float lod = uLa[i].w;
  if (i == 0) return lod > 0.5 ? textureLod(uTex0, uv, lod).rgb : bicubic(uTex0, uv, 0.0).rgb;
  if (i == 1) return lod > 0.5 ? textureLod(uTex1, uv, lod).rgb : bicubic(uTex1, uv, 0.0).rgb;
  if (i == 2) return lod > 0.5 ? textureLod(uTex2, uv, lod).rgb : bicubic(uTex2, uv, 0.0).rgb;
  return lod > 0.5 ? textureLod(uTex3, uv, lod).rgb : bicubic(uTex3, uv, 0.0).rgb;
}
// A faint texture over the photographs: dots, checks, rings or noise.
float pattern(vec2 p) {
  vec2 q = vec2(dot(p, uPatTurn), dot(p, vec2(-uPatTurn.y, uPatTurn.x))) / uPat.z;
  // Where a block, a cell or a strip ends the slope jumps, so it is held near one pixel's worth.
  float aa = clamp(fwidth(q.x) + fwidth(q.y), 0.0005, max(0.0005, 3.0 * uPixel / uPat.z));
  int kind = int(uPat.x);
  if (kind == 1) return 1.0 - smoothstep(0.25 - aa, 0.25 + aa, length(fract(q) - 0.5));
  if (kind == 2) return smoothstep(-aa * 3.0, aa * 3.0, sin(3.14159265 * q.x) * sin(3.14159265 * q.y));
  // Rings swell and fade like ripples. With hard edges they read as a fault at full screen.
  if (kind == 3) return 0.5 - 0.5 * cos(6.2831853 * length(q));
  return hash(floor(q * 8.0));
}
vec3 composite(vec2 p) {
  vec3 c = layer(0, p);
  for (int i = 1; i < 4; i++) {
    if (i >= uCount) break;
    vec4 a = uLa[i];
    vec3 top = mix(c, blend(int(a.y), c, layer(i, p)), a.x);
    int mask = int(a.z);
    if (mask > 0) {
      float t = mask == 1 ? pow(max(lum(c), 0.0), 0.4545) : mask == 2 ? dot(p, uLc[i].xy) : length(p - uLc[i].xy);
      float m = smoothstep(uLb[i].x, uLb[i].y, t);
      top = mix(c, top, uLb[i].z > 0.5 ? 1.0 - m : m);
    }
    c = top;
  }
  if (uPat.x > 0.5) c = mix(c, blend(int(uPat.w), c, mix(uPatPaper, uPatInk, pattern(p))), uPat.y);
  return c;
}
// The pull of a drag: the picture gives like a rubber sheet around the point that was pressed.
vec2 bend(vec2 p) {
  vec2 q = p - uBend.xy;
  return p - uBend.zw * exp(-dot(q, q) / (uBendR * uBendR));
}
// The app's filters in reverse order: mirror, blocks, cells or strips, bulge, twist, waves.
vec2 warp(vec2 p) {
  int mirror = int(uMirror.x);
  if (mirror == 1 || mirror == 3) p.x = uMirror.y >= 0.0 ? uMirror.y - abs(p.x - uMirror.y) : uMirror.y + abs(p.x - uMirror.y);
  if (mirror >= 2) p.y = uMirror.z >= 0.0 ? uMirror.z - abs(p.y - uMirror.z) : uMirror.z + abs(p.y - uMirror.z);
  vec2 c = uCentre.xy;
  if (uCentre.z > 0.0) p = (floor((p - c) / uCentre.z) + 0.5) * uCentre.z + c;
  int kind = int(uSt.x);
  vec2 turn = uSt.zw;
  if (kind == 1) {
    // Strips that each show a narrow part of the picture, slid along their length by a sine.
    vec2 q = vec2(dot(p, turn), dot(p, vec2(-turn.y, turn.x)));
    float middle = (floor(q.x / uSt.y) + 0.5) * uSt.y;
    q = vec2(middle + (q.x - middle) * uSt2.z, q.y + uSt2.x * sin(6.2831853 * uSt2.y * middle));
    p = vec2(q.x * turn.x - q.y * turn.y, q.x * turn.y + q.y * turn.x);
  } else if (kind == 2) {
    // Every point takes the colour at the seed of its cell: the nearest of the jittered points
    // around it, measured in turned axes that are shorter across than along.
    vec2 cell = vec2(uSt.y, uSt2.w);
    vec2 d = p - c;
    vec2 q = vec2(dot(d, turn), dot(d, vec2(-turn.y, turn.x))) / cell;
    vec2 g = floor(q), best = q;
    float nearest = 100.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 at = g + vec2(float(i), float(j));
      vec2 seed = at + 0.5 + 0.8 * (vec2(hash(at), hash(at + 37.0)) - 0.5);
      vec2 e = seed - q;
      float far = dot(e, e);
      if (far < nearest) { nearest = far; best = seed; }
    }
    best *= cell;
    p = vec2(best.x * turn.x - best.y * turn.y, best.x * turn.y + best.y * turn.x) + c;
  }
  if (uWarp.w != 0.0) {
    vec2 d = p - c;
    float t = 1.0 - clamp(length(d) / 0.55, 0.0, 1.0);
    p = c + d * (1.0 - uWarp.w * t * t);
  }
  if (uWarp.z != 0.0) {
    vec2 d = p - c;
    float t = 1.0 - clamp(length(d) / 0.7, 0.0, 1.0);
    float a = uWarp.z * t * t, ca = cos(a), sa = sin(a);
    p = c + vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
  }
  if (uWarp.x != 0.0) {
    vec2 u = p + 0.5;
    p += uWarp.x * vec2(sin(6.2831853 * uWarp.y * u.y + 2.0 * u.x), cos(6.2831853 * uWarp.y * u.x + 3.0 * u.y));
  }
  return p;
}
vec3 scene(vec2 p) {
  vec3 c = composite(warp(bend(p)));
  return uMono > 0.5 ? vec3(lum(c)) : c;
}
vec2 place(vec2 uv) { return vec2(uv.x - 0.5, 0.5 - uv.y) * uExtent; }
`;

  const TREAT = `
uniform sampler2D uSmall;
uniform vec4 uCol;
uniform vec3 uStops[4];
// Recolour: a gradient map or another photograph's colours, value bands, or a turn of the hues.
vec3 treat(vec3 c, vec3 smoothed, float edge) {
  int kind = int(uCol.x);
  if (kind == 1 || kind == 2) {
    float l = max(lum(c), 0.0);
    float x = clamp(pow(l, 0.4545), 0.0, 1.0) * uCol.z;
    vec3 g = x < 1.0 ? mix(uStops[0], uStops[1], x) : x < 2.0 ? mix(uStops[1], uStops[2], x - 1.0) : mix(uStops[2], uStops[3], min(x - 2.0, 1.0));
    if (kind == 2) g = clamp(g + (l - lum(g)), 0.0, 1.0);
    return mix(c, g, uCol.y);
  }
  if (kind == 3) {
    float l = max(lum(smoothed), 0.0001);
    float v = pow(l, 0.4545) * uCol.z + 0.5, whole = floor(v);
    float band = (whole + smoothstep(1.0 - edge, 1.0, v - whole)) / uCol.z;
    return mix(c, clamp(smoothed * (pow(band, 2.2) / l), 0.0, 1.0), uCol.y);
  }
  if (kind == 4) {
    vec3 k = vec3(0.57735);
    float ca = cos(uCol.z);
    return clamp(c * ca + cross(k, c) * sin(uCol.z) + k * dot(k, c) * (1.0 - ca), 0.0, 1.0);
  }
  return c;
}
`;

  // The picture's own values, measured once per frame from a coarse copy of the whole square:
  // how light it is and how far its lights and darks are apart. A dark picture is opened up,
  // a flat one spread. The whole square is measured, not the part a screen shows.
  const FINAL_VERTEX = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 aPos;
out vec2 vUv;
flat out vec3 vLift;
uniform vec2 uLift;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
` + TREAT + `
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
  float values[16];
  float sum = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec3 c = textureLod(uSmall, (vec2(float(i), float(j)) + 0.5) / 4.0, uLift.x).rgb;
    float v = pow(clamp(lum(treat(c, c, 0.01)), 0.0, 1.0), 0.4545);
    values[j * 4 + i] = v; sum += v;
  }
  // Open: a curve that keeps black and white and raises what lies between, until the mean
  // of a dark picture reaches about a quarter.
  float dark = max(sum / 16.0, 0.02);
  float open = clamp(0.26 * (1.0 - dark) / (dark * 0.74), 1.0, 2.4);
  sum = 0.0;
  float squares = 0.0;
  for (int i = 0; i < 16; i++) {
    float v = values[i] * open / (1.0 + (open - 1.0) * values[i]);
    sum += v; squares += v * v;
  }
  float mean = sum / 16.0, spread = sqrt(max(squares / 16.0 - mean * mean, 0.0));
  // Spread from a point beyond the mean, so a light picture gains darks and a dark one lights.
  vLift = vec3(mean + 0.5 * (mean - 0.5), clamp(0.2 / max(spread, 0.02), 1.0, 2.5), open);
}`;

  const SMALL = HEAD + COMMON + SCENE + `
void main() { outColour = vec4(scene(place(vUv)), 1.0); }`;

  // A long or a radial smear of the small copy, softened first so it reads as fields of colour.
  const BLUR = HEAD + `
uniform sampler2D uSmall;
uniform vec4 uB;
uniform vec2 uBc;
uniform float uLod;
void main() {
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + 0.5) / 28.0;
    vec2 uv = uB.x < 1.5 ? vUv + uB.zw * (t * 2.0 - 1.0) : uBc + (vUv - uBc) * (1.0 - uB.y * t);
    float w = uB.x < 1.5 ? 1.0 - 0.6 * abs(t * 2.0 - 1.0) : 1.0 - 0.5 * t;
    sum += textureLod(uSmall, uv, uLod).rgb * w;
    total += w;
  }
  outColour = vec4(sum / total, 1.0);
}`;

  const FINAL = HEAD + COMMON + SCENE + TREAT + `
flat in vec3 vLift;
uniform vec2 uLift;
uniform sampler2D uBlurred;
uniform vec2 uBlur;
uniform vec4 uHalf;
uniform vec2 uHalfTurn;
uniform vec3 uInk, uPaper;
uniform vec2 uSoft;
uniform vec4 uTone;
uniform vec4 uOut;
const vec2 SPREAD[4] = vec2[4](vec2(0.125, 0.375), vec2(-0.375, 0.125), vec2(0.375, -0.125), vec2(-0.125, -0.375));

void main() {
  vec2 p = place(vUv);
  // Where this point lies in the small copy, which holds the whole square.
  vec2 sq = 0.5 + (vUv - 0.5) * uExtent;
  float pixel = 1.0 / uOut.x;
  int samples = int(uOut.z);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= samples) break;
    c += scene(samples == 1 ? p : p + SPREAD[i] * pixel);
  }
  c /= float(samples);
  vec3 crisp = c;
  vec3 smoothed = bicubic(uSmall, sq, 1.0).rgb;
  if (uBlur.x > 0.5) {
    vec3 b = bicubic(uBlurred, sq, 0.0).rgb;
    c = mix(c, b, uBlur.y);
    smoothed = mix(smoothed, b, uBlur.y);
  }
  float edge = clamp(fwidth(pow(max(lum(smoothed), 0.0001), 0.4545) * uCol.z), 0.0001, 0.5);
  // Blocks and cells are flat already. Banding a softened or smeared copy would draw outlines
  // inside them, so their bands are cut from the blocks themselves.
  if (uCentre.z > 0.0 || int(uSt.x) == 2) { smoothed = crisp; edge = 0.01; }
  c = treat(c, smoothed, edge);
  if (uHalf.x > 0.5) {
    // How light the softened picture is against its wide surroundings, steepened: darks become
    // solid ink, lights plain paper, and dots or lines grow between them.
    vec3 soft = softer(uSmall, sq, uSoft.x), wide = softer(uSmall, sq, uSoft.y);
    float tone = pow(clamp(lum(treat(soft, soft, 0.01)), 0.0, 1.0), 0.4545);
    float around = pow(clamp(lum(treat(wide, wide, 0.01)), 0.0, 1.0), 0.4545);
    tone = clamp(0.5 + 2.3 * vLift.y * (tone - mix(0.45, around, 0.65)), 0.0, 1.0);
    vec2 d = (bend(p) - uCentre.xy) / uHalf.y;
    vec2 q = 6.2831853 * vec2(dot(d, uHalfTurn), dot(d, vec2(-uHalfTurn.y, uHalfTurn.x)));
    float screen = uHalf.w > 0.5 ? 0.5 + 0.5 * cos(q.x) : 0.5 + 0.25 * (cos(q.x) + cos(q.y));
    float grow = 1.4 / (uHalf.y * uOut.x);
    c = mix(c, mix(uInk, uPaper, smoothstep(-grow, grow, tone * 1.2 - 0.1 - screen)), uHalf.z);
  }
  c = mix(vec3(lum(c)), c, uTone.x);
  c = clamp((c - 0.5) * uTone.y + 0.5, 0.0, 1.0);
  if (uLift.y > 0.5 && (vLift.y > 1.001 || vLift.z > 1.001)) {
    vec3 g = pow(c, vec3(0.4545));
    vec3 each = g * vLift.z / (1.0 + (vLift.z - 1.0) * g);
    each = clamp((each - vLift.x) * vLift.y + vLift.x, 0.0, 1.0);
    // Lifted one channel at a time, a strong colour runs to a pure one: an orange turns signal
    // red and loses its texture. Where that would happen only the colour's value is lifted and
    // its hue is kept, and no colour ends more saturated than nine tenths.
    float top = max(each.r, max(each.g, each.b)), low = min(each.r, min(each.g, each.b));
    float pure = smoothstep(0.7, 0.95, (top - low) / max(top, 0.001)) * smoothstep(0.0, 0.25, top);
    if (pure > 0.0) {
      float v = max(lum(g), 0.001);
      float lifted = v * vLift.z / (1.0 + (vLift.z - 1.0) * v);
      lifted = clamp((lifted - vLift.x) * vLift.y + vLift.x, 0.0, 1.0);
      vec3 kept = g * (lifted / v);
      float most = max(kept.r, max(kept.g, kept.b));
      if (most > 1.0) kept = lifted + (kept - lifted) * (1.0 - lifted) / (most - lifted);
      each = mix(each, kept, pure);
      top = max(each.r, max(each.g, each.b)); low = min(each.r, min(each.g, each.b));
      each = top - (top - each) * min(1.0, 0.9 * top / max(top - low, 0.001));
    }
    c = pow(each, vec3(2.2));
  }
  float cell = max(1.0, uOut.x / 1200.0);
  if (uTone.z > 0.0) c = mix(c, blend(int(uTone.w), c, vec3(hash(floor(gl_FragCoord.xy / cell)))), uTone.z);
  if (uOut.y > 0.5) c = vec3(lum(c));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  outColour = vec4(c + (hash(gl_FragCoord.xy + 71.0) - 0.5) / 255.0, 1.0);
}`;

  const SHOW = HEAD + `
uniform sampler2D uBefore, uNow;
uniform vec2 uBeforeScale, uNowScale;
uniform float uFade;
void main() {
  outColour = vec4(mix(texture(uBefore, vUv * uBeforeScale).rgb, texture(uNow, vUv * uNowScale).rgb, uFade), 1.0);
}`;

  const BLENDS = { normal: 0, softLight: 1, screen: 2, multiply: 3, overlay: 4, hardLight: 5, luminosity: 6, color: 7, colorBurn: 8, difference: 9, exclusion: 10, colorDodge: 11 };
  const PATTERNS = { dots: 1, checker: 2, rings: 3, noise: 4 };
  const SMALL_EDGE = 640, BEND_RADIUS = 0.42, SQUARE = [1, 1];
  const linear = c => c.map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  const rad = degrees => degrees * Math.PI / 180;

  /** Something to draw with, or null where WebGL2 is missing or its programs don't build. */
  function create(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) return null;

    // Three frames: the picture shown, the one it fades from, and a spare to hold a fade that
    // is cut short by the next picture.
    let programs, triangle, blank, small, blurred, frames, now = 0, before = 1, shown = [[1, 1], [1, 1], [1, 1]];
    let width = 0, height = 0;
    const textures = new Map();

    function program(fragment, vertex = VERTEX) {
      const made = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) || "shader");
        gl.attachShader(made, shader);
      }
      gl.bindAttribLocation(made, 0, "aPos");
      gl.linkProgram(made);
      if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(made) || "program");
      const at = {};
      const count = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(made, i).name.replace(/\[0\]$/, "");
        at[name] = gl.getUniformLocation(made, name);
      }
      return { made, at };
    }
    function target(w, h, format, mipmaps) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const levels = mipmaps ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
      gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, buffer, w, h, levels };
    }
    function drop(made) {
      if (!made) return;
      gl.deleteTexture(made.texture);
      gl.deleteFramebuffer(made.buffer);
    }

    function start() {
      programs = { small: program(SMALL), blur: program(BLUR), final: program(FINAL, FINAL_VERTEX), show: program(SHOW) };
      triangle = gl.createVertexArray();
      gl.bindVertexArray(triangle);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      blank = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      textures.clear();
      frames = null;
      width = height = 0;
      // sRGB targets: the passes write and read linear light without banding the darks.
      small = target(SMALL_EDGE, SMALL_EDGE, gl.SRGB8_ALPHA8, true);
      blurred = target(SMALL_EDGE, SMALL_EDGE, gl.SRGB8_ALPHA8, false);
    }

    /** Sizes the picture in device pixels. Nothing is drawn. */
    function resize(w, h) {
      w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
      if (w === width && h === height) return;
      width = w; height = h;
      canvas.width = w; canvas.height = h;
      if (frames) frames.forEach(drop);
      frames = [target(w, h, gl.RGBA8), target(w, h, gl.RGBA8), target(w, h, gl.RGBA8)];
      shown = [[1, 1], [1, 1], [1, 1]];
    }

    /** A photograph as a texture, from an image, a canvas or a bitmap. */
    function texture(key, source) {
      if (textures.has(key)) return textures.get(key);
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      // A warp may reach past the photograph; it then meets its own reflection, never an edge.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      const entry = { made, w: source.naturalWidth || source.width };
      textures.set(key, entry);
      return entry;
    }
    function has(key) { return textures.has(key); }
    function forget(keep) {
      for (const [key, entry] of textures) if (!keep.has(key)) { gl.deleteTexture(entry.made); textures.delete(key); }
    }

    function uniforms(p, picture, photos, extent, longEdge) {
      const at = p.at, layers = picture.layers.slice(0, 4);
      const warp = picture.warp, structure = picture.structure;
      const block = warp.pixel > 0.002 ? Math.max(1 / longEdge, warp.pixel * 0.12) : 0;
      const mosaic = structure.kind === "mosaic" && structure.cell > 0.002;
      const slits = structure.kind === "slits" && (structure.reach > 0.001 || structure.squeeze < 0.999);
      const ma = [], mb = [], la = [], lb = [], lc = [];
      layers.forEach((layer, i) => {
        const photo = photos[layer.photo], entry = textures.get(photo.key);
        const w = Math.max(1, photo.aspect) * layer.scale, h = Math.max(1 / photo.aspect, 1) * layer.scale;
        const c = Math.cos(rad(layer.rotation)), s = Math.sin(rad(layer.rotation));
        const sc = Math.cos(rad(layer.stretchAngle)), ss = Math.sin(rad(layer.stretchAngle)), f = Math.max(0.01, layer.stretch);
        // Undo the stretch, then the turn, then the size: a point of the square to a point of the photograph.
        const u = [sc * sc / f + ss * ss, sc * ss / f - sc * ss, sc * ss / f - sc * ss, ss * ss / f + sc * sc];
        const m = [(c * u[0] + s * u[2]) / w, (c * u[1] + s * u[3]) / w, (-s * u[0] + c * u[2]) / h, (-s * u[1] + c * u[3]) / h];
        ma.push(m[0], m[1], 0.5 - m[0] * layer.x - m[1] * layer.y);
        mb.push(m[2], m[3], 0.5 - m[2] * layer.x - m[3] * layer.y);
        // Blocks and cells take one colour each, so they read a smaller, softer copy of the
        // photograph: cells a soft one, blocks a sharper one that keeps a texture's lights and darks.
        const coarse = Math.max(block * 0.16, mosaic ? structure.cell * 0.36 : 0) * (entry.w / w);
        la.push(layer.opacity, BLENDS[layer.blend] || 0, { none: 0, bright: 1, dark: 1, linear: 2, radial: 3 }[layer.mask] || 0, coarse > 0 ? Math.max(0, Math.log2(coarse)) : 0);
        lb.push(layer.maskPosition - Math.max(0.01, layer.maskSoftness), layer.maskPosition + Math.max(0.01, layer.maskSoftness), layer.mask === "dark" || layer.mask === "radial" ? 1 : 0, 0);
        if (layer.mask === "linear") lc.push(Math.cos(rad(layer.maskAngle)), Math.sin(rad(layer.maskAngle)), 0, 0);
        else lc.push((layer.maskX - 0.5) * 0.6, (layer.maskY - 0.5) * 0.6, 0, 0);
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, entry.made);
        gl.uniform1i(at["uTex" + i], i);
      });
      for (let i = layers.length; i < 4; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, blank);
        gl.uniform1i(at["uTex" + i], i);
        ma.push(0, 0, 0); mb.push(0, 0, 0); la.push(0, 0, 0, 0); lb.push(0, 0, 0, 0); lc.push(0, 0, 0, 0);
      }
      gl.uniform2f(at.uExtent, extent[0], extent[1]);
      gl.uniform1f(at.uMono, picture.mono ? 1 : 0);
      gl.uniform1f(at.uPixel, 1 / longEdge);
      gl.uniform1i(at.uCount, layers.length);
      gl.uniform3fv(at.uMa, ma); gl.uniform3fv(at.uMb, mb);
      gl.uniform4fv(at.uLa, la); gl.uniform4fv(at.uLb, lb); gl.uniform4fv(at.uLc, lc);
      const pattern = picture.pattern;
      if (pattern && pattern.opacity > 0.001) {
        gl.uniform4f(at.uPat, PATTERNS[pattern.kind] || 0, pattern.opacity, 1.5 / pattern.frequency, BLENDS[pattern.blend] || 1);
        gl.uniform2f(at.uPatTurn, Math.cos(rad(pattern.rotation)), Math.sin(rad(pattern.rotation)));
        gl.uniform3fv(at.uPatInk, linear(pattern.ink)); gl.uniform3fv(at.uPatPaper, linear(pattern.paper));
      } else gl.uniform4f(at.uPat, 0, 0, 1, 1);
      const bend = picture.bend || [0, 0, 0, 0];
      gl.uniform4f(at.uBend, bend[0], bend[1], bend[2], bend[3]);
      gl.uniform1f(at.uBendR, BEND_RADIUS);
      const fx = picture.fx;
      gl.uniform3f(at.uMirror, { none: 0, vertical: 1, horizontal: 2, both: 3 }[fx.symmetry] || 0, (fx.splitX - 0.5) * 0.5, (fx.splitY - 0.5) * 0.5);
      gl.uniform4f(at.uWarp, 0.168 * warp.wave, warp.wavelength, warp.twist, warp.bulge);
      gl.uniform3f(at.uCentre, warp.x, warp.y, block);
      const turn = rad(structure.angle);
      gl.uniform4f(at.uSt, slits ? 1 : mosaic ? 2 : 0, structure.cell, Math.cos(turn), Math.sin(turn));
      gl.uniform4f(at.uSt2, structure.reach, structure.waves, structure.squeeze, structure.cell / Math.max(0.1, structure.squeeze));
    }

    function pass(to, w, h) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      gl.viewport(0, 0, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /** Draws a picture into a target of w by h pixels. `extent` is the part of the square it shows. */
    function paint(picture, photos, to, w, h, samples) {
      const long = Math.max(w, h), extent = [w / long, h / long];
      const fx = picture.fx, structure = picture.structure;
      const blur = fx.blur !== "none" && fx.blurAmount > 0.0001 && fx.blurMix > 0.001;
      const halftone = structure.kind === "halftone" && structure.amount > 0.001 && structure.inks.length === 2;
      gl.bindVertexArray(triangle);
      gl.disable(gl.BLEND);
      gl.useProgram(programs.small.made);
      uniforms(programs.small, picture, photos, SQUARE, SMALL_EDGE);
      pass(small.buffer, small.w, small.h);
      gl.bindTexture(gl.TEXTURE_2D, small.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (blur) {
        const p = programs.blur;
        gl.useProgram(p.made);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, small.texture);
        gl.uniform1i(p.at.uSmall, 0);
        const a = rad(fx.blurAngle);
        gl.uniform4f(p.at.uB, fx.blur === "motion" ? 1 : 2, fx.blurAmount * 5, Math.cos(a) * fx.blurAmount, -Math.sin(a) * fx.blurAmount);
        gl.uniform2f(p.at.uBc, 0.5 + picture.warp.x, 0.5 - picture.warp.y);
        gl.uniform1f(p.at.uLod, Math.max(0, Math.log2(0.006 * SMALL_EDGE / 0.6)));
        pass(blurred.buffer, blurred.w, blurred.h);
      }
      const p = programs.final, at = p.at;
      gl.useProgram(p.made);
      uniforms(p, picture, photos, extent, long);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, small.texture);
      gl.uniform1i(at.uSmall, 4);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, blur ? blurred.texture : blank);
      gl.uniform1i(at.uBlurred, 5);
      gl.uniform2f(at.uBlur, blur ? 1 : 0, Math.min(1, fx.blurMix));
      const mix = Math.min(1, Math.max(0, fx.colourMix));
      const stops = fx.colours.slice(0, 4).map(linear);
      if ((fx.colour === "gradientMap" || fx.colour === "paletteSwap") && stops.length >= 2 && mix > 0.001) {
        const padded = stops.concat(Array(4 - stops.length).fill(stops[stops.length - 1]));
        gl.uniform4f(at.uCol, fx.colour === "paletteSwap" ? 2 : 1, mix, stops.length - 1, 0);
        gl.uniform3fv(at.uStops, padded.flat());
      } else if (fx.colour === "posterize" && mix > 0.001) gl.uniform4f(at.uCol, 3, mix, Math.max(2, fx.levels), 0);
      else if (fx.colour === "hue" && mix > 0.001) gl.uniform4f(at.uCol, 4, 1, rad(fx.hue * mix), 0);
      else gl.uniform4f(at.uCol, 0, 0, 1, 0);
      if (halftone) {
        const turn = rad(structure.angle);
        gl.uniform4f(at.uHalf, 1, structure.cell, Math.min(1, structure.amount), structure.lines ? 1 : 0);
        gl.uniform2f(at.uHalfTurn, Math.cos(turn), Math.sin(turn));
        gl.uniform3fv(at.uInk, linear(structure.inks[0])); gl.uniform3fv(at.uPaper, linear(structure.inks[1]));
        const top = small.levels - 2;
        gl.uniform2f(at.uSoft, Math.min(top, Math.max(0, Math.log2(structure.cell * 0.35 * SMALL_EDGE / 0.7))), Math.min(top, Math.log2(0.2 * SMALL_EDGE / 0.7)));
      } else gl.uniform4f(at.uHalf, 0, 1, 0, 0);
      // A little grain always: it keeps enlarged photographs from looking smooth as plastic.
      gl.uniform4f(at.uTone, picture.warp.saturation, picture.warp.contrast, Math.max(0.035, Math.min(0.3, fx.grain)), BLENDS[fx.grainBlend] || 1);
      gl.uniform4f(at.uOut, long, picture.values ? 1 : 0, samples, 0);
      gl.uniform2f(at.uLift, Math.max(0, small.levels - 4), halftone ? 0 : 1);
      pass(to, w, h);
    }

    /** Draws the picture on screen. `scale` below 1 draws fewer pixels while something moves;
     *  `fade` from 0 to 1 dissolves from the picture shown before `keep()` was last called. */
    function draw(picture, photos, options = {}) {
      if (!frames || gl.isContextLost()) return false;
      // A picture is drawn only from photographs that are here: a list may have changed under it.
      if (!picture.layers.every(layer => photos[layer.photo] && textures.has(photos[layer.photo].key))) return false;
      const scale = Math.min(1, Math.max(0.25, options.scale || 1));
      const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
      paint(picture, photos, frames[now].buffer, w, h, options.samples || 1);
      shown[now] = [w / width, h / height];
      show(options.fade === undefined ? 1 : options.fade);
      return true;
    }
    function show(fade, to = null) {
      const p = programs.show;
      gl.bindVertexArray(triangle);
      gl.useProgram(p.made);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, frames[before].texture); gl.uniform1i(p.at.uBefore, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, frames[now].texture); gl.uniform1i(p.at.uNow, 1);
      // Each frame may fill only part of its texture, so the two get their own scale.
      gl.uniform2fv(p.at.uBeforeScale, shown[before]);
      gl.uniform2fv(p.at.uNowScale, shown[now]);
      gl.uniform1f(p.at.uFade, fade);
      pass(to, width, height);
    }
    /** Keeps what is on screen as the picture to fade from. `fade` is how far a fade that is
     *  still running has come: the next one then starts from that mixture, not from its end. */
    function keep(fade = 1) {
      if (!frames) return;
      const spare = 3 - now - before;
      if (fade < 1) {
        show(fade, frames[spare].buffer);
        shown[spare] = [1, 1];
        now = before; before = spare;
      } else { before = now; now = spare; }
    }

    /** The picture as RGBA bytes, rows from the top, `long` pixels on its longer side. */
    function capture(picture, photos, long) {
      const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
      const f = Math.min(long, limit) / Math.max(width, height);
      const w = Math.max(1, Math.round(width * f)), h = Math.max(1, Math.round(height * f));
      const large = target(w, h, gl.RGBA8);
      paint(picture, photos, large.buffer, w, h, 4);
      const pixels = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, large.buffer);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      drop(large);
      const flipped = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) flipped.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      return { data: flipped, width: w, height: h };
    }

    try { start(); } catch (error) { return null; }
    return { gl, resize, texture, has, forget, draw, show, keep, capture, restart: start };
  }

  root.MeldDraw = { create };
})(typeof self !== "undefined" ? self : this);
