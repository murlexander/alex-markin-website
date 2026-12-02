#!/usr/bin/env python3
"""Build /portfolio from the Figma Slides portfolio deck.

The page mirrors the deck: one image per visible slide, in deck order, with the
slide titles as real headings and long slide text (essays, the cv) written out
as HTML. Refresh steps are in scripts/portfolio/README.md.

  plan   compare a fresh manifest with portfolio/slides.json and list the
         slides that need a new PNG export
  build  encode the exported PNGs and write portfolio/index.html,
         portfolio/slides.json and portfolio/img/

Needs `cwebp` (brew install webp) and macOS `sips`. No Python packages.
"""

import argparse
import datetime as dt
import html
import json
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "portfolio"
IMG = OUT / "img"
STATE = OUT / "slides.json"
ALT = Path(__file__).with_name("alt.json")

WIDTHS = (960, 1440, 1920)
WEBP_QUALITY = "82"
# content width: 100vw minus page padding, capped by the 1100px page shell
SIZES = "(max-width: 640px) calc(100vw - 48px), (max-width: 1100px) calc(100vw - 96px), 1004px"
LONG_TEXT = 300  # characters of body text before a slide gets a readable text block

STYLES_VERSION = "20261202-2"
PORTFOLIO_JS_VERSION = "20261202-1"
FONTS_VERSION = "20260909-1"
PRIVACY_CSS_VERSION = "20260923-3"
PREFETCH_VERSION = "20261008-1"
SITE_JS_VERSION = "20261202-1"
PRIVACY_JS_VERSION = "20261111-1"

DESCRIPTION = "portfolio of alex markin: photography, painting, drawing and digital work, 2023–2026."


def slug_id(node_id):
    return node_id.replace(":", "-")


def slugify(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "section"


def load_manifest(path):
    data = json.loads(Path(path).read_text())
    slides = data["slides"] if isinstance(data, dict) else data
    for s in slides:
        for key in ("id", "index", "skipped", "fingerprint", "width", "height"):
            if key not in s:
                sys.exit(f"manifest slide is missing {key!r}: {s}")
    return data, slides


def load_state():
    if not STATE.exists():
        return {}
    return {s["id"]: s for s in json.loads(STATE.read_text())["slides"]}


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        sys.exit(f"not a PNG: {path}")
    return struct.unpack(">II", head[16:24])


def needs_export(slide, state):
    old = state.get(slide["id"])
    if not old or old.get("fingerprint") != slide["fingerprint"]:
        return True
    return not all((ROOT / f["path"]).exists() for f in old.get("files", []))


def cmd_plan(args):
    _, slides = load_manifest(args.manifest)
    state = load_state()
    visible = [s for s in slides if not s["skipped"]]
    todo = [s for s in visible if args.all or needs_export(s, state)]
    print(f"{len(visible)} visible slides, {len(slides) - len(visible)} skipped, {len(todo)} to export")
    for s in todo:
        print(f"{s['index']:>3}  {s['id']:<10} -> {slug_id(s['id'])}.png")


def encode(png, dest_stem, src_width):
    files = []
    widths = [w for w in WIDTHS if w < src_width] + [min(src_width, WIDTHS[-1])]
    for w in sorted(set(widths)):
        out = dest_stem.with_name(f"{dest_stem.name}-{w}.webp")
        cmd = ["cwebp", "-quiet", "-q", WEBP_QUALITY, "-m", "6", "-metadata", "none"]
        if w != src_width:
            cmd += ["-resize", str(w), "0"]
        subprocess.run(cmd + [str(png), "-o", str(out)], check=True)
        files.append({"width": w, "path": str(out.relative_to(ROOT)), "bytes": out.stat().st_size})
    return files


def encode_og(png, fingerprint):
    out = IMG / f"og-{fingerprint}.jpg"
    if not out.exists():
        subprocess.run(
            ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "70",
             "--resampleWidth", "1200", str(png), "--out", str(out)],
            check=True, capture_output=True,
        )
    return str(out.relative_to(ROOT))


def heading_of(slide):
    """The section title a slide starts, if any. An essay slide titled with a
    caption-sized layer that ends in a year, like "(up)rooted. greece, 2023",
    still starts one."""
    if slide["titles"]:
        return slide["titles"][0]
    caption = slide["captions"][0] if slide["captions"] else ""
    if re.search(r"\b(19|20)\d\d$", caption) and body_text_length(slide) >= LONG_TEXT:
        return caption
    return None


def alt_text(slide, alts):
    """Slide text, then the alt.json description. The section heading is left
    out because the h2 right above the image already says it. A slide whose
    only content is its heading gets empty alt: the h2 carries it."""
    long_body = body_text_length(slide) >= LONG_TEXT
    label = slide["titles"] + slide["captions"] + ([] if long_body else slide["body"])
    label = [" ".join(t.split()) for t in label if t.strip() and t != slide.get("heading")]
    desc = alts.get(slide["id"], "").strip()
    parts = [p for p in ("; ".join(label), desc) if p]
    if not parts:
        return "" if slide.get("heading") else f"slide {slide['position']}"
    text = ": ".join(parts)
    if long_body:
        text += " (text below)"
    return text


def body_text_length(slide):
    return sum(len(b) for b in slide["body"])


def paragraphs(slide):
    out = []
    for block in slide["body"]:
        out += [p.strip() for p in block.split("\n") if p.strip()]
    return out


def img_tag(slide, eager):
    files = slide["files"]
    largest = files[-1]
    srcset = ", ".join(f"/{f['path']} {f['width']}w" for f in files)
    fallback = next((f for f in files if f["width"] >= 960), largest)
    loading = 'fetchpriority="high"' if eager else 'loading="lazy"'
    return (
        f'<img src="/{fallback["path"]}" srcset="{srcset}" sizes="{SIZES}" '
        f'width="{slide["width"]}" height="{slide["height"]}" {loading} decoding="async" '
        f'alt="{html.escape(slide["alt"], quote=True)}" />'
    )


def figure(slide, eager=False):
    num = f"{slide['position']:02d}"
    lines = [f'      <figure class="slide" id="slide-{num}">', f"        {img_tag(slide, eager)}"]
    if body_text_length(slide) >= LONG_TEXT:
        about = html.escape(slide.get("group") or "", quote=False)
        hidden = f'<span class="sr-only">: {about}</span>' if about else ""
        lines.append('        <details class="slide-text">')
        lines.append(f"          <summary>read the text{hidden}</summary>")
        lines.append('          <div class="slide-text-body">')
        for p in paragraphs(slide):
            lines.append(f"            <p>{html.escape(p, quote=False)}</p>")
        lines.append("          </div>")
        lines.append("        </details>")
    lines.append("      </figure>")
    return "\n".join(lines)


def group_slides(slides):
    """Split the slides after the cover into titled sections, in deck order.
    Section anchors never collide with each other or with the slide-NN ids."""
    groups = []
    used = {f"slide-{s['position']:02d}" for s in slides}
    for s in slides[1:]:
        s["heading"] = heading_of(s)
        if s["heading"] or not groups:
            title = s["heading"] or "untitled"
            base = anchor = slugify(title)
            n = 1
            while anchor in used:
                n += 1
                anchor = f"{base}-{n}"
            used.add(anchor)
            groups.append({"title": title, "anchor": anchor, "slides": []})
        s["group"] = groups[-1]["title"]
        groups[-1]["slides"].append(s)
    return groups


def render(slides, groups, og_path, updated):
    cover = slides[0]
    contents_rows = "\n".join(
        f'            <li class="row"><a href="#{g["anchor"]}">{html.escape(g["title"], quote=False)}</a>'
        f'<span class="leader"></span><span class="tag">{len(g["slides"])} slide{"" if len(g["slides"]) == 1 else "s"}</span></li>'
        for g in groups
    )
    sections = []
    for g in groups:
        body = "\n".join(figure(s) for s in g["slides"])
        sections.append(
            f'    <section class="slide-group" aria-labelledby="{g["anchor"]}">\n'
            f'      <h2 class="heading" id="{g["anchor"]}">{html.escape(g["title"], quote=False)}</h2>\n'
            f"{body}\n"
            f"    </section>"
        )

    og = f"https://alex-markin.com/{og_path}"
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <title>alex markin · portfolio</title>
  <meta name="description" content="{DESCRIPTION}" />
  <!-- generated by scripts/portfolio/build.py from the figma deck; edit the
       script, not this file. unlisted: shared directly, never linked from the
       site and kept out of search results. the page is still public, so treat
       it as visible to anyone who has the url. -->
  <meta name="robots" content="noindex, noimageindex, follow" />
  <link rel="canonical" href="https://alex-markin.com/portfolio/" />

  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

  <meta property="og:title" content="alex markin · portfolio" />
  <meta property="og:description" content="{DESCRIPTION}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://alex-markin.com/portfolio/" />
  <meta property="og:image" content="{og}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="{round(1200 * cover['height'] / cover['width'])}" />
  <meta property="og:image:alt" content="{html.escape(cover['alt'], quote=True)}" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="alex markin · portfolio" />
  <meta name="twitter:description" content="{DESCRIPTION}" />
  <meta name="twitter:image" content="{og}" />

  <link rel="stylesheet" href="/fonts.css?v={FONTS_VERSION}" />
  <link rel="stylesheet" href="/styles.css?v={STYLES_VERSION}" />
  <link rel="stylesheet" href="/privacy.css?v={PRIVACY_CSS_VERSION}" />
  <script src="/prefetch.js?v={PREFETCH_VERSION}" defer></script>
</head>
<body>
  <main class="page">
    <div class="columns">
      <div class="stack">
        <header class="catalogue-header">
          <h1 class="name"><a href="/">alex markin</a></h1>
          <p class="tagline">portfolio</p>
          <p class="meta">photography · painting · drawing · digital work</p>
          <button class="present-button" type="button" data-present-start hidden>present</button>
        </header>
      </div>
    </div>

    <div class="slides">
{figure(cover, eager=True)}
    </div>

    <div class="columns">
      <div class="stack">
        <section>
          <h2 class="heading">contents</h2>
          <ul class="links portfolio-contents">
{contents_rows}
          </ul>
        </section>
      </div>
    </div>

    <div class="slides">
{chr(10).join(sections)}
    </div>

    <footer class="footer">
      <a class="footer-date" href="https://github.com/murlexander/alex-markin-website" target="_blank" rel="noopener">upd {updated}</a>
      <button class="copy-markdown" type="button" data-copy-markdown aria-label="copy page as markdown" aria-live="polite"><span class="copy-markdown-label copy-markdown-label--full" aria-hidden="true">copy as markdown</span><span class="copy-markdown-label copy-markdown-label--compact" aria-hidden="true">copy</span><span class="copy-markdown-label copy-markdown-label--icon" aria-hidden="true">⧉</span><span class="copy-markdown-feedback" aria-hidden="true"></span></button>
      <a class="footer-domain internal-link" href="/">alex-markin.com</a>
    </footer>
  </main>

  <script src="/site.js?v={SITE_JS_VERSION}"></script>
  <script src="/privacy.js?v={PRIVACY_JS_VERSION}"></script>
  <script src="/portfolio.js?v={PORTFOLIO_JS_VERSION}"></script>
</body>
</html>
"""


def cmd_build(args):
    if not shutil.which("cwebp"):
        sys.exit("cwebp not found: brew install webp")
    meta, slides = load_manifest(args.manifest)
    state = load_state()
    alts = {k: v for k, v in json.loads(ALT.read_text()).items() if not k.startswith("_")}
    png_dir = Path(args.png_dir) if args.png_dir else None
    IMG.mkdir(parents=True, exist_ok=True)

    file_key = meta.get("fileKey") if isinstance(meta, dict) else None
    old_key = json.loads(STATE.read_text()).get("fileKey") if STATE.exists() else None
    if file_key and old_key and file_key != old_key:
        sys.exit(f"manifest is from figma file {file_key}, but the page was built from {old_key}")

    visible = [dict(s) for s in slides if not s["skipped"]]
    if not visible:
        sys.exit("no visible slides in the manifest")

    # check every export before encoding anything, so a missing PNG leaves no partial output
    todo = []
    for pos, s in enumerate(visible, 1):
        s["position"] = pos
        if args.all or needs_export(s, state):
            png = png_dir / f"{slug_id(s['id'])}.png" if png_dir else None
            if not png or not png.exists():
                sys.exit(f"slide {s['index']} ({s['id']}) changed: export it to {slug_id(s['id'])}.png and pass --png-dir")
            w, h = png_size(png)
            if abs(w / h - s["width"] / s["height"]) > 0.01:
                sys.exit(f"{png.name} is {w}x{h}, but the slide is {s['width']}x{s['height']}")
            todo.append((s, png, w))
        else:
            s["files"] = state[s["id"]]["files"]
    cover = visible[0]
    cover_png = png_dir / f"{slug_id(cover['id'])}.png" if png_dir else None
    og_name = f"img/og-{cover['fingerprint']}.jpg"
    if not (OUT / og_name).exists() and not (cover_png and cover_png.exists()):
        sys.exit(f"cover changed: export {slug_id(cover['id'])}.png for the social preview")

    for s, png, w in todo:
        s["files"] = encode(png, IMG / f"{slug_id(s['id'])}-{s['fingerprint']}", w)

    groups = group_slides(visible)
    missing_alt = []
    for s in visible:
        if s["id"] not in alts and not s["titles"] and not s["captions"]:
            missing_alt.append(f"{s['index']} ({s['id']})")
        s["alt"] = alt_text(s, alts)

    og_path = encode_og(cover_png, cover["fingerprint"]) if not (OUT / og_name).exists() else f"portfolio/{og_name}"
    page = render(visible, groups, og_path, dt.date.today().isoformat())

    keep = {f["path"] for s in visible for f in s["files"]} | {og_path}
    (OUT / "index.html").write_text(page)
    record = {
        "fileKey": file_key or old_key,
        "readAt": meta.get("readAt") if isinstance(meta, dict) else None,
        "builtAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "skipped": [{"index": s["index"], "id": s["id"]} for s in slides if s["skipped"]],
        "slides": [
            {k: s.get(k) for k in ("index", "position", "id", "fingerprint", "width", "height", "heading", "titles", "captions", "body", "alt", "files")}
            for s in visible
        ],
    }
    STATE.write_text(json.dumps(record, ensure_ascii=False, indent=1) + "\n")

    # delete only after the new page is written, so it never points at a missing file
    removed = 0
    for f in IMG.iterdir():
        if str(f.relative_to(ROOT)) not in keep:
            f.unlink()
            removed += 1

    total = sum(f["bytes"] for s in visible for f in s["files"])
    at = {w: sum(next((f["bytes"] for f in s["files"] if f["width"] == w), s["files"][-1]["bytes"]) for s in visible) for w in WIDTHS}
    print(f"{len(visible)} slides, {len(record['skipped'])} skipped, {removed} stale files removed")
    print("all slides at " + ", ".join(f"{w}w: {b / 1e6:.1f} MB" for w, b in at.items()) + f"; on disk {total / 1e6:.1f} MB")
    if missing_alt:
        print("no description in alt.json for slides: " + ", ".join(missing_alt))
    with_media = [f"{s['index']} ({s['id']})" for s in visible if s.get("media")]
    if with_media:
        print("video or embeds shown only as a still on slides: " + ", ".join(with_media))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    plan = sub.add_parser("plan", help="list slides that need a new export")
    plan.add_argument("manifest")
    plan.add_argument("--all", action="store_true", help="list every visible slide")
    build = sub.add_parser("build", help="encode PNGs and write the page")
    build.add_argument("manifest")
    build.add_argument("--png-dir", help="folder of <node-id>.png exports, e.g. 62-6.png")
    build.add_argument("--all", action="store_true", help="re-encode every slide from --png-dir")
    args = p.parse_args()
    {"plan": cmd_plan, "build": cmd_build}[args.cmd](args)


if __name__ == "__main__":
    main()
