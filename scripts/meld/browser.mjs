// A headless Chrome with a GPU, driven over the DevTools protocol, and a small server for the
// site's files. The page checks and the contact sheets of /trials/meld/ use both. Chrome opens
// no window and takes no focus, and it runs in a profile that is thrown away.
//
// The browser is Playwright's chrome-headless-shell when its cache holds one, or the program
// that MELD_CHROME names. It needs a GPU, because meld draws with WebGL2.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir, homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function chrome() {
  if (process.env.MELD_CHROME) return process.env.MELD_CHROME;
  const cache = path.join(homedir(), "Library/Caches/ms-playwright");
  const builds = existsSync(cache) ? readdirSync(cache).filter(name => name.startsWith("chromium_headless_shell-")).sort().reverse() : [];
  for (const build of builds) {
    for (const folder of readdirSync(path.join(cache, build))) {
      const file = path.join(cache, build, folder, "chrome-headless-shell");
      if (existsSync(file)) return file;
    }
  }
  throw new Error("no headless chrome found: set MELD_CHROME to one");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" };
/** Serves the site's files on a free local port. Returns the address and a way to stop. */
export async function serve() {
  const server = createServer((request, response) => {
    let file = path.join(root, decodeURIComponent(new URL(request.url, "http://x").pathname));
    if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    createReadStream(file).pipe(response);
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  return { base: "http://127.0.0.1:" + server.address().port + "/", stop: () => server.close() };
}

export async function launch({ software = false, gpu = true } = {}) {
  const profile = mkdtempSync(path.join(tmpdir(), "meld-chrome-"));
  const flags = !gpu ? ["--disable-gpu"] : software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"];
  const child = spawn(chrome(), ["--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--hide-scrollbars",
    "--disable-background-networking", "--autoplay-policy=no-user-gesture-required", ...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const port = await new Promise((done, fail) => {
    let text = "";
    child.stderr.on("data", chunk => { text += chunk; const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(text); if (m) done(Number(m[1])); });
    child.on("exit", () => fail(new Error("chrome ended: " + text.slice(-400))));
    setTimeout(() => fail(new Error("chrome did not start: " + text.slice(-400))), 15000);
  });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = fail; });
  let id = 0;
  const waiting = new Map(), log = [];
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const { done, fail } = waiting.get(message.id); waiting.delete(message.id);
      message.error ? fail(new Error(message.error.message)) : done(message.result);
    } else if (message.method === "Runtime.consoleAPICalled") log.push(message.params.type + ": " + message.params.args.map(a => a.value ?? a.description).join(" "));
    else if (message.method === "Runtime.exceptionThrown") log.push("exception: " + (message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text));
    else if (message.method === "Log.entryAdded") log.push(message.params.entry.level + ": " + message.params.entry.text + " " + (message.params.entry.url || ""));
  };
  const send = (method, params = {}) => new Promise((done, fail) => { waiting.set(++id, { done, fail }); ws.send(JSON.stringify({ id, method, params })); });
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const page = {
    log, send, sleep,
    async size(width, height, dpr = 1, mobile = false) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile });
      if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    },
    async media(features) { await send("Emulation.setEmulatedMedia", { features }); },
    async goto(url) { await send("Page.navigate", { url }); await sleep(150); },
    async eval(expression) {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    },
    async until(expression, timeout = 30000) {
      const end = Date.now() + timeout;
      for (;;) {
        const value = await page.eval(expression).catch(() => false);
        if (value) return value;
        if (Date.now() > end) throw new Error("timed out waiting for " + expression + "\n" + log.join("\n"));
        await sleep(60);
      }
    },
    async shot(file, clip) {
      const { data } = await send("Page.captureScreenshot", Object.assign({ format: "png" }, clip ? { clip: Object.assign({ scale: 1 }, clip) } : {}));
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    /** A part of the screen as base64 PNG. */
    async grab(clip) {
      const { data } = await send("Page.captureScreenshot", Object.assign({ format: "png" }, clip ? { clip: Object.assign({ scale: 1 }, clip) } : {}));
      return data;
    },
    /** Mean colours of an n by n grid over a PNG, computed in the page. */
    async gridOf(base64, n = 8) {
      return page.eval(`(async () => { const i = new Image(); i.src = "data:image/png;base64,${base64}"; await i.decode();
        const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d"); x.drawImage(i, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data, out = [];
        for (let gy = 0; gy < ${n}; gy++) for (let gx = 0; gx < ${n}; gx++) {
          const x0 = Math.floor(gx * c.width / ${n}), x1 = Math.floor((gx + 1) * c.width / ${n}), y0 = Math.floor(gy * c.height / ${n}), y1 = Math.floor((gy + 1) * c.height / ${n});
          let r = 0, g = 0, b = 0, k = 0;
          for (let y = y0; y < y1; y += 2) for (let xx = x0; xx < x1; xx += 2) { const o = (y * c.width + xx) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; k++; }
          out.push([r / k, g / k, b / k]);
        }
        return out; })()`);
    },
    async inject(source) { return (await send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier; },
    async uninject(identifier) { await send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); },
    async canvas(selector, file) {
      const data = await page.eval(`document.querySelector(${JSON.stringify(selector)}).toDataURL("image/png")`);
      writeFileSync(file, Buffer.from(data.split(",")[1], "base64"));
    },
    async mouse(type, x, y, extra = {}) { await send("Input.dispatchMouseEvent", Object.assign({ type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, extra)); },
    async touch(type, points) { await send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) }); },
    async key(key, extra = {}) {
      const codes = { ArrowRight: 39, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40, Enter: 13, " ": 32, Tab: 9, Escape: 27 };
      const base = Object.assign({ key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: codes[key] || key.toUpperCase().charCodeAt(0), text: key.length === 1 ? key : key === "Enter" ? "\r" : undefined }, extra);
      await send("Input.dispatchKeyEvent", Object.assign({ type: "keyDown" }, base));
      await send("Input.dispatchKeyEvent", Object.assign({ type: "keyUp" }, base));
    }
  };
  return {
    page,
    async close() { try { ws.close(); } catch {} child.kill(); await sleep(200); try { rmSync(profile, { recursive: true, force: true }); } catch {} }
  };
}
