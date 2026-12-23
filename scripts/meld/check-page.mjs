// Checks /trials/meld/ end to end in a headless Chrome with a GPU: presses, drags, keys, touch,
// the controls, links, saving, a visitor's own photographs, the fallbacks and the panel's
// contrast, at 1440 by 900, 390 by 844 and 844 by 390.
//
//   node scripts/meld/check-page.mjs [folder for screenshots]
//
// It is not part of `node --test`, because it needs a browser (see browser.mjs).
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launch, root, serve } from "./browser.mjs";

const keep = process.argv[2];
const out = keep || mkdtempSync(path.join(tmpdir(), "meld-check-"));
mkdirSync(out, { recursive: true });
const site = await serve(), base = site.base + "trials/meld/";
const results = [];
const ok = (name, pass, detail = "") => { results.push({ name, pass: !!pass }); console.log((pass ? "ok   " : "FAIL ") + name + (detail ? "  (" + detail + ")" : "")); };
const hashOf = file => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
const differ = (a, b) => {
  let most = 0, sum = 0;
  a.forEach((c, i) => c.forEach((v, k) => { const d = Math.abs(v - b[i][k]); most = Math.max(most, d); sum += d; }));
  return { most: Math.round(most), mean: Math.round(sum / a.length / 3 * 10) / 10 };
};
const album = ["55220854627", "55221759181", "55543772453", "55604470125"].map(id => path.join(root, "flickr-photos", id + ".jpg"));
const notPicture = path.join(root, "scripts/meld/browser.mjs");
// The picture the page opens on, and goes back to from a visitor's own photographs.
const opener = "#n=" + /const OPENER = (\d+);/.exec(readFileSync(path.join(root, "trials/meld/meld.js"), "utf8"))[1];
// The part of a 1440 by 900 screen that shows nothing but the picture. Pictures are compared
// there: the panel's small type is drawn a shade differently from load to load.
const PART = { x: 120, y: 70, width: 1000, height: 760 };
const SAVE = `new Promise(done => {
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download) return click.call(this);
    fetch(this.href).then(r => r.blob()).then(async blob => {
      const bitmap = await createImageBitmap(blob), c = document.createElement("canvas");
      c.width = ${PART.width}; c.height = ${PART.height};
      const f = bitmap.width / innerWidth;
      c.getContext("2d").drawImage(bitmap, ${PART.x} * f, ${PART.y} * f, ${PART.width} * f, ${PART.height} * f, 0, 0, ${PART.width}, ${PART.height});
      done({ name: this.download, type: blob.type, bytes: blob.size, w: bitmap.width, h: bitmap.height, part: c.toDataURL("image/png").split(",")[1] });
    });
  };
  document.getElementById('save').click();
  setTimeout(() => done(null), 15000);
})`;

async function session(name, options, run) {
  const { page, close } = await launch(options);
  page.ready = () => page.until("document.body.hasAttribute('data-ready') || document.body.hasAttribute('data-still')", 20000);
  page.settle = (ms = 750) => page.sleep(ms);
  page.state = () => page.eval("({ label: document.getElementById('label').textContent, hash: location.hash, notice: document.getElementById('notice').textContent })");
  page.open = async hash => {
    await page.goto("about:blank"); await page.goto(base + hash); await page.ready(); await page.settle();
    // Answer the site's analytics question so it doesn't sit in the screenshots.
    await page.eval("(() => { const b = Array.from(document.querySelectorAll('.privacy-actions button')).find(b => /no thanks/.test(b.textContent)); if (b) b.click(); })()");
    await page.sleep(80);
  };
  page.shotHash = async label => {
    const file = path.join(out, label + ".png"), part = path.join(out, label + ".part.png");
    await page.shot(file);
    await page.shot(part, PART);
    const hash = hashOf(part);
    rmSync(part);
    return hash;
  };
  page.give = async files => {
    const { root: doc } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: doc.nodeId, selector: "#files" });
    await page.send("DOM.setFileInputFiles", { nodeId, files });
  };
  page.errors = () => page.log.filter(line => /^(error|exception)/.test(line) && !/favicon|googletagmanager|ERR_BLOCKED_BY_CLIENT|ERR_FAILED/.test(line));
  try { await run(page); }
  catch (error) { ok(name + ": the run finished", false, String(error && error.stack || error).split("\n").slice(0, 3).join(" | ")); }
  finally { await close(); }
}

// ---- a desk: mouse, keys, controls, links, saving, own photographs ---------------------------
await session("desk", {}, async page => {
  await page.size(1440, 900, 1);
  await page.open("#n=3");
  const first = await page.shotHash("01-n3");
  await page.open("#n=3");
  ok("same address, same pixels (two loads)", await page.shotHash("02-n3-again") === first);
  let s = await page.state();
  ok("label names the picture", /^no\. 3 · \w+/.test(s.label), s.label);

  await page.mouse("mousePressed", 500, 400); await page.mouse("mouseReleased", 500, 400); await page.settle();
  s = await page.state();
  ok("a press makes another", s.hash === "#n=4", s.hash + " " + s.label);
  ok("another picture has other pixels", await page.shotHash("03-n4") !== first);

  await page.eval("document.getElementById('stage').focus()");
  await page.key("ArrowLeft"); await page.settle();
  s = await page.state();
  ok("left arrow goes back, to the same pixels", s.hash === "#n=3" && await page.shotHash("04-back") === first, s.hash);
  await page.key("Enter"); await page.settle();
  ok("enter on the picture makes another", (await page.state()).hash === "#n=4");
  await page.key("ArrowLeft"); await page.settle();

  // Drag: the picture bends, the seed stays, and the click a mouse sends after it is ignored.
  await page.mouse("mousePressed", 500, 400);
  for (let i = 1; i <= 12; i++) { await page.mouse("mouseMoved", 500 + i * 20, 400 + i * 8); await page.sleep(16); }
  await page.mouse("mouseReleased", 740, 496); await page.settle();
  s = await page.state();
  const bentShot = await page.shotHash("05-bent");
  ok("a drag bends and keeps the picture", /^#n=3&b=/.test(s.hash) && bentShot !== first, s.hash);
  await page.open(s.hash);
  ok("a link with a bend rebuilds the bend", await page.shotHash("06-bent-link") === bentShot);
  await page.eval("document.getElementById('stage').focus()");
  await page.key("Escape"); await page.settle();
  ok("escape lets the bend go", (await page.state()).hash === "#n=3" && await page.shotHash("07-released") === first, (await page.state()).hash);
  await page.key("ArrowRight", { modifiers: 8, shiftKey: true }); await page.settle();
  ok("shift and an arrow bend from the keyboard", /b=0,0,0\.05,0/.test((await page.state()).hash), (await page.state()).hash);
  await page.key("Escape"); await page.settle();

  // Controls.
  await page.eval("document.querySelector('#family input[value=halftone]').click()"); await page.settle();
  s = await page.state();
  ok("family choice", s.hash === "#n=3&f=halftone" && / halftone /.test(s.label), s.hash + " | " + s.label);
  await page.eval("document.querySelectorAll('#colour input')[2].click()"); await page.settle();
  s = await page.state();
  ok("colour choice", /&c=\d+$/.test(s.hash), s.hash + " | " + s.label);
  await page.eval("(() => { const r = document.getElementById('c_strength'); r.value = 150; r.dispatchEvent(new Event('input', { bubbles: true })); })()"); await page.settle();
  s = await page.state();
  ok("strength", /&s=150$/.test(s.hash) && (await page.eval("document.querySelector('#strength output').value")) === "150%", s.hash);
  const tuned = await page.shotHash("10-strength-150"), tunedHash = s.hash;
  await page.open(tunedHash);
  ok("a link with settings rebuilds picture and controls", await page.shotHash("11-settings-link") === tuned
    && await page.eval("document.querySelector('#family input:checked').value + document.getElementById('c_strength').value") === "halftone150");
  await page.eval("document.querySelector('#colour input[value=values]').click()"); await page.settle();
  ok("values", /c=values/.test((await page.state()).hash) && /values only/.test((await page.state()).label));
  await page.eval("document.getElementById('reset').click()"); await page.settle();
  ok("reset", (await page.state()).hash === "#n=3" && await page.shotHash("12-reset") === first);
  await page.eval("document.getElementById('previous').click()"); await page.settle();
  ok("previous", (await page.state()).hash === "#n=2");

  // Save: the download is caught in the page, so nothing lands in Downloads.
  const screen = await page.gridOf(await page.grab(PART), 10);
  const saved = await page.eval(SAVE);
  ok("save png", saved && saved.type === "image/png" && saved.w === 2400 && saved.h === 1500 && /^meld-2-\w+\.png$/.test(saved.name), saved ? `${saved.name} ${saved.w}x${saved.h} ${Math.round(saved.bytes / 1024)} KB` : "nothing saved");
  if (saved) {
    const d = differ(screen, await page.gridOf(saved.part, 10));
    ok("the saved png matches the screen", d.mean <= 1.5 && d.most <= 6, `differs by ${d.mean} on average, ${d.most} at most, of 255`);
  }

  // A visitor's own photographs: read in the page, never sent anywhere.
  await page.eval("performance.clearResourceTimings()");
  await page.give(album.concat(notPicture));
  await page.until("/of yours/.test(document.getElementById('source').textContent)", 20000); await page.settle();
  s = await page.state();
  const after = await page.eval("performance.getEntriesByType('resource').map(e => e.name)");
  ok("own photographs are used", /4 photographs of yours/.test(await page.eval("document.getElementById('source').textContent")) && s.hash === "", s.label + " | " + s.hash);
  ok("own photographs load nothing from the network", after.every(url => url.startsWith("blob:")), after.join(", ") || "no requests");
  ok("link is off for own photographs", await page.eval("document.getElementById('link').disabled"));
  await page.shotHash("14-own");

  // A link pasted while own photographs are in use shows the album's picture.
  await page.eval(`location.hash = "#n=5"`); await page.settle(1200);
  s = await page.state();
  ok("a link pasted during own photographs opens its picture", /^no\. 5 /.test(s.label) && s.hash === "#n=5"
    && /alex/.test(await page.eval("document.getElementById('source').textContent")) && !(await page.eval("document.getElementById('link').disabled")), s.label + " | " + s.hash);
  ok("that picture is the one the link gives on a fresh page", await page.shotHash("15-link-after-own") === await (async () => { await page.open("#n=5"); return page.shotHash("15b-link-fresh"); })());

  // Back to the album by its button, with a frame drawn while the lists switch.
  await page.give(album);
  await page.until("/of yours/.test(document.getElementById('source').textContent)", 20000); await page.settle();
  page.log.length = 0;
  await page.eval(`(() => { const b = document.getElementById('album'); b.focus(); b.click(); dispatchEvent(new Event('resize')); })()`);
  await page.settle(1200);
  s = await page.state();
  const focus = await page.eval("document.activeElement === document.body ? 'body' : document.activeElement.id");
  ok("back to the album keeps the focus and throws nothing", s.hash === opener && focus === "choose" && page.errors().length === 0, `${s.hash}, focus on ${focus}, ${page.errors().length} errors ${page.errors().join(" | ").slice(0, 160)}`);
  await page.give([notPicture]);
  await page.sleep(400);
  ok("a file that isn't a picture is refused in words", /aren't pictures|could be read/.test((await page.state()).notice), (await page.state()).notice);

  // A browser whose createImageBitmap refuses a file may still read it through an image element.
  await page.open("#n=3");
  await page.eval(`window.createImageBitmap = () => Promise.reject(new Error("refused"))`);
  await page.give(album.slice(0, 2)); await page.settle(1500);
  ok("photographs are read through an image element when createImageBitmap refuses them", /2 photographs of yours/.test(await page.eval("document.getElementById('source').textContent")));

  // Reduced motion: no fade, the next picture is there on the next frame.
  await page.media([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.open("#n=3");
  await page.mouse("mousePressed", 500, 400); await page.mouse("mouseReleased", 500, 400);
  await page.sleep(120);
  const quick = await page.shotHash("16-reduced-quick"); await page.settle();
  ok("reduced motion: no fade between pictures", quick === await page.shotHash("17-reduced-settled"));
  await page.media([]);

  await page.open("");
  s = await page.state();
  ok("the bare address opens on the opening picture", s.label.startsWith("no. " + opener.slice(3) + " ") && s.hash === opener, s.label + " | " + s.hash);
  const names = await page.eval(`(() => {
    const unnamed = [];
    for (const el of document.querySelectorAll('button, input, a')) {
      if (el.closest('.privacy-tools, .privacy-panel') || el.hidden) continue;
      const name = el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].textContent.trim()) || el.textContent.trim();
      if (!name) unnamed.push(el.outerHTML.slice(0, 80));
    }
    return { unnamed, stage: document.getElementById('stage').getAttribute('aria-label'), live: document.getElementById('label').getAttribute('role'), h1: document.querySelectorAll('h1').length };
  })()`);
  ok("every control has a name", names.unnamed.length === 0 && names.stage && names.live === "status" && names.h1 === 1, JSON.stringify(names));

  // Contrast: every text in the panel at 4.5 to 1 or more, on black and over a white picture,
  // and the chosen word on a ground that differs clearly from the others.
  const contrast = await page.eval(`(() => {
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100; };
    const rgba = s => (s.match(/[\\d.]+/g) || []).map(Number);
    const shown = el => { const c = rgba(getComputedStyle(el).color); let o = c.length > 3 ? c[3] : 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return c.slice(0, 3).map(v => v * o); };
    const ground = el => { for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c.length === 3 || c[3] > 0.5)) return c.slice(0, 3); } return [0, 0, 0]; };
    // The panel is 93% black, so over a white picture its ground is this grey.
    const lifted = [18, 18, 18], q = s => document.querySelector(s), out = {};
    for (const [name, selector] of [["heading", ".panel .group"], ["hint", ".panel .hint"], ["label", "#label"], ["title", ".panel .title"], ["chosen word", "#family input:checked + span"], ["other word", "#family input:not(:checked) + span"], ["button", "#save"], ["back link", ".back"], ["strength", "#strength label"]]) {
      const el = q(selector), own = ground(el), black = own.every(v => v < 30);
      out[name] = Math.min(ratio(shown(el), own), black ? ratio(shown(el), lifted) : 99);
    }
    out["chosen ground against the others"] = ratio(ground(q("#family input:checked + span")), ground(q("#family input:not(:checked) + span")));
    return out; })()`);
  const low = Object.entries(contrast).filter(([name, value]) => value < (name.startsWith("chosen ground") ? 3 : 4.5));
  ok("panel text has a contrast of 4.5 to 1 or more, and the chosen word stands out", low.length === 0, JSON.stringify(contrast));
  ok("desk: no errors in the console", page.errors().length === 0, page.errors().join(" | "));
});

// ---- a setting changed while the next picture's photographs load -------------------------------
await session("late setting", {}, async page => {
  await page.size(1440, 900, 1);
  await page.send("Network.enable"); await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.open("#n=3");
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: 700, downloadThroughput: -1, uploadThroughput: -1 });
  await page.eval(`(() => { location.hash = "#n=205"; setTimeout(() => { const r = document.getElementById('c_strength'); r.value = 0; r.dispatchEvent(new Event('input', { bubbles: true })); }, 150); })()`);
  await page.settle(4000);
  const state = await page.state(), late = await page.gridOf(await page.grab(PART), 10);
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.open(state.hash);
  const d = differ(late, await page.gridOf(await page.grab(PART), 10));
  ok("a setting changed while a picture loads is kept", state.hash === "#n=205&s=0" && d.mean <= 1, `${state.hash}; differs from a fresh load by ${d.mean} on average`);
});

// ---- one link on a wide and a tall screen ------------------------------------------------------
await session("shapes", {}, async page => {
  for (const hash of ["#n=16&f=mosaic", "#n=3", "#n=17", "#n=50"]) {
    await page.size(1440, 900, 1); await page.open(hash);
    // The part both screens show: the middle 666 by 900 of the desk is the middle 390 by 528 of the phone.
    const wide = await page.gridOf(await page.grab({ x: 387, y: 0, width: 666, height: 900 }));
    await page.shot(path.join(out, "20-wide-" + hash.replace(/\W+/g, "-") + ".png"));
    await page.size(390, 844, 2, true); await page.open(hash);
    const tall = await page.gridOf(await page.grab({ x: 0, y: 158, width: 390, height: 528 }));
    await page.shot(path.join(out, "20-tall-" + hash.replace(/\W+/g, "-") + ".png"));
    const d = differ(wide, tall);
    ok("one link, one picture on a wide and a tall screen: " + hash, d.mean <= 3, `the shared part differs by ${d.mean} on average, ${d.most} at most, of 255`);
  }
});

// ---- a phone, upright and on its side ----------------------------------------------------------
await session("phone", {}, async page => {
  const sizes = () => page.eval(`(() => { const r = document.getElementById('panel').getBoundingClientRect(); return {
    coarse: matchMedia("(pointer: coarse)").matches, folded: document.getElementById('panel').hasAttribute('data-folded'),
    fits: r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, sideways: document.documentElement.scrollWidth > innerWidth,
    least: Math.round(Math.min(...Array.from(document.querySelectorAll('.panel button, .choice span, .back, .ctrl input')).filter(e => e.offsetParent !== null).map(e => e.getBoundingClientRect().height))) }; })()`);
  await page.size(390, 844, 2, true);
  await page.open("#n=3");
  let size = await sizes();
  ok("phone: panel starts folded, nothing scrolls sideways", size.folded && !size.sideways);
  await page.shot(path.join(out, "30-phone.png"));
  await page.touch("touchStart", [[200, 300]]); await page.touch("touchEnd", []); await page.settle();
  ok("phone: a tap makes another", (await page.state()).hash === "#n=4", (await page.state()).hash);
  await page.touch("touchStart", [[120, 300]]);
  for (let i = 1; i <= 10; i++) { await page.touch("touchMove", [[120 + i * 14, 300 + i * 10]]); await page.sleep(16); }
  await page.touch("touchEnd", []); await page.settle();
  const bent = (await page.state()).hash;
  ok("phone: a drag bends", /^#n=4&b=/.test(bent), bent);
  await page.touch("touchStart", [[200, 400]]); await page.touch("touchEnd", []); await page.settle();
  ok("phone: the first tap after a drag makes another", (await page.state()).hash === "#n=5", (await page.state()).hash);
  await page.touch("touchStart", [[150, 300]]); await page.touch("touchStart", [[150, 300], [250, 420]]);
  for (let i = 1; i <= 8; i++) { await page.touch("touchMove", [[150 - i * 6, 300 - i * 6], [250 + i * 6, 420 + i * 6]]); await page.sleep(16); }
  await page.touch("touchEnd", []); await page.settle();
  await page.touch("touchStart", [[200, 400]]); await page.touch("touchEnd", []); await page.settle();
  ok("phone: the first tap after a pinch makes another", (await page.state()).hash === "#n=6", (await page.state()).hash);
  await page.eval("document.getElementById('fold').click()"); await page.sleep(200);
  size = await sizes();
  await page.shot(path.join(out, "31-phone-panel.png"));
  ok("phone: open panel fits the screen, with targets of 36 pixels or more", size.fits && size.coarse && size.least >= 36, JSON.stringify(size));

  // A photograph that fails to load says so where a folded panel still shows it.
  await page.open("#n=3");
  await page.send("Network.enable");
  await page.send("Network.setBlockedURLs", { urls: ["*flickr-photos*"] });
  await page.eval(`location.hash = "#n=311"`); await page.settle(1500);
  const seen = await page.eval(`(() => { const n = document.getElementById('notice'), r = n.getBoundingClientRect(); return { text: n.textContent, height: Math.round(r.height), onScreen: r.top >= 0 && r.bottom <= innerHeight, folded: document.getElementById('panel').hasAttribute('data-folded') }; })()`);
  await page.shot(path.join(out, "32-phone-error.png"));
  ok("phone: an error shows while the panel is folded", seen.folded && seen.height > 0 && seen.onScreen && /didn't load/.test(seen.text), JSON.stringify(seen));
  await page.send("Network.setBlockedURLs", { urls: [] });

  await page.size(844, 390, 2, true);
  await page.open("#n=3");
  size = await sizes();
  await page.shot(path.join(out, "33-phone-on-its-side.png"));
  ok("phone on its side: panel starts folded, nothing scrolls sideways", size.folded && !size.sideways && size.fits, JSON.stringify(size));
  await page.touch("touchStart", [[300, 200]]); await page.touch("touchEnd", []); await page.settle();
  ok("phone on its side: a tap makes another", (await page.state()).hash === "#n=4", (await page.state()).hash);
  await page.eval("document.getElementById('fold').click()"); await page.sleep(200);
  size = await sizes();
  await page.shot(path.join(out, "34-phone-on-its-side-panel.png"));
  ok("phone on its side: open panel fits the screen, with targets of 36 pixels or more", size.fits && size.least >= 36, JSON.stringify(size));
  ok("phone: no errors in the console", page.errors().length === 0, page.errors().join(" | "));
});

// ---- a press during a fade ---------------------------------------------------------------------
await session("fade", {}, async page => {
  await page.size(1440, 900, 1);
  await page.inject(`(() => { const raf = window.requestAnimationFrame.bind(window); window.__frames = [];
    let probe, ctx;
    window.requestAnimationFrame = cb => raf(t => { cb(t); const c = document.getElementById('picture');
      if (c && window.__sampling) { if (!probe) { probe = document.createElement('canvas'); probe.width = 48; probe.height = 30; ctx = probe.getContext('2d', { willReadFrequently: true }); }
        ctx.drawImage(c, 0, 0, 48, 30); window.__frames.push({ t, d: Array.from(ctx.getImageData(0, 0, 48, 30).data) }); } }); })()`);
  await page.goto(base + "#n=3"); await page.ready(); await page.settle(1200);
  await page.eval(`(() => { window.__sampling = true; const s = document.getElementById('stage'); s.click(); setTimeout(() => s.click(), 110); })()`);
  await page.settle(1500);
  const r = await page.eval(`(() => { window.__sampling = false; const f = window.__frames, diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
    let most = 0; for (let i = 1; i < f.length; i++) most = Math.max(most, diff(f[i].d, f[i - 1].d));
    return { frames: f.length, most: Math.round(most * 10) / 10, whole: Math.round(diff(f[0].d, f[f.length - 1].d) * 10) / 10 }; })()`);
  ok("a press during a fade starts from what is on screen", r.frames >= 12 && r.most < 0.3 * r.whole && page.errors().length === 0, `${r.frames} frames; the largest step between two is ${r.most}, the whole change ${r.whole} ${page.errors().join(" | ").slice(0, 200)}`);
});

// ---- a screen that shows 30 frames a second ----------------------------------------------------
await session("pace", {}, async page => {
  await page.size(1440, 900, 1);
  await page.inject(`(() => { window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 33); window.__views = [];
    const v = WebGL2RenderingContext.prototype.viewport; WebGL2RenderingContext.prototype.viewport = function (x, y, w, h) { window.__views.push(w); return v.call(this, x, y, w, h); }; })()`);
  await page.goto(base + "#n=3"); await page.ready(); await page.settle(1000);
  await page.eval("window.__views.length = 0");
  await page.mouse("mousePressed", 500, 400);
  for (let i = 1; i <= 150; i++) { await page.mouse("mouseMoved", 500 + Math.sin(i / 9) * 260, 400 + Math.cos(i / 7) * 180); await page.sleep(16); }
  const widths = await page.eval("(() => { const w = window.__views.filter(w => w > 700); return { seen: Array.from(new Set(w)), last: w.slice(-12) }; })()");
  await page.mouse("mouseReleased", 500, 400);
  ok("a steady 30 frames a second is not taken for slowness", Math.min(...widths.last) === 1440, `widths drawn ${JSON.stringify(widths.seen)}, at the end ${JSON.stringify(Array.from(new Set(widths.last)))}`);
});

// ---- the fallbacks -----------------------------------------------------------------------------
const fallen = page => page.eval(`({ still: document.body.hasAttribute('data-still'), image: getComputedStyle(document.querySelector('.still')).display, stage: getComputedStyle(document.getElementById('stage')).display,
  natural: document.querySelector('.still').naturalWidth, label: document.getElementById('label').textContent, sideways: document.documentElement.scrollWidth > innerWidth })`);
await session("shader failure", {}, async page => {
  await page.size(1440, 900, 1);
  await page.inject(`(() => { const g = WebGL2RenderingContext.prototype.getShaderParameter; WebGL2RenderingContext.prototype.getShaderParameter = function (s, p) { return p === this.COMPILE_STATUS ? false : g.call(this, s, p); }; })()`);
  await page.goto(base + "#n=3"); await page.sleep(1500);
  const seen = await fallen(page);
  await page.shot(path.join(out, "40-shader-failure.png"));
  ok("a shader that fails shows the still picture and says so", seen.still && seen.image !== "none" && seen.stage === "none" && seen.natural > 0 && /made earlier/.test(seen.label) && page.errors().length === 0, JSON.stringify(seen) + " " + page.errors().join(" | ").slice(0, 120));
});
await session("no webgl", { gpu: false }, async page => {
  for (const [name, w, h, dpr, mobile] of [["1440", 1440, 900, 1, false], ["390", 390, 844, 2, true]]) {
    await page.size(w, h, dpr, mobile);
    await page.goto("about:blank"); await page.goto(base + "#n=3"); await page.sleep(1500);
    const seen = await fallen(page);
    await page.shot(path.join(out, "41-no-webgl-" + name + ".png"));
    const webgl = await page.eval("!!document.createElement('canvas').getContext('webgl2')");
    ok("without webgl2 the still picture shows at " + name, !webgl && seen.still && seen.image !== "none" && seen.natural > 0 && /made earlier/.test(seen.label) && !seen.sideways, JSON.stringify(seen));
  }
});
await session("no javascript", {}, async page => {
  await page.size(1440, 900, 1);
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await page.goto(base + "#n=3"); await page.sleep(1200);
  await page.shot(path.join(out, "42-no-javascript.png"));
  const { root: doc } = await page.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await page.send("DOM.querySelector", { nodeId: doc.nodeId, selector: "#panel" });
  const { outerHTML } = await page.send("DOM.getOuterHTML", { nodeId });
  ok("without javascript the page says the picture was made earlier", /<noscript>[^]*javascript[^]*made earlier[^]*<\/noscript>/.test(outerHTML));
});

site.stop();
if (!keep) rmSync(out, { recursive: true, force: true });
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
