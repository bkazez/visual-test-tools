// Measure the visual and cognitive complexity of a rendered web page or HTML
// mockup (web, macOS, or iOS). Driven by bin/cognitive-complexity.
//
// Measures what makes a screen feel noisy vs calm:
//   - Visible DOM density (total visible elements, div/span count, interactive controls)
//   - Typographic sprawl (distinct font families, sizes, weights, and style combos)
//   - Color sprawl (distinct text, background, and border colors)
//   - Spatial alignment entropy (distinct X left-edges and Y top-edges, clustered ±3 px)
//   - Packed micro-metadata (strings chaining multiple facts with · / • / |,
//     e.g. "9 tracks · 112 plays · Listed · 3d ago")
//
// Auto-excludes mockup-serve's own injected bar so mockups measure only the design.

export function measureComplexity({ fullPage = false, ignoreSelector = '' } = {}) {
  const view = { w: innerWidth, h: innerHeight };
  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch]';
  const BUILTIN_IGNORE = '#__mockup_serve_root, [data-mockup-serve], .ms-bar, .ms-toolbar, .mockup-bar';
  const skipSel = ignoreSelector ? `${BUILTIN_IGNORE}, ${ignoreSelector}` : BUILTIN_IGNORE;

  const isIgnored = (el) => {
    try { return !!(el.matches(skipSel) || el.closest(skipSel)); } catch { return false; }
  };

  const isTransparent = (c) => {
    if (!c || c === 'transparent' || c === 'none') return true;
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return false;
    const parts = m[1].split(',').map(s => Number(s.trim()));
    return parts.length === 4 && parts[3] === 0;
  };

  const normColor = (c) => {
    if (!c) return null;
    const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/);
    if (!m) return c;
    const r = Math.round(Number(m[1]));
    const g = Math.round(Number(m[2]));
    const b = Math.round(Number(m[3]));
    const a = m[4] === undefined ? 1 : Math.round(Number(m[4]) * 20) / 20;
    if (a === 0) return null;
    return a === 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  };

  const clusterPositions = (vals, tol = 3) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const clusters = [];
    for (const v of sorted) {
      const last = clusters[clusters.length - 1];
      if (!last || v - last.max > tol) {
        clusters.push({ min: v, max: v, count: 1, sum: v });
      } else {
        last.max = v;
        last.count += 1;
        last.sum += v;
      }
    }
    return clusters.map(c => ({ pos: Math.round(c.sum / c.count), count: c.count }));
  };

  const visible = (el, r) => {
    if (r.width < 1 || r.height < 1) return false;
    if (r.right <= 0 || r.left >= view.w) return false;
    if (!fullPage && (r.bottom <= 0 || r.top >= view.h)) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.01;
  };

  const hasDirectText = (el) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim().length > 0) return true;
    }
    return false;
  };

  let visibleElements = 0;
  let divSpanCount = 0;
  let interactiveCount = 0;

  const fontFamilyCounts = new Map();
  const fontSizeCounts = new Map();
  const fontWeightCounts = new Map();
  const typeStyleCounts = new Map();
  const textColorCounts = new Map();
  const bgColorCounts = new Map();
  const borderColorCounts = new Map();

  const xEdges = [];
  const yEdges = [];
  const packedLines = [];
  const seenPacked = new Set();
  const contentRects = [];
  let wordCount = 0;

  const inc = (map, key) => map.set(key, (map.get(key) || 0) + 1);

  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') continue;
    if (isIgnored(el)) continue;
    const r = el.getBoundingClientRect();
    if (!visible(el, r)) continue;

    visibleElements += 1;
    if (el.tagName === 'DIV' || el.tagName === 'SPAN') divSpanCount += 1;

    const s = getComputedStyle(el);
    const isInteractive = el.matches(INTERACTIVE);
    if (isInteractive) interactiveCount += 1;

    const bg = normColor(s.backgroundColor);
    if (bg) inc(bgColorCounts, bg);

    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') {
        const bc = normColor(s[`border${side}Color`]);
        if (bc) inc(borderColorCounts, bc);
      }
    }

    const directText = hasDirectText(el);
    const isLeafText = directText && el.children.length === 0;
    const hasOwnBorder = ['Top', 'Right', 'Bottom', 'Left'].some(
      side => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && !isTransparent(s[`border${side}Color`])
    );

    if (directText || isInteractive) {
      const fam = (s.fontFamily.split(',')[0] || '').replace(/['"]/g, '').trim();
      const size = Math.round(parseFloat(s.fontSize) * 2) / 2;
      const weight = s.fontWeight;
      const tc = normColor(s.color);
      if (fam) inc(fontFamilyCounts, fam);
      if (size) inc(fontSizeCounts, size);
      if (weight) inc(fontWeightCounts, weight);
      if (fam && size) inc(typeStyleCounts, `${fam} ${size}px/${weight}`);
      if (tc) inc(textColorCounts, tc);
    }

    // Collect foreground content boxes for viewport whitespace calculation:
    // exact text ranges, interactive controls, and non-background media/cards.
    if (directText) {
      for (const n of el.childNodes) {
        if (n.nodeType !== 3) continue;
        const txt = n.textContent.trim();
        if (!txt) continue;
        wordCount += txt.split(/\s+/).length;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const tr of range.getClientRects()) {
          if (tr.width > 0 && tr.height > 0) contentRects.push(tr);
        }
      }
    }
    const isFullBgMedia = (el.tagName === 'IMG' || el.tagName === 'VIDEO') && r.width > view.w * 0.85 && r.height > view.h * 0.55;
    if (isInteractive || ((el.tagName === 'IMG' || el.tagName === 'SVG' || el.tagName === 'VIDEO') && !isFullBgMedia)) {
      contentRects.push(r);
    } else if (s.backgroundImage && s.backgroundImage !== 'none' && r.width < view.w * 0.8) {
      contentRects.push(r);
    }

    // Track meaningful visual alignment edges (text anchors, controls, bordered/filled boxes).
    if (directText || isInteractive || bg || hasOwnBorder) {
      xEdges.push(r.left);
      yEdges.push(r.top);
    }

    // Detect packed micro-metadata strings like "9 tracks · 112 plays · Listed · 3d ago".
    // Check leaf blocks and small metadata containers (<= 140 chars) with separator glyphs.
    const text = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (text.length > 0 && text.length <= 140 && (isLeafText || (directText && el.children.length <= 3))) {
      const sepMatches = text.match(/\s[·•|]\s/g);
      if (sepMatches && sepMatches.length >= 2 && !seenPacked.has(text)) {
        seenPacked.add(text);
        const facts = text.split(/\s[·•|]\s/).map(p => p.trim()).filter(Boolean).length;
        packedLines.push({ text, facts });
      }
    }
  }

  const xClusters = clusterPositions(xEdges, 3);
  const yClusters = clusterPositions(yEdges, 3);

  const fontSizes = [...fontSizeCounts.keys()].sort((a, b) => a - b);
  const straySizes = [...fontSizeCounts.entries()]
    .filter(([, count]) => count === 1)
    .map(([size]) => size)
    .sort((a, b) => a - b);

  const distinctColors = new Set([...textColorCounts.keys(), ...bgColorCounts.keys(), ...borderColorCounts.keys()]);
  const totalPackedFacts = packedLines.reduce((sum, p) => sum + p.facts, 0);
  const maxFactsPerLine = packedLines.reduce((m, p) => Math.max(m, p.facts), 0);

  // Measure open breathing space (whitespace %) across the viewport via a 60x40 cell grid.
  const GW = 60, GH = 40;
  const maxY = fullPage ? Math.max(view.h, document.documentElement.scrollHeight) : view.h;
  const occupied = new Uint8Array(GW * GH);
  for (const cr of contentRects) {
    const x0 = Math.max(0, Math.floor((cr.left / view.w) * GW));
    const x1 = Math.min(GW - 1, Math.floor((cr.right / view.w) * GW));
    const y0 = Math.max(0, Math.floor((cr.top / maxY) * GH));
    const y1 = Math.min(GH - 1, Math.floor((cr.bottom / maxY) * GH));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) occupied[y * GW + x] = 1;
    }
  }
  let occCount = 0;
  for (let i = 0; i < occupied.length; i++) occCount += occupied[i];
  const whitespacePct = Math.round((1 - occCount / (GW * GH)) * 100);
  // Generous whitespace calms perception (80% -> 0.70x); crowding amplifies it (20% -> 1.30x).
  const whitespaceFactor = +Math.min(1.4, Math.max(0.6, 1.5 - whitespacePct / 100)).toFixed(2);

  // Weighted composite score (lower = calmer; transparent breakdown reported alongside):
  const breakdown = {
    dom: +(visibleElements * 0.15).toFixed(1),
    controls: +(interactiveCount * 0.6).toFixed(1),
    words: +(wordCount * 0.12).toFixed(1),
    typography: +(typeStyleCounts.size * 2.5 + Math.max(0, fontFamilyCounts.size - 1) * 8).toFixed(1),
    colors: +(distinctColors.size * 1.5).toFixed(1),
    alignment: +(xClusters.length * 2.0 + yClusters.length * 0.4).toFixed(1),
    packedMetadata: +(packedLines.length * 4 + totalPackedFacts * 1.5).toFixed(1),
  };
  const rawScore = Object.values(breakdown).reduce((a, b) => a + b, 0);
  const score = Math.round(rawScore * whitespaceFactor);

  return {
    viewport: `${view.w}x${view.h}`,
    scope: fullPage ? 'full-page' : 'viewport',
    score,
    rawScore: Math.round(rawScore),
    whitespacePct,
    whitespaceFactor,
    breakdown,
    metrics: {
      visibleElements,
      divSpanCount,
      interactiveCount,
      wordCount,
      whitespacePct,
      fontFamilies: [...fontFamilyCounts.keys()],
      fontSizes,
      straySizes,
      fontWeights: [...fontWeightCounts.keys()].sort(),
      typeStyles: typeStyleCounts.size,
      textColors: textColorCounts.size,
      bgColors: bgColorCounts.size,
      borderColors: borderColorCounts.size,
      distinctColors: distinctColors.size,
      xAlignPoints: xClusters.length,
      yAlignPoints: yClusters.length,
      packedLines: packedLines.length,
      maxFactsPerLine,
    },
    offenders: {
      packedLines: packedLines.sort((a, b) => b.facts - a.facts).slice(0, 8),
      strayXEdges: xClusters.filter(c => c.count === 1).map(c => c.pos).slice(0, 12),
      typeStyleList: [...typeStyleCounts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (×${n})`),
    },
  };
}
