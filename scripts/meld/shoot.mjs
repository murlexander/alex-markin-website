// Pictures of /trials/meld/ as files, from a headless Chrome with a GPU (see browser.mjs).
//
//   node scripts/meld/shoot.mjs sheet <out.png> "<query for sheet.html>"   a contact sheet
//   node scripts/meld/shoot.mjs still <out.jpg> <seed> [width] [height]    what "save png" gives, as a jpeg
//   node scripts/meld/shoot.mjs page <out.png> "<address>" <width> <height> [pixel ratio] [open]
//                                                                          the page as a visitor sees it
import { writeFileSync } from "node:fs";
import { launch, serve } from "./browser.mjs";

const [kind, out, what = "", ...rest] = process.argv.slice(2);
if (!["sheet", "still", "page"].includes(kind) || !out) { console.error("usage: shoot.mjs sheet|still|page <out> ..."); process.exit(2); }
const site = await serve(), { page, close } = await launch();
const quiet = () => page.eval("(() => { const b = Array.from(document.querySelectorAll('.privacy-actions button')).find(b => /no thanks/.test(b.textContent)); if (b) b.click(); })()");
try {
  if (kind === "sheet") {
    await page.size(1400, 900, 1);
    await page.goto(site.base + "scripts/meld/sheet.html?" + what);
    const done = await page.until("window.sheetDone", 120000);
    if (done !== true) throw new Error(String(done));
    await page.canvas("#sheet", out);
  } else if (kind === "still") {
    const [width = "1600", height = "1000"] = rest;
    await page.size(Number(width), Number(height), 1);
    await page.goto(site.base + "trials/meld/#n=" + what);
    await page.until("document.body.hasAttribute('data-ready')", 20000);
    await page.sleep(700);
    const saved = await page.eval(`new Promise(done => {
      HTMLAnchorElement.prototype.click = function () {
        fetch(this.href).then(r => r.blob()).then(async blob => {
          const bitmap = await createImageBitmap(blob), c = document.createElement("canvas");
          c.width = ${Number(width)}; c.height = ${Number(height)};
          const pen = c.getContext("2d");
          pen.imageSmoothingQuality = "high";
          pen.drawImage(bitmap, 0, 0, c.width, c.height);
          done(c.toDataURL("image/jpeg", 0.86).split(",")[1]);
        });
      };
      document.getElementById('save').click();
      setTimeout(() => done(null), 15000);
    })`);
    if (!saved) throw new Error("nothing saved");
    writeFileSync(out, Buffer.from(saved, "base64"));
    console.log(await page.eval("document.getElementById('label').textContent"));
  } else {
    const [width = "1440", height = "900", ratio = "1", open = ""] = rest;
    const phone = Number(width) < 900;
    await page.size(Number(width), Number(height), Number(ratio), phone);
    await page.goto(site.base + "trials/meld/" + what);
    await page.until("document.body.hasAttribute('data-ready') || document.body.hasAttribute('data-still')", 20000);
    await quiet();
    const folded = await page.eval("document.getElementById('panel').hasAttribute('data-folded')");
    if (open === "open" && folded) await page.eval("document.getElementById('fold').click()");
    await page.sleep(900);
    await page.shot(out);
    console.log(await page.eval("document.getElementById('label').textContent"));
  }
} finally { await close(); site.stop(); }
