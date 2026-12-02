// Read-only manifest of the portfolio deck, for /portfolio.
// Run it through the Figma MCP `use_figma` tool on the Slides file (no edits are made).
// Save the returned JSON as the manifest that scripts/portfolio/build.py reads.
//
// For each slide in deck order it returns the node id, whether the slide is
// skipped (hidden in presentations), its size, the visible text sorted into
// titles, captions and body lines, and a fingerprint of everything that affects
// how it renders. build.py compares fingerprints with portfolio/slides.json, so
// only slides that changed need a new export.

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function round(n) { return Math.round(n * 100) / 100; }

function describe(node, ox, oy) {
  const parts = [node.id, node.type, node.visible, round(node.opacity ?? 1), round(node.rotation ?? 0)];
  const box = node.absoluteBoundingBox;
  if (box) parts.push(round(box.x - ox), round(box.y - oy), round(box.width), round(box.height));
  if ('fills' in node && Array.isArray(node.fills)) parts.push(JSON.stringify(node.fills));
  if ('strokes' in node && Array.isArray(node.strokes)) parts.push(JSON.stringify(node.strokes));
  if ('effects' in node && Array.isArray(node.effects)) parts.push(JSON.stringify(node.effects));
  if ('cornerRadius' in node && typeof node.cornerRadius === 'number') parts.push(node.cornerRadius);
  if ('clipsContent' in node) parts.push(node.clipsContent);
  if (node.type === 'TEXT') {
    parts.push(node.characters);
    parts.push(JSON.stringify(node.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'letterSpacing', 'lineHeight', 'textCase'])));
    parts.push(node.textAlignHorizontal, node.textAlignVertical);
  }
  if ('vectorPaths' in node) parts.push(JSON.stringify(node.vectorPaths));
  return parts.join('|');
}

function isVisible(node, slide) {
  for (let n = node; n && n !== slide; n = n.parent) if (!n.visible) return false;
  return true;
}

function classify(t) {
  const name = t.name.trim();
  const size = typeof t.fontSize === 'number' ? t.fontSize : 0;
  if (/^(H1|Header 1|Title)$/i.test(name)) return 'title';
  if (/^Header 2$/i.test(name)) return 'title';
  if (/^Header 3$/i.test(name)) return 'caption';
  if (size >= 35) return 'title';
  return 'body';
}

// figma's renderer draws GIF image fills blank, so exports of those slides
// lose the animation. find them by their bytes (GIF87a / GIF89a).
const gifHashes = new Map();
async function isGif(hash) {
  if (!gifHashes.has(hash)) {
    const image = figma.getImageByHash(hash);
    const bytes = image ? await image.getBytesAsync() : new Uint8Array();
    gifHashes.set(hash, String.fromCharCode(bytes[0], bytes[1], bytes[2]) === 'GIF');
  }
  return gifHashes.get(hash);
}

const slides = [];
let index = 0;
for (const row of figma.getSlideGrid()) {
  for (const slide of row) {
    index++;
    const sb = slide.absoluteBoundingBox;
    const ox = sb ? sb.x : 0;
    const oy = sb ? sb.y : 0;
    const all = [slide, ...slide.findAll(() => true)];
    const fingerprint = fnv1a(all.map(n => describe(n, ox, oy)).join('\n'));

    const texts = slide.findAllWithCriteria({ types: ['TEXT'] })
      .filter(t => isVisible(t, slide) && t.characters.trim())
      .map(t => {
        const b = t.absoluteBoundingBox;
        return { kind: classify(t), text: t.characters, x: b.x - ox, y: b.y - oy, w: b.width };
      });

    const titles = texts.filter(t => t.kind === 'title').sort((a, b) => a.y - b.y || a.x - b.x).map(t => t.text.trim());
    const captions = texts.filter(t => t.kind === 'caption').sort((a, b) => a.y - b.y || a.x - b.x).map(t => t.text.trim());

    // body text in reading order: left column then right column, top to
    // bottom; nodes sharing a baseline row (a date beside its entry) join up.
    const half = slide.width / 2;
    const body = texts.filter(t => t.kind === 'body')
      .map(t => ({ ...t, col: t.x + Math.min(t.w, half) / 2 < half ? 0 : 1 }))
      .sort((a, b) => a.col - b.col || a.y - b.y || a.x - b.x);
    const lines = [];
    let prev = null;
    for (const t of body) {
      if (prev && prev.col === t.col && Math.abs(prev.y - t.y) < 6) {
        lines[lines.length - 1] += ' · ' + t.text.trim();
      } else {
        lines.push(t.text.trim());
      }
      prev = t;
    }

    // video fills and embeds don't survive a still export; count them so the
    // build can say which slides lose something on the page
    const media = all.filter(n =>
      ['EMBED', 'LINK_UNFURL', 'MEDIA'].includes(n.type) ||
      ('fills' in n && Array.isArray(n.fills) && n.fills.some(f => f.type === 'VIDEO'))
    ).length;

    const gifs = [];
    for (const n of all) {
      if (!('fills' in n) || !Array.isArray(n.fills) || !isVisible(n, slide)) continue;
      for (const f of n.fills) {
        if (f.type !== 'IMAGE' || f.visible === false || !f.imageHash || !(await isGif(f.imageHash))) continue;
        const b = n.absoluteBoundingBox;
        gifs.push({ node: n.id, x: round(b.x - ox), y: round(b.y - oy), w: round(b.width), h: round(b.height), scaleMode: f.scaleMode });
      }
    }

    slides.push({
      index,
      id: slide.id,
      skipped: slide.isSkippedSlide,
      media,
      gifs,
      width: Math.round(slide.width),
      height: Math.round(slide.height),
      fingerprint,
      titles,
      captions,
      body: lines,
    });
  }
}

return { fileKey: figma.fileKey ?? null, readAt: new Date().toISOString(), slides };
