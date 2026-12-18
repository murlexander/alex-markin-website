#!/usr/bin/env python3
"""Build /portfolio from the Figma Slides portfolio deck.

The page mirrors the deck: one image per visible slide, in deck order, grouped
into the chapters in CHAPTERS and, inside each, into projects by slide title.
Chapter openers (text-only slides) are written out as live text, and long slide
text (essays, the cv) is written out under the image. Refresh steps are in
scripts/portfolio/README.md.

  plan   compare a fresh manifest with portfolio/slides.json and list the
         slides that need a new PNG export
  build  encode the exported PNGs and write portfolio/index.html,
         portfolio/slides.json and portfolio/img/

A slide with a GIF image fill (manifest "gifs") can't use the still export,
because Figma's renderer draws GIF fills blank. Put the GIF file placed in Figma
next to <id>.png as <id>.gif, or its frames as PNGs in <id>.frames/ (sharper
when the frames exist at a higher resolution; a frame-ms file sets their time,
1500 ms by default). The build composites each frame into the GIF's rectangle
over the still export, then writes an animated WebP plus a still first frame
for visitors who prefer reduced motion.

Needs `cwebp`, `img2webp` (brew install webp), `ffmpeg` and macOS `sips`.
No Python packages.
"""

import argparse
import datetime as dt
import html
import hashlib
import json
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "portfolio"
IMG = OUT / "img"
STATE = OUT / "slides.json"
ALT = Path(__file__).with_name("alt.json")

WIDTHS = (960, 1440, 1920)
WEBP_QUALITY = "82"
# content width: 100vw minus page padding, capped by the 1100px page shell
# text in the deck that stays off the public page (the HKU deck's cover carries the
# student number). the cover image itself comes from a web-only export, see README.
REDACT = [re.compile(r"^student number: *\d+\n?", re.M), re.compile(r"\n*^web version: .*$", re.M)]

SIZES = "(max-width: 640px) calc(100vw - 48px), (max-width: 1100px) calc(100vw - 96px), 1004px"
LONG_TEXT = 300  # characters of body text before a slide gets a readable text block

STYLES_VERSION = "20261218-1"
PORTFOLIO_JS_VERSION = "20261218-1"
FONTS_VERSION = "20260909-1"
PRIVACY_CSS_VERSION = "20260923-3"
PREFETCH_VERSION = "20261008-1"
SITE_JS_VERSION = "20261218-1"
PRIVACY_JS_VERSION = "20261111-1"

# the page's chapters, in deck order: (chapter name, first title of the slide that
# starts it). hand-kept; the build stops if a start title is missing.
CHAPTERS = [
    ("about", "about"),
    ("photography", "the self in the world, 2026"),  # no photography opener slide
    ("abstraction", "abstraction"),
    ("mixed and political art", "mixed and political art"),
    ("painting and drawing", "painting and drawing"),
    ("digital experiments", "digital experiments"),
    ("cv", "cv"),
]
# chapter-start slides that hold only text: the page shows their text under the
# chapter heading and hides the image, which present mode still shows
OPENERS = {"about", "abstraction", "mixed and political art", "painting and drawing", "digital experiments"}
# slides left off the page and out of present mode, by first title: the deck's own
# table of contents, whose page numbers mean nothing on the web
DROP_TITLES = {"contents"}
# titled slides that continue the project before them (process, references, a
# second page): they join that project instead of starting their own
CONTINUES = {
    "reference: lee friedlander", "“longing”", "google earth screenshots",
    "earth patterns, process", "reference: gerhard richter",
    "meld: looping back to abstract painting",
}
# figma page-number layers come through as text that is only a number
PAGE_NUMBER = re.compile(r"^\s*\d{1,3}\s*$")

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
        for key in ("titles", "captions", "body"):
            if key in s:
                s[key] = [t for t in (redact(t) for t in s[key]) if t.strip() and not PAGE_NUMBER.match(t)]
    return data, slides


def web_slides(slides):
    """The slides the page shows: visible ones, minus DROP_TITLES."""
    return [s for s in slides if not s["skipped"]
            and not (s.get("titles") and s["titles"][0].strip() in DROP_TITLES)]


def redact(text):
    for pattern in REDACT:
        text = pattern.sub("", text)
    return text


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
    files = old.get("files", []) + (old.get("still") or [])
    return not all((ROOT / f["path"]).exists() for f in files)


def frames_dir(png_dir, slide):
    return png_dir / f"{slug_id(slide['id'])}.frames" if png_dir else None


def cmd_plan(args):
    _, slides = load_manifest(args.manifest)
    state = load_state()
    visible = web_slides(slides)
    todo = [s for s in visible if args.all or needs_export(s, state)]
    print(f"{len(visible)} slides on the page, {len(slides) - len(visible)} skipped or dropped, {len(todo)} to export")
    for s in todo:
        extra = f"  + {slug_id(s['id'])}.frames/ (GIF fill, see build.py)" if s.get("gifs") else ""
        print(f"{s['index']:>3}  {s['id']:<10} -> {slug_id(s['id'])}.png{extra}")


def encode(png, dest_stem, src_width):
    files = []
    for w in widths_for(src_width):
        out = dest_stem.with_name(f"{dest_stem.name}-{w}.webp")
        cmd = ["cwebp", "-quiet", "-q", WEBP_QUALITY, "-m", "6", "-metadata", "none"]
        if w != src_width:
            cmd += ["-resize", str(w), "0"]
        subprocess.run(cmd + [str(png), "-o", str(out)], check=True)
        files.append({"width": w, "path": str(out.relative_to(ROOT)), "bytes": out.stat().st_size})
    return files


def widths_for(src_width):
    return sorted(set([w for w in WIDTHS if w < src_width] + [min(src_width, WIDTHS[-1])]))


def natural_key(path):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", path.name)]


def check_animated(slide, png_dir):
    """Return the frame source for a slide with a GIF fill (a frames folder or
    the GIF itself), or stop with the reason."""
    gifs = slide.get("gifs") or []
    if len(gifs) != 1:
        sys.exit(f"slide {slide['index']} ({slide['id']}) has {len(gifs)} GIF fills; the build handles exactly one")
    if gifs[0].get("scaleMode") != "FILL":
        sys.exit(f"slide {slide['index']}: GIF fill uses {gifs[0].get('scaleMode')}; the build handles FILL only")
    folder = frames_dir(png_dir, slide)
    frames = sorted(folder.glob("*.png"), key=natural_key) if folder and folder.is_dir() else []
    if len(frames) >= 2:
        return frames
    gif = png_dir / f"{slug_id(slide['id'])}.gif" if png_dir else None
    if gif and gif.exists():
        return gif
    sys.exit(f"slide {slide['index']} ({slide['id']}) has a GIF fill, which figma exports blank: "
             f"put the GIF next to its PNG as {slug_id(slide['id'])}.gif, "
             f"or its frames as PNGs in {slug_id(slide['id'])}.frames/")


def source_hash(frames):
    """Short hash of the animation source, so new frames get new file names even
    when the slide's figma fingerprint is unchanged (the GIF is only drawn blank)."""
    h = hashlib.sha1()
    for f in [frames] if isinstance(frames, Path) else frames:
        h.update(f.read_bytes())
    if not isinstance(frames, Path):
        ms_file = frames[0].parent / "frame-ms"
        h.update(ms_file.read_bytes() if ms_file.exists() else b"1500")
    return h.hexdigest()[:8]


def gif_frames(gif, tmp):
    """Split a GIF into PNG frames and return them with the first frame's time in ms."""
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(gif), "-fps_mode", "passthrough",
                    str(tmp / "g%04d.png")], check=True)
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                            "frame=duration_time", "-of", "csv=p=0", str(gif)],
                           check=True, capture_output=True, text=True).stdout.split()
    ms = round(float(probe[0]) * 1000) if probe and probe[0] not in ("", "N/A") else 1500
    return sorted(tmp.glob("g*.png")), ms


def encode_animated(png, frames, slide, dest_stem):
    """Composite each GIF frame into its rectangle over the still export, clipped
    at the slide edge, then encode an animated WebP and a still of frame one."""
    gif = slide["gifs"][0]
    src_w, src_h = png_size(png)
    k = src_w / slide["width"]
    x, y = round(gif["x"] * k), round(gif["y"] * k)
    w, h = round(gif["w"] * k), round(gif["h"] * k)
    files, still = [], []
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        if isinstance(frames, Path):
            frames, frame_ms = gif_frames(frames, tmp)
        else:
            ms_file = frames[0].parent / "frame-ms"
            frame_ms = int(ms_file.read_text().strip()) if ms_file.exists() else 1500
        for i, frame in enumerate(frames):
            # FILL: cover the rectangle and crop the overflow from the centre
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-i", str(png), "-i", str(frame), "-filter_complex",
                 f"[1:v]scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h}[f];"
                 f"[0:v][f]overlay={x}:{y}:format=rgb,format=rgb24", "-frames:v", "1", str(tmp / f"c{i:03d}.png")],
                check=True,
            )
        composed = sorted(tmp.glob("c*.png"))
        for width in widths_for(src_w):
            sized = composed
            if width != src_w:
                sized = []
                for c in composed:
                    out = tmp / f"w{width}-{c.name}"
                    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(c), "-vf",
                                    f"scale={width}:-2:flags=lanczos", str(out)], check=True)
                    sized.append(out)
            anim = dest_stem.with_name(f"{dest_stem.name}-{width}.webp")
            subprocess.run(["img2webp", "-loop", "0", "-lossy", "-q", "75", "-m", "6", "-d", str(frame_ms)]
                           + [str(f) for f in sized] + ["-o", str(anim)], check=True, capture_output=True)
            files.append({"width": width, "path": str(anim.relative_to(ROOT)), "bytes": anim.stat().st_size})
            first = dest_stem.with_name(f"{dest_stem.name}-still-{width}.webp")
            subprocess.run(["cwebp", "-quiet", "-q", WEBP_QUALITY, "-m", "6", "-metadata", "none",
                            str(sized[0]), "-o", str(first)], check=True)
            still.append({"width": width, "path": str(first.relative_to(ROOT)), "bytes": first.stat().st_size})
    return files, still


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
    if slide.get("opener"):
        # the page hides an opener's image, so its alt (read out in present
        # mode) carries the whole slide: heading, then text
        text = " ".join(" ".join(t.split()) for t in slide["body"])
        return ": ".join(p for p in (slide["heading"], text) if p)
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


def opener_paragraphs(slide):
    """An opener's body split into paragraphs on blank lines; each paragraph is a
    list of its lines, so line breaks inside it (a quote's attribution) stay."""
    out = []
    for block in slide["body"]:
        for para in re.split(r"\n\s*\n", block):
            lines = [line.strip() for line in para.split("\n") if line.strip()]
            if lines:
                out.append(lines)
    return out


def srcset_of(files):
    return ", ".join(f"/{f['path']} {f['width']}w" for f in files)


def img_tag(slide, eager):
    files = slide["files"]
    fallback = next((f for f in files if f["width"] >= 960), files[-1])
    loading = 'fetchpriority="high"' if eager else 'loading="lazy"'
    img = (
        f'<img src="/{fallback["path"]}" srcset="{srcset_of(files)}" sizes="{SIZES}" '
        f'width="{slide["width"]}" height="{slide["height"]}" {loading} decoding="async" '
        f'alt="{html.escape(slide["alt"], quote=True)}" />'
    )
    if not slide.get("still"):
        return img
    # animated slide: visitors who prefer reduced motion get the first frame
    return (
        f'<picture><source media="(prefers-reduced-motion: reduce)" srcset="{srcset_of(slide["still"])}" '
        f'sizes="{SIZES}" data-still />{img}</picture>'
    )


def figure(slide, eager=False, indent=6):
    num = f"{slide['position']:02d}"
    pad = " " * indent
    # an opener's image stays in the DOM for present mode; the page shows its text
    attrs = " hidden" if slide.get("opener") else ""
    lines = [f'<figure class="slide" id="slide-{num}"{attrs}>', f"  {img_tag(slide, eager)}"]
    if body_text_length(slide) >= LONG_TEXT and not slide.get("opener"):
        about = html.escape(" ".join((slide.get("group") or "").split()), quote=False)
        hidden = f'<span class="sr-only">: {about}</span>' if about else ""
        lines.append('  <details class="slide-text">')
        lines.append(f"    <summary>read as text{hidden}</summary>")
        lines.append('    <div class="slide-text-body">')
        for p in paragraphs(slide):
            lines.append(f"      <p>{html.escape(p, quote=False)}</p>")
        lines.append("    </div>")
        lines.append("  </details>")
    lines.append("</figure>")
    return "\n".join(pad + line for line in lines)


def group_slides(slides):
    """Split the slides after the cover into the CHAPTERS, then each chapter into
    projects: a slide with a title (see heading_of) starts a new project. A
    chapter's opener slide belongs to the chapter, not to a project. Anchors keep
    the deck's titles, in deck order, and never collide with each other or with
    the slide-NN ids."""
    body = slides[1:]
    firsts = [s["titles"][0].strip() if s["titles"] else None for s in body]
    starts = []
    for name, title in CHAPTERS:
        if title not in firsts:
            sys.exit(f"chapter {name!r} starts at a slide titled {title!r}, but no slide has that title; "
                     "fix CHAPTERS in scripts/portfolio/build.py")
        starts.append(firsts.index(title))
    if starts != sorted(starts):
        sys.exit("CHAPTERS is out of deck order: " + ", ".join(f"{n} at slide {body[i]['index']}"
                 for (n, _), i in zip(CHAPTERS, starts)))
    if starts[0] != 0:
        sys.exit(f"slides before the first chapter ({CHAPTERS[0][1]!r}) belong to no chapter: "
                 + ", ".join(f"{s['index']} ({s['id']})" for s in body[:starts[0]]))
    unknown = OPENERS - {t for _, t in CHAPTERS}
    if unknown:
        sys.exit(f"OPENERS names titles that start no chapter: {', '.join(sorted(unknown))}")
    missing = CONTINUES - {" ".join(h.split()) for h in (heading_of(s) for s in body) if h}
    if missing:
        sys.exit(f"CONTINUES names titles no slide has: {', '.join(sorted(missing))}")

    used = {f"slide-{s['position']:02d}" for s in slides}

    def anchor_for(title):
        base = anchor = slugify(title)
        n = 1
        while anchor in used:
            n += 1
            anchor = f"{base}-{n}"
        used.add(anchor)
        return anchor

    chapters = []
    bounds = starts[1:] + [len(body)]
    for (name, title), a, b in zip(CHAPTERS, starts, bounds):
        chapter = {"title": name, "anchor": anchor_for(name), "opener": None, "projects": []}
        for i, s in enumerate(body[a:b]):
            s["heading"] = heading_of(s)
            if i == 0 and title in OPENERS:
                s["opener"] = True
                s["group"] = name
                chapter["opener"] = s
                continue
            # a project titled like its chapter needs no heading of its own (the cv)
            continues = s["heading"] and " ".join(s["heading"].split()) in CONTINUES
            starts_project = (s["heading"] and not continues) or not chapter["projects"]
            if starts_project:
                project_title = s["heading"] if s["heading"] and s["heading"].strip() != name else None
                chapter["projects"].append({
                    "title": project_title,
                    "anchor": anchor_for(project_title) if project_title else None,
                    "slides": [],
                })
            s["group"] = chapter["projects"][-1]["title"] or name
            chapter["projects"][-1]["slides"].append(s)
        chapters.append(chapter)
    return chapters


def render_chapter(c):
    """A chapter: its heading, the opener's text, then its projects. The opener
    figure goes first and hidden, so present mode keeps deck order. A project
    titled like the chapter (the cv) puts its slides straight in the chapter.
    The slide-group class is what site.js reads for copy-as-markdown."""
    title = html.escape(c["title"], quote=False)
    out = [f'    <section class="slide-group chapter" aria-labelledby="{c["anchor"]}">']
    if c["opener"]:
        out.append(figure(c["opener"]))
    out.append(f'      <h2 class="heading" id="{c["anchor"]}">{title}</h2>')
    if c["opener"]:
        out.append('      <div class="chapter-text">')
        for lines in opener_paragraphs(c["opener"]):
            out.append("        <p>" + "<br />".join(html.escape(l, quote=False) for l in lines) + "</p>")
        out.append("      </div>")
    for p in c["projects"]:
        if not p["title"]:
            out += [figure(s) for s in p["slides"]]
            continue
        out.append(f'      <div class="slide-group project" id="{p["anchor"]}">')
        out.append(f'        <h3 class="heading sr-only">{html.escape(" ".join(p["title"].split()), quote=False)}</h3>')
        out += [figure(s, indent=8) for s in p["slides"]]
        out.append("      </div>")
    out.append("    </section>")
    return "\n".join(out)


def render(slides, chapters, og_path, updated):
    cover = slides[0]
    contents_rows = "\n".join(
        f'            <li class="row"><a href="#{c["anchor"]}">{html.escape(c["title"], quote=False)}</a></li>'
        for c in chapters
    )
    sections = [render_chapter(c) for c in chapters]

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
    <header class="catalogue-header portfolio-header">
      <div class="portfolio-title">
        <h1 class="name"><a href="/">alex markin</a></h1>
        <p class="tagline">portfolio</p>
      </div>
      <button class="present-button" type="button" data-present-start hidden>view as slides</button>
    </header>

    <div class="portfolio-cover">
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
        if not args.switch_deck:
            sys.exit(f"manifest is from figma file {file_key}, but the page was built from {old_key}; "
                     "pass --switch-deck --all to rebuild from the new deck")
        if not args.all:
            sys.exit("--switch-deck needs --all: every slide must be exported from the new deck")

    visible = [dict(s) for s in web_slides(slides)]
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
            frames = check_animated(s, png_dir) if s.get("gifs") else None
            todo.append((s, png, w, frames))
        else:
            s["files"] = state[s["id"]]["files"]
            s["still"] = state[s["id"]].get("still")
    cover = visible[0]
    cover_png = png_dir / f"{slug_id(cover['id'])}.png" if png_dir else None
    og_name = f"img/og-{cover['fingerprint']}.jpg"
    if not (OUT / og_name).exists() and not (cover_png and cover_png.exists()):
        sys.exit(f"cover changed: export {slug_id(cover['id'])}.png for the social preview")

    # check CHAPTERS before any encoding, so a bad table stops the build early
    chapters = group_slides(visible)

    for s, png, w, frames in todo:
        stem = IMG / f"{slug_id(s['id'])}-{s['fingerprint']}"
        if frames:
            stem = stem.with_name(f"{stem.name}-a{source_hash(frames)}")
            s["files"], s["still"] = encode_animated(png, frames, s, stem)
        else:
            s["files"], s["still"] = encode(png, stem, w), None

    missing_alt = []
    for s in visible:
        if s["id"] not in alts and not s["titles"] and not s["captions"]:
            missing_alt.append(f"{s['index']} ({s['id']})")
        s["alt"] = alt_text(s, alts)

    og_path = encode_og(cover_png, cover["fingerprint"]) if not (OUT / og_name).exists() else f"portfolio/{og_name}"
    page = render(visible, chapters, og_path, dt.date.today().isoformat())

    keep = {f["path"] for s in visible for f in s["files"] + (s.get("still") or [])} | {og_path}
    (OUT / "index.html").write_text(page)
    record = {
        "fileKey": file_key or old_key,
        "readAt": meta.get("readAt") if isinstance(meta, dict) else None,
        "builtAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "skipped": [{"index": s["index"], "id": s["id"]} for s in slides if s["skipped"]],
        "dropped": [{"index": s["index"], "id": s["id"]} for s in slides if not s["skipped"] and s not in web_slides(slides)],
        "slides": [
            {k: s.get(k) for k in ("index", "position", "id", "fingerprint", "width", "height", "heading", "opener", "titles", "captions", "body", "alt", "gifs", "files", "still")}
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
    print(f"{len(visible)} slides, {len(record['skipped'])} skipped, {len(record['dropped'])} dropped, "
          f"{len(chapters)} chapters, {removed} stale files removed")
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
    build.add_argument("--switch-deck", action="store_true", help="accept a manifest from a different figma file (needs --all)")
    args = p.parse_args()
    {"plan": cmd_plan, "build": cmd_build}[args.cmd](args)


if __name__ == "__main__":
    main()
