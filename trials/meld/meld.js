/* meld for the browser: the page. It keeps the settings, loads photographs and asks
 * meld-recipe.js what to draw and meld-draw.js to draw it. */
(() => {
  "use strict";

  const R = window.MeldRecipe, UI = window.TrialUI;
  const $ = id => document.getElementById(id);
  const stage = $("stage"), panel = $("panel"), label = $("label"), notice = $("notice");
  /** Without WebGL2, or when its programs don't build, the page shows one picture made earlier. */
  function fallBack() {
    document.body.setAttribute("data-still", "");
    label.textContent = "meld draws with webgl2, which didn't start in this browser. this picture was made earlier.";
  }
  const draw = window.MeldDraw.create($("picture"));
  if (!draw) { fallBack(); return; }

  const ALBUM = window.MELD_PHOTOS.map(photo => Object.assign(R.prepare(photo), { key: "../../flickr-photos/" + photo.file }));
  // The picture the page opens on, chosen at desk and phone sizes.
  const OPENER = 36;
  const FADE = 260, LIVE = 180, LARGE = 2400, MOST = 24;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // `photos` is the list the next picture is made from; `from` is the list the picture on
  // screen was made from, which is the other one for a moment after the lists are switched.
  let photos = ALBUM, from = ALBUM, own = [];
  const settings = R.parseAddress(location.hash, ALBUM);
  if (!settings.hasSeed) settings.seed = OPENER;

  let recipe = null, picture = null, turn = 0, ratio = 1;
  // `faded` runs from 0 to 1 while a new picture fades in, and rests at 1.
  let frame = 0, dirty = false, sharp = true, faded = 1, fadeLast = 0, liveUntil = 0;
  let liveScale = 1, lastLive = 0, slow = 0, usual = 0, probe = null, pacing = true;
  let easing = null, press = null, dragged = 0;

  // ---- photographs ---------------------------------------------------------------------------
  const loading = new Map(), recent = [];
  function load(photo) {
    if (draw.has(photo.key)) return Promise.resolve();
    if (!loading.has(photo.key)) {
      loading.set(photo.key, new Promise((done, fail) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => { draw.texture(photo.key, image); done(); };
        image.onerror = () => fail(new Error("photograph"));
        image.src = photo.key;
      }).finally(() => loading.delete(photo.key)));
    }
    return loading.get(photo.key);
  }
  function loadAll(made, list) {
    return Promise.all(made.layers.map(layer => load(list[layer.photo])));
  }
  function remember(made, list) {
    for (const layer of made.layers) {
      const key = list[layer.photo].key, at = recent.indexOf(key);
      if (at >= 0) recent.splice(at, 1);
      recent.push(key);
    }
    while (recent.length > 10) recent.shift();
    draw.forget(new Set(recent));
  }

  // ---- drawing -------------------------------------------------------------------------------
  function fit() {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    let w = stage.clientWidth * ratio, h = stage.clientHeight * ratio;
    const most = Math.sqrt(6e6 / Math.max(1, w * h));
    if (most < 1) { w *= most; h *= most; ratio *= most; }
    draw.resize(w, h);
    dirty = true;
    request();
  }
  function request() { if (!frame) frame = requestAnimationFrame(tick); }
  function tick(time) {
    frame = 0;
    if (!picture) return;
    if (easing) {
      const t = Math.min(1, (time - easing.start) / LIVE), left = 1 - t * (2 - t);
      settings.bend = [easing.from[0], easing.from[1], easing.from[2] * left, easing.from[3] * left];
      if (t >= 1) { settings.bend = [0, 0, 0, 0]; easing = null; address(); }
      picture = R.adjust(recipe, settings, from);
      dirty = true; liveUntil = time + 60;
    }
    const live = time < liveUntil;
    if (faded < 1) {
      // A frame that came late moves the fade on by two frames' worth at most, so a slow
      // moment never skips the fade.
      if (fadeLast) faded = Math.min(1, faded + Math.min(time - fadeLast, 34) / FADE);
      fadeLast = time;
    }
    const fade = eased(faded);
    if (!live && !sharp) dirty = true;
    if (dirty) {
      // While something moves the picture may be drawn smaller; it is drawn in full when it rests.
      draw.draw(picture, from, { scale: live ? liveScale : 1, samples: live || ratio >= 2 ? 1 : 4, fade });
      dirty = false; sharp = !live;
      if (live) pace(time);
    } else draw.show(fade);
    if (faded < 1 || live || !sharp || easing) request();
  }
  const eased = t => t * t * (3 - 2 * t);
  /** Starts a fade from what is on screen, which may itself be halfway through one. */
  function fadeOn() {
    draw.keep(eased(faded));
    faded = still.matches ? 1 : 0;
    fadeLast = 0;
  }
  /** Draws moving frames smaller when they come slower than about 45 a second and a smaller
   *  frame comes sooner. A screen that shows 30 frames a second is slow at every size: when no
   *  size helps, the full size comes back and stays. */
  function pace(time) {
    const gap = time - lastLive;
    lastLive = time;
    if (!pacing || !(gap > 0 && gap < 100)) return;
    if (probe) {
      probe.sum += gap;
      if (--probe.left) return;
      if (probe.sum / 6 < probe.gap * 0.85) probe = null;
      else if (liveScale > 0.5) { liveScale -= 0.125; probe.left = 6; probe.sum = 0; }
      else { liveScale = probe.was; probe = null; pacing = false; }
      return;
    }
    usual = usual ? usual * 0.7 + gap * 0.3 : gap;
    slow = gap > 22 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 5 && liveScale > 0.5) {
      probe = { was: liveScale, gap: usual, left: 6, sum: 0 };
      liveScale -= 0.125; slow = 0;
    }
  }
  function live() {
    picture = R.adjust(recipe, settings, from);
    dirty = true;
    liveUntil = performance.now() + LIVE;
    request();
  }

  /** Composes and shows the picture the settings name, fading from the one on screen. */
  async function show() {
    const mine = ++turn, list = photos;
    const made = R.compose(list, settings.seed, settings.family, settings.album);
    try { await loadAll(made, list); }
    catch (error) {
      if (mine === turn) say("a photograph didn't load. press the picture to try another.");
      return;
    }
    if (mine !== turn) return;
    const first = !picture;
    // Adjusted only now: colour, strength or a bend may have changed while the photographs loaded.
    recipe = made; from = list; picture = R.adjust(made, settings, list);
    if (!first) fadeOn();
    dirty = true; sharp = true;
    request();
    remember(made, list);
    label.textContent = R.describe(picture);
    address();
    document.body.setAttribute("data-ready", "");
    // The next picture's photographs, so a press answers at once.
    const next = R.compose(list, step(1), settings.family, list.length);
    next.layers.forEach(layer => load(list[layer.photo]).catch(() => {}));
  }
  /** The same picture with other settings, fading. */
  function look() {
    if (!recipe) return;
    picture = R.adjust(recipe, settings, from);
    fadeOn();
    dirty = true; sharp = true;
    request();
    label.textContent = R.describe(picture);
    address();
  }
  function step(by) { return (settings.seed + by + R.MAX_SEED + 1) % (R.MAX_SEED + 1); }
  function another(by) {
    settings.seed = step(by);
    // A new picture draws from the whole album as it is today, and its link says how large that is.
    settings.album = photos.length;
    settings.bend = [0, 0, 0, 0];
    easing = null;
    say("");
    show();
  }
  /** Where this picture lives: the page's address with the seed and settings, or the bare page
   *  for a visitor's own photographs. */
  const place = () => (own.length ? location.pathname + location.search : R.formatAddress(settings));
  let addressing = 0;
  function address() {
    // Written a moment later, because Safari refuses more than 100 address changes in 30 seconds
    // and a slider makes that many.
    clearTimeout(addressing);
    addressing = setTimeout(() => {
      try { history.replaceState(null, "", place()); } catch (error) { /* a file: page may refuse */ }
    }, 120);
  }
  function say(text) { notice.textContent = text; }

  // ---- press and drag ------------------------------------------------------------------------
  function point(event) {
    const box = stage.getBoundingClientRect(), long = Math.max(box.width, box.height);
    return [(event.clientX - box.left - box.width / 2) / long, (event.clientY - box.top - box.height / 2) / long];
  }
  const bent = () => Math.abs(settings.bend[2]) + Math.abs(settings.bend[3]) > 0.0005;
  function release() {
    if (!bent()) return;
    if (still.matches) { settings.bend = [0, 0, 0, 0]; live(); address(); return; }
    easing = { from: settings.bend.slice(), start: performance.now() };
    request();
  }
  stage.addEventListener("pointerdown", event => {
    if (event.button || press) return;
    dragged = 0;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, at: point(event), moved: false };
    try { stage.setPointerCapture(event.pointerId); } catch (error) { /* already gone */ }
  });
  stage.addEventListener("pointermove", event => {
    if (!press || event.pointerId !== press.id || !recipe) return;
    if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 7) return;
    press.moved = true; easing = null;
    const now = point(event);
    let dx = now[0] - press.at[0], dy = now[1] - press.at[1];
    const far = Math.hypot(dx, dy);
    if (far > 0.7) { dx *= 0.7 / far; dy *= 0.7 / far; }
    settings.bend = [press.at[0], press.at[1], dx, dy].map(n => Math.round(n * 1000) / 1000);
    live();
  });
  function lift(event) {
    if (!press || event.pointerId !== press.id) return;
    // A mouse sends a click right after a drag ends, and that click must not make a new
    // picture. A finger sends none, so the click is ignored only for a moment.
    if (press.moved) { dragged = event.type === "pointerup" ? performance.now() : 0; address(); }
    press = null;
  }
  stage.addEventListener("pointerup", lift);
  stage.addEventListener("pointercancel", lift);
  stage.addEventListener("click", () => {
    const after = performance.now() - dragged;
    dragged = 0;
    if (after < 350) return;
    another(1);
  });
  stage.addEventListener("keydown", event => {
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key === "Escape" && bent()) { release(); return; }
    const arrow = arrows[event.key];
    if (!arrow || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (!event.shiftKey) { if (arrow[0]) another(arrow[0]); return; }
    // Shift and an arrow pull the picture from its middle, for hands that don't drag.
    if (!recipe) return;
    easing = null;
    const bend = settings.bend;
    settings.bend = [bend[0], bend[1], Math.max(-0.7, Math.min(0.7, bend[2] + arrow[0] * 0.05)), Math.max(-0.7, Math.min(0.7, bend[3] + arrow[1] * 0.05))].map(n => Math.round(n * 1000) / 1000);
    live(); address();
  });

  // ---- controls ------------------------------------------------------------------------------
  const family = $("family"), colour = $("colour");
  function checked(group, value) {
    for (const input of group.querySelectorAll("input")) input.checked = input.value === String(value);
  }
  family.addEventListener("change", event => { settings.family = event.target.value; show(); });
  colour.addEventListener("change", event => { settings.colour = event.target.value; look(); });

  /** The colour choices: the picture's own, the colours of each photograph that has some, or none. */
  function colours() {
    for (const old of colour.querySelectorAll("label")) old.remove();
    const option = (value, text, strip) => {
      const wrap = document.createElement("label"), input = document.createElement("input"), face = document.createElement("span");
      input.type = "radio"; input.name = "colour"; input.value = value;
      if (strip) {
        face.className = "strip";
        input.setAttribute("aria-label", text);
        for (const c of strip) { const swatch = document.createElement("i"); swatch.style.setProperty("--c", R.hex(c)); face.appendChild(swatch); }
      } else face.textContent = text;
      wrap.append(input, face);
      colour.appendChild(wrap);
    };
    option("own", "its own");
    const colourful = photos.map((photo, i) => i).filter(i => photos[i].colourful);
    const strength = i => Math.max(...photos[i].colours.map(c => Math.max(...c) - Math.min(...c)));
    colourful.sort((a, b) => strength(b) - strength(a)).slice(0, 6).sort((a, b) => a - b)
      .forEach((i, n) => option(String(i), "colours of photograph " + (n + 1), photos[i].colours));
    option("values", "values");
    if (!colour.querySelector('input[value="' + settings.colour + '"]')) settings.colour = "own";
    checked(colour, settings.colour);
  }

  const strength = UI.addRange($("strength"), { k: "strength", l: "strength", min: R.STRENGTH.min, max: R.STRENGTH.max, step: R.STRENGTH.step, def: settings.strength, u: "%" }, value => {
    settings.strength = value;
    if (!recipe) return;
    live();
    label.textContent = R.describe(picture);
    address();
  });
  function sync() {
    checked(family, settings.family);
    checked(colour, settings.colour);
    UI.setRange(strength, settings.strength);
  }

  $("reset").addEventListener("click", () => {
    Object.assign(settings, { family: "any", colour: "own", strength: 100, bend: [0, 0, 0, 0] });
    easing = null;
    sync(); say("");
    show();
  });
  UI.bindPanelFold(panel, $("fold"));
  // A phone, upright or on its side, starts with the picture and a folded panel.
  if (matchMedia("(max-width: 46rem), (max-height: 32rem)").matches) $("fold").click();
  $("previous").addEventListener("click", () => another(-1));

  function flash(button, text) {
    const was = button.dataset.was || button.textContent;
    button.dataset.was = was;
    button.textContent = text;
    clearTimeout(button.timer);
    button.timer = setTimeout(() => { button.textContent = was; }, 1600);
  }
  $("save").addEventListener("click", () => {
    if (!picture) return;
    const shot = draw.capture(picture, from, LARGE);
    dirty = true; request();
    const sheet = document.createElement("canvas");
    sheet.width = shot.width; sheet.height = shot.height;
    sheet.getContext("2d").putImageData(new ImageData(shot.data, shot.width, shot.height), 0, 0);
    sheet.toBlob(blob => {
      if (!blob) { say("the picture couldn't be saved here."); return; }
      const link = document.createElement("a"), url = URL.createObjectURL(blob);
      link.href = url;
      link.download = "meld-" + (own.length ? "own-" : "") + picture.seed + "-" + picture.family + ".png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      flash($("save"), "saved");
    }, "image/png");
  });
  $("link").addEventListener("click", async () => {
    const text = new URL(place(), location.href).href;
    try { await navigator.clipboard.writeText(text); flash($("link"), "copied"); }
    catch (error) { say("copy the address from the address bar: it holds this picture."); }
  });

  // ---- your own photographs ------------------------------------------------------------------
  async function read(file) {
    let source = null;
    if (window.createImageBitmap) {
      // Some browsers read more kinds of file through an image element, HEIC among them.
      try { source = await createImageBitmap(file); } catch (error) { source = null; }
    }
    if (!source) {
      const url = URL.createObjectURL(file);
      source = new Image();
      source.src = url;
      try { await source.decode(); } finally { URL.revokeObjectURL(url); }
    }
    const w = source.naturalWidth || source.width, h = source.naturalHeight || source.height;
    if (Math.min(w, h) < 48) throw new Error("small");
    const f = Math.min(1, 1280 / Math.max(w, h));
    const sheet = document.createElement("canvas");
    sheet.width = Math.round(w * f); sheet.height = Math.round(h * f);
    sheet.getContext("2d").drawImage(source, 0, 0, sheet.width, sheet.height);
    const small = document.createElement("canvas");
    small.width = small.height = 24;
    const pen = small.getContext("2d", { willReadFrequently: true });
    pen.drawImage(sheet, 0, 0, 24, 24);
    const analysis = R.analyse(pen.getImageData(0, 0, 24, 24).data);
    if (source.close) source.close();
    // Kept as a small file in this browser's memory and read again when a picture needs it.
    const blob = await new Promise(done => sheet.toBlob(done, "image/jpeg", 0.9));
    if (!blob) throw new Error("unreadable");
    return Object.assign(R.prepare(Object.assign({ file: file.name, w: sheet.width, h: sheet.height }, analysis)), { key: URL.createObjectURL(blob) });
  }
  function leave() {
    for (const photo of own) URL.revokeObjectURL(photo.key);
    own = [];
  }
  async function use(files) {
    const chosen = Array.from(files).filter(file => /^image\//.test(file.type) || /\.(jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i.test(file.name));
    if (!chosen.length) { say("those aren't pictures this browser can read."); return; }
    say("reading " + Math.min(chosen.length, MOST) + (chosen.length === 1 ? " photograph…" : " photographs…"));
    const made = [];
    for (const file of chosen.slice(0, MOST)) {
      try { made.push(await read(file)); } catch (error) { /* counted below */ }
    }
    if (!made.length) { say("none of those could be read as pictures here."); return; }
    leave();
    own = made; photos = own;
    Object.assign(settings, { colour: "own", bend: [0, 0, 0, 0], seed: Math.floor(Math.random() * 100000), album: own.length });
    const missed = Math.min(chosen.length, MOST) - made.length, extra = chosen.length - MOST;
    say(missed > 0 ? made.length + " read; " + missed + " couldn't be." : extra > 0 ? "the first " + MOST + " are in use." : "");
    source();
    show();
  }
  function source() {
    const mine = own.length > 0;
    $("album").hidden = !mine;
    $("choose").textContent = mine ? "choose others" : "use your own";
    $("source").textContent = mine
      ? "from " + own.length + (own.length === 1 ? " photograph" : " photographs") + " of yours. they stay in this browser."
      : "from alex's album. yours would stay in this browser.";
    $("link").disabled = mine;
    $("link").title = mine ? "links rebuild pictures from alex's album only" : "";
    colours(); sync();
  }
  $("choose").addEventListener("click", () => $("files").click());
  $("files").addEventListener("change", event => { use(event.target.files); event.target.value = ""; });
  /** Back to the album, with the picture `wanted` names or the one the page opens on. */
  function home(wanted) {
    const held = document.activeElement === $("album");
    leave(); photos = ALBUM;
    Object.assign(settings, wanted || { family: settings.family, colour: "own", strength: settings.strength, bend: [0, 0, 0, 0], seed: OPENER, album: R.ALBUM_SIZE });
    easing = null;
    say("");
    source();
    // The button that was pressed is gone now, and the focus would go with it.
    if (held) $("choose").focus();
    show();
  }
  $("album").addEventListener("click", () => home());
  const carries = event => event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files");
  let over = 0;
  addEventListener("dragenter", event => { if (carries(event)) { over++; document.body.setAttribute("data-dropping", ""); } });
  addEventListener("dragleave", event => { if (carries(event) && --over <= 0) { over = 0; document.body.removeAttribute("data-dropping"); } });
  addEventListener("dragover", event => { if (carries(event)) event.preventDefault(); });
  addEventListener("drop", event => {
    if (!carries(event)) return;
    event.preventDefault();
    over = 0; document.body.removeAttribute("data-dropping");
    use(event.dataTransfer.files);
  });

  // ---- the page ------------------------------------------------------------------------------
  addEventListener("resize", fit);
  addEventListener("hashchange", () => {
    const wanted = R.parseAddress(location.hash, ALBUM);
    if (!wanted.hasSeed) return;
    // A link names a picture from the album, so it ends a visit to one's own photographs.
    if (own.length) { home(wanted); return; }
    Object.assign(settings, wanted);
    easing = null;
    sync();
    show();
  });
  addEventListener("pagehide", event => { if (!event.persisted) leave(); });
  const canvas = $("picture");
  canvas.addEventListener("webglcontextlost", event => { event.preventDefault(); picture = null; });
  canvas.addEventListener("webglcontextrestored", () => {
    try { draw.restart(); } catch (error) { fallBack(); return; }
    loading.clear(); recent.length = 0;
    fit();
    show();
  });

  colours(); sync();
  fit();
  show();
})();
