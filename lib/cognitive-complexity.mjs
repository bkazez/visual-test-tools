// Measure the visual, cognitive, and Bauhaus design complexity of a rendered
// web page or HTML mockup (web, macOS, or iOS). Driven by bin/cognitive-complexity.
//
// Measures both perceptual noise AND Bauhaus/Swiss design discipline:
//   - Visible DOM density, interactive controls, word count, and viewport whitespace %
//   - Typographic sprawl & scale contrast (flags timid size half-steps < 1.45x)
//   - Visual-to-text balance (flags text-heavy walls with no pictorial/geometric form)
//   - Geometric form discipline (corner-radius sprawl and generic wide pill boxes)
//   - Rhythm consistency (flags jagged, uneven sibling lists with wild height variance)
//   - Spatial alignment & 2/3/4-column grid snap ratio
//   - Packed micro-metadata ("9 tracks · 112 plays · Listed · 3d ago")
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
  const radiusCounts = new Map();

  const xEdges = [];
  const yEdges = [];
  const blockLefts = [];
  const packedLines = [];
  const seenPacked = new Set();
  const contentRects = [];
  const textRects = [];
  const visualRects = [];
  const widePills = [];
  const jaggedLists = [];
  let wordCount = 0;

  const inc = (map, key) => map.set(key, (map.get(key) || 0) + 1);

  const labelFor = (el) => {
    const h = el.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > .col-title');
    if (h) return h.innerText.trim().slice(0, 32);
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').slice(0, 32);
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean)[0] : '';
    return cls ? `.${cls}` : el.tagName.toLowerCase();
  };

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

    // Geometric form discipline: track corner radii on visible filled/bordered/media boxes.
    const isMediaBox = el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS' || (s.backgroundImage && s.backgroundImage !== 'none');
    if ((bg || hasOwnBorder || isMediaBox) && r.width >= 20 && r.height >= 20 && r.width < view.w * 0.98) {
      const tl = parseFloat(s.borderTopLeftRadius) || 0;
      const tr = parseFloat(s.borderTopRightRadius) || 0;
      const br = parseFloat(s.borderBottomRightRadius) || 0;
      const bl = parseFloat(s.borderBottomLeftRadius) || 0;
      const maxR = Math.max(tl, tr, br, bl);
      const isSmallCircle = Math.abs(r.width - r.height) <= 4 && r.width <= 48 && maxR >= r.width / 2 - 2;
      if (!isSmallCircle) {
        const isPill = maxR >= Math.min(r.width, r.height) / 2 - 1 && maxR >= 16 && r.width > r.height * 1.4;
        const radKey = isPill ? 'pill' : `${Math.round(maxR)}px`;
        inc(radiusCounts, radKey);
        if (isPill && r.width >= 200) {
          widePills.push(`${labelFor(el)} (${Math.round(r.width)}×${Math.round(r.height)})`);
        }
      }
    }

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

    // Collect foreground content boxes separately for text vs meaningful visual form.
    if (directText) {
      for (const n of el.childNodes) {
        if (n.nodeType !== 3) continue;
        const txt = n.textContent.trim();
        if (!txt) continue;
        wordCount += txt.split(/\s+/).length;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const tr of range.getClientRects()) {
          if (tr.width > 0 && tr.height > 0) {
            contentRects.push(tr);
            textRects.push(tr);
          }
        }
      }
    }
    const isFullBgMedia = (el.tagName === 'IMG' || el.tagName === 'VIDEO') && r.width > view.w * 0.85 && r.height > view.h * 0.55;
    const isVisualEl = (
      ((el.tagName === 'IMG' || el.tagName === 'SVG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS') && !isFullBgMedia && r.width >= 28 && r.height >= 28) ||
      (s.backgroundImage && s.backgroundImage !== 'none' && r.width < view.w * 0.8 && r.width >= 28 && r.height >= 28)
    );
    if (isVisualEl) {
      contentRects.push(r);
      visualRects.push(r);
    } else if (isInteractive) {
      contentRects.push(r);
    }

    // Track meaningful visual alignment edges (text anchors, controls, bordered/filled boxes).
    if (directText || isInteractive || bg || hasOwnBorder) {
      xEdges.push(r.left);
      yEdges.push(r.top);
      if (r.left > 4 && r.width >= 80 && r.width < view.w * 0.96) {
        blockLefts.push(r.left);
      }
    }

    // Rhythm consistency: detect jagged sibling lists (repeating items with wild height variance).
    if (el.children.length >= 3 && el.tagName !== 'NAV') {
      const groups = new Map();
      for (const ch of el.children) {
        if (isIgnored(ch)) continue;
        const cr = ch.getBoundingClientRect();
        if (!visible(ch, cr) || cr.height < 16) continue;
        const key = `${ch.tagName}:${typeof ch.className === 'string' ? ch.className.trim() : ''}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(cr);
      }
      for (const rects of groups.values()) {
        if (rects.length < 3) continue;
        // Skip horizontal single-row bars where top edges are equal.
        const uniqueRows = clusterPositions(rects.map(x => x.top), 6).length;
        if (uniqueRows < 2) continue;
        const heights = rects.map(x => Math.round(x.height));
        const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
        if (mean < 18) continue;
        const variance = heights.reduce((a, h) => a + (h - mean) ** 2, 0) / heights.length;
        const cv = Math.sqrt(variance) / mean;
        if (cv > 0.30) {
          jaggedLists.push({
            container: labelFor(el),
            cv: +cv.toFixed(2),
            heights,
          });
        }
      }
    }

    // Detect packed micro-metadata strings like "9 tracks · 112 plays · Listed · 3d ago".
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

  // Typographic scale contrast: flag adjacent font-size pairs with timid ratios (1.04x..1.45x).
  const fontSizes = [...fontSizeCounts.keys()].sort((a, b) => a - b);
  const straySizes = [...fontSizeCounts.entries()]
    .filter(([, count]) => count === 1)
    .map(([size]) => size)
    .sort((a, b) => a - b);
  const weakTypeSteps = [];
  for (let i = 0; i < fontSizes.length - 1; i++) {
    const ratio = fontSizes[i + 1] / fontSizes[i];
    if (ratio > 1.04 && ratio < 1.45) {
      weakTypeSteps.push(`${fontSizes[i]}→${fontSizes[i + 1]}px (${ratio.toFixed(2)}×)`);
    }
  }
  // Focal hierarchy ratio: largest size vs most-used body size.
  const dominantBodySize = [...fontSizeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 16;
  const maxFontSize = fontSizes[fontSizes.length - 1] || dominantBodySize;
  const focalRatio = +(maxFontSize / dominantBodySize).toFixed(2);

  // 2/3/4-column Bauhaus grid fit against primary block left edges.
  let bestGrid = { cols: 3, snapPct: 100, offGridCount: 0 };
  if (blockLefts.length >= 3) {
    const minL = Math.min(...blockLefts);
    const frameW = Math.max(320, view.w - minL * 2);
    let bestHits = -1;
    for (const cols of [2, 3, 4]) {
      for (const gutter of [0, 16, 24, 32, 44]) {
        const colW = (frameW - gutter * (cols - 1)) / cols;
        const lines = [];
        for (let c = 0; c < cols; c++) lines.push(minL + c * (colW + gutter));
        const hits = blockLefts.filter(x => lines.some(lx => Math.abs(x - lx) <= 8)).length;
        if (hits > bestHits) {
          bestHits = hits;
          bestGrid = {
            cols,
            snapPct: Math.round((hits / blockLefts.length) * 100),
            offGridCount: blockLefts.length - hits,
          };
        }
      }
    }
  }

  const distinctColors = new Set([...textColorCounts.keys(), ...bgColorCounts.keys(), ...borderColorCounts.keys()]);
  const distinctRadii = [...radiusCounts.keys()];
  const totalPackedFacts = packedLines.reduce((sum, p) => sum + p.facts, 0);
  const maxFactsPerLine = packedLines.reduce((m, p) => Math.max(m, p.facts), 0);

  // Measure open breathing space (whitespace %) AND text-vs-visual balance via a 60x40 grid.
  const GW = 60, GH = 40;
  const maxY = fullPage ? Math.max(view.h, document.documentElement.scrollHeight) : view.h;
  const fillGrid = (rects) => {
    const grid = new Uint8Array(GW * GH);
    for (const cr of rects) {
      const x0 = Math.max(0, Math.floor((cr.left / view.w) * GW));
      const x1 = Math.min(GW - 1, Math.floor((cr.right / view.w) * GW));
      const y0 = Math.max(0, Math.floor((cr.top / maxY) * GH));
      const y1 = Math.min(GH - 1, Math.floor((cr.bottom / maxY) * GH));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) grid[y * GW + x] = 1;
      }
    }
    let c = 0;
    for (let i = 0; i < grid.length; i++) c += grid[i];
    return c;
  };
  const occCount = fillGrid(contentRects);
  const textCells = fillGrid(textRects);
  const visualCells = fillGrid(visualRects);
  const whitespacePct = Math.round((1 - occCount / (GW * GH)) * 100);
  const textSharePct = (textCells + visualCells) > 0
    ? Math.round((textCells / (textCells + visualCells)) * 100)
    : 100;
  const visualPct = Math.round((visualCells / (GW * GH)) * 100);

  // Generous whitespace calms perception (80% -> 0.70x); crowding amplifies it (20% -> 1.30x).
  const whitespaceFactor = +Math.min(1.4, Math.max(0.6, 1.5 - whitespacePct / 100)).toFixed(2);

  // Bauhaus discipline penalties:
  const textHeavyPenalty = textSharePct > 80 ? Math.round((textSharePct - 80) * 0.6) : 0;
  const radiusPenalty = Math.max(0, distinctRadii.length - 2) * 3 + widePills.length * 4;
  const rhythmPenalty = jaggedLists.length * 6;
  const scalePenalty = weakTypeSteps.length * 4 + (fontSizes.length >= 2 && focalRatio < 2.0 ? 6 : 0);
  const gridPenalty = bestGrid.snapPct < 85 ? Math.round((85 - bestGrid.snapPct) * 0.25) : 0;
  const bauhausPenalty = +(textHeavyPenalty + radiusPenalty + rhythmPenalty + scalePenalty + gridPenalty).toFixed(1);

  // Weighted composite score (lower = calmer & cleaner Bauhaus discipline):
  const breakdown = {
    dom: +(visibleElements * 0.15).toFixed(1),
    controls: +(interactiveCount * 0.6).toFixed(1),
    words: +(wordCount * 0.12).toFixed(1),
    typography: +(typeStyleCounts.size * 2.5 + Math.max(0, fontFamilyCounts.size - 1) * 8).toFixed(1),
    colors: +(distinctColors.size * 1.5).toFixed(1),
    alignment: +(xClusters.length * 2.0 + yClusters.length * 0.4).toFixed(1),
    packedMetadata: +(packedLines.length * 4 + totalPackedFacts * 1.5).toFixed(1),
    bauhaus: bauhausPenalty,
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
      textSharePct,
      visualPct,
      fontFamilies: [...fontFamilyCounts.keys()],
      fontSizes,
      straySizes,
      weakTypeSteps,
      focalRatio,
      fontWeights: [...fontWeightCounts.keys()].sort(),
      typeStyles: typeStyleCounts.size,
      textColors: textColorCounts.size,
      bgColors: bgColorCounts.size,
      borderColors: borderColorCounts.size,
      distinctColors: distinctColors.size,
      distinctRadii,
      widePills: widePills.length,
      jaggedLists: jaggedLists.length,
      bestGrid: `${bestGrid.cols}-col`,
      gridSnapPct: bestGrid.snapPct,
      xAlignPoints: xClusters.length,
      yAlignPoints: yClusters.length,
      packedLines: packedLines.length,
      maxFactsPerLine,
    },
    offenders: {
      weakTypeSteps,
      widePills: widePills.slice(0, 6),
      jaggedLists: jaggedLists.slice(0, 6),
      packedLines: packedLines.sort((a, b) => b.facts - a.facts).slice(0, 8),
      strayXEdges: xClusters.filter(c => c.count === 1).map(c => c.pos).slice(0, 12),
      typeStyleList: [...typeStyleCounts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (×${n})`),
    },
  };
}
