// Writes trials/meld/photos.js: what /trials/meld/ needs to know about each album photograph
// before it has loaded one (size, four main colours, a coarse grid of values).
//
//   node scripts/meld/analyse-photos.mjs
//
// It needs macOS, because `sips` makes the 24 by 24 copies. The list below is every album
// photograph without a recognisable person. Add new ones at the end and never reorder or
// remove one: a shared link names its photographs and its colours by their place in this list,
// and a link without `a=` draws from the first 22.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { analyse } = createRequire(import.meta.url)(path.join(root, "trials/meld/meld-recipe.js"));

const PHOTOS = [
  "55220854627", "55221759181", "55221919933", "55222161620", "55380216047", "55380221522",
  "55381160581", "55381343039", "55476057073", "55505415432", "55542634172", "55543772453",
  "55543772463", "55583449601", "55583568793", "55583867575", "55583868035", "55604062201",
  "55604190038", "55604264464", "55604265159", "55604470125"
];

// Soft pale folds, which read as bare skin once they are toned warm. Pictures with one of
// these are printed in black and white, blue or green only.
const COOL = new Set(["55543772463"]);

function bitmap(file) {
  const data = readFileSync(file);
  const offset = data.readUInt32LE(10), width = data.readInt32LE(18), height = data.readInt32LE(22), bits = data.readUInt16LE(28);
  if (width !== 24 || Math.abs(height) !== 24 || (bits !== 24 && bits !== 32)) throw new Error("unexpected bitmap: " + file);
  const step = bits / 8, stride = Math.ceil(width * step / 4) * 4, rgba = new Uint8Array(24 * 24 * 4);
  for (let y = 0; y < 24; y++) {
    const row = offset + (height > 0 ? 23 - y : y) * stride;
    for (let x = 0; x < 24; x++) {
      const i = row + x * step, o = (y * 24 + x) * 4;
      rgba[o] = data[i + 2]; rgba[o + 1] = data[i + 1]; rgba[o + 2] = data[i]; rgba[o + 3] = 255;
    }
  }
  return rgba;
}

const scratch = mkdtempSync(path.join(tmpdir(), "meld-photos-"));
const photos = PHOTOS.map(id => {
  const source = path.join(root, "flickr-photos", id + ".jpg"), small = path.join(scratch, id + ".bmp");
  const size = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", source], { encoding: "utf8" });
  execFileSync("sips", ["-s", "format", "bmp", "-z", "24", "24", source, "--out", small], { stdio: "ignore" });
  return Object.assign({ file: id + ".jpg", w: Number(/pixelWidth: (\d+)/.exec(size)[1]), h: Number(/pixelHeight: (\d+)/.exec(size)[1]) }, analyse(bitmap(small)), COOL.has(id) ? { cool: true } : {});
});
rmSync(scratch, { recursive: true });

const lines = photos.map(photo => "  " + JSON.stringify(photo));
writeFileSync(path.join(root, "trials/meld/photos.js"),
  "/* written by scripts/meld/analyse-photos.mjs; change the list there, not here */\n" +
  "(function (photos) {\n  if (typeof module === \"object\" && module.exports) module.exports = photos;\n  else self.MELD_PHOTOS = photos;\n})([\n" +
  lines.join(",\n") + "\n]);\n");
console.log(photos.length + " photographs");
