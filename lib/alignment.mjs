// Deterministic check for slightly misaligned fields, rows, and baselines on a
// web page. Intended for both CLI use (bin/alignment) and Puppeteer test suites.
//
// Detects four classes of visual misalignment without guessing:
//   1. STICKY TRAP: a `position: sticky` element whose nearest overflow ancestor
//      uses `overflow: hidden` (which silently creates a scroll container and
//      displaces sticky text downward by its `top` offset instead of clipping).
//   2. GRID / TABLE ROW DRIFT: cells starting on the same CSS Grid row or HTML
//      table row whose first visible text baselines differ by more than TOLERANCE.
//   3. FLEX ROW DRIFT: horizontal flex/inline-flex peers on the same line whose
//      baselines (or optical midlines for mixed-size controls) drift by > TOLERANCE.
//   4. NEAR-MISS DRIFT: any two horizontally adjacent first-line text runs whose
//      vertical boxes overlap (so the eye reads them as one line) yet their
//      baselines differ by (TOLERANCE, MAX_NEAR_MISS] px.

export function findAlignmentProblems({
  tolerance = 1.5,
  maxNearMiss = 12,
  fullPage = true,
  ignoreSelector = '',
} = {}) {
  const ctx = document.createElement('canvas').getContext('2d');
  const ratioCache = new Map();

  function baselineRatio(el) {
    const cs = getComputedStyle(el);
    const key = `${cs.fontWeight}|${cs.fontSize}|${cs.fontFamily}`;
    if (ratioCache.has(key)) return ratioCache.get(key);
    let ratio = 0.78;
    if (ctx) {
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const m = ctx.measureText('Hg');
      const asc = m.fontBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent;
      if (Number.isFinite(asc) && Number.isFinite(desc) && asc + desc > 0) {
        ratio = asc / (asc + desc);
      }
    }
    ratioCache.set(key, ratio);
    return ratio;
  }

  function isHidden(el) {
    if (!el || el.nodeType !== 1) return true;
    if (ignoreSelector && el.closest(ignoreSelector)) return true;
    if (el.closest('[aria-hidden="true"], .sr, .sr-only, .visually-hidden')) return true;
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return true;
      if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return true;
    }
    return false;
  }

  function firstTextMetrics(el) {
    if (!el || isHidden(el)) return null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const raw = node.nodeValue || '';
      const idx = raw.search(/\S/);
      if (idx < 0) continue;
      const host = node.parentElement;
      if (!host || isHidden(host)) continue;
      const hcs = getComputedStyle(host);
      if (hcs.verticalAlign === 'super' || hcs.verticalAlign === 'sub') continue;
      const rHost = host.getBoundingClientRect();
      if (rHost.width <= 1 && rHost.height <= 1) continue;
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, Math.min(idx + 1, raw.length));
      const rects = range.getClientRects();
      if (!rects.length) continue;
      const r = rects[0];
      if (r.width === 0 || r.height === 0) continue;
      // Full first-line horizontal span (for proximity checks)
      const fullRange = document.createRange();
      fullRange.setStart(node, idx);
      fullRange.setEnd(node, raw.trimEnd().length);
      const lineRect = fullRange.getClientRects()[0] || r;
      const ratio = baselineRatio(host);
      const baseline = r.top + r.height * ratio;
      return {
        el,
        host,
        text: (el.innerText || raw).trim().replace(/\s+/g, ' ').slice(0, 40),
        top: r.top,
        bottom: r.bottom,
        left: lineRect.left,
        right: lineRect.right,
        height: r.height,
        mid: (r.top + r.bottom) / 2,
        baseline,
        fontSize: parseFloat(hcs.fontSize) || 14,
        vertical: /^vertical/i.test(hcs.writingMode || ''),
      };
    }
    return null;
  }

  function fixedRoot(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).position === 'fixed') return n;
    }
    return null;
  }

  function scrollAncestor(el) {
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const ov = `${cs.overflowX} ${cs.overflowY}`;
      if (/(auto|scroll|hidden)/.test(ov)) return { node: n, cs };
    }
    return { node: document.scrollingElement || document.documentElement, cs: null };
  }

  // True when an element (or an ancestor inside `stopAt`) is legitimately clamped
  // by `position: sticky` because its containing block has scrolled above the scrollport.
  function isStickyClamped(el, stopAt) {
    for (let n = el; n && n !== stopAt && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.position === 'sticky') {
        const topOff = parseFloat(cs.top);
        if (!Number.isFinite(topOff)) continue;
        const sc = scrollAncestor(n);
        if (sc.cs && (sc.cs.overflowY === 'hidden' || sc.cs.overflowX === 'hidden')) {
          return false; // Trapped by overflow:hidden — that is a bug, not legitimate scroll clamping
        }
        const scTop = sc.node === document.documentElement || sc.node === document.body
          ? 0 : sc.node.getBoundingClientRect().top;
        const parentTop = n.parentElement ? n.parentElement.getBoundingClientRect().top : 0;
        if (parentTop < scTop + topOff + 2) return true;
      }
    }
    return false;
  }

  function inViewport(m) {
    if (fullPage) return true;
    return m.bottom > 0 && m.top < innerHeight && m.right > 0 && m.left < innerWidth;
  }

  function fmt(n) {
    return `${Math.round(n * 10) / 10}px`;
  }

  const problems = [];
  const seen = new Set();
  function add(kind, message, severity) {
    const key = `${kind}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ kind, severity, text: message });
  }

  // 1. STICKY TRAP: position:sticky inside an ancestor with overflow:hidden (use overflow:clip instead).
  for (const el of document.querySelectorAll('*')) {
    if (isHidden(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.position !== 'sticky') continue;
    const topOff = parseFloat(cs.top);
    if (!Number.isFinite(topOff) || topOff === 0) continue;
    const sc = scrollAncestor(el);
    if (sc.cs && (sc.cs.overflowY === 'hidden' || sc.cs.overflowX === 'hidden')) {
      const r = el.getBoundingClientRect();
      const pr = sc.node.getBoundingClientRect();
      if (r.height === 0 || pr.height === 0) continue;
      const m = firstTextMetrics(el);
      const label = m ? `"${m.text}"` : el.tagName.toLowerCase();
      const trapName = sc.node.tagName.toLowerCase() + (sc.node.className ? '.' + String(sc.node.className).trim().split(/\s+/).slice(0, 2).join('.') : '');
      add(
        'sticky-trap',
        `sticky trap: ${label} (top: ${fmt(topOff)}) is inside ${trapName} with overflow: hidden (use overflow: clip)`,
        topOff + 50,
      );
    }
  }

  // Unwrap display:contents children of a grid so grid items are inspected directly.
  function gridItemsOf(grid) {
    const out = [];
    const visit = (parent) => {
      for (const ch of parent.children) {
        const cs = getComputedStyle(ch);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (cs.display === 'contents') visit(ch);
        else out.push(ch);
      }
    };
    visit(grid);
    return out;
  }

  // 2. GRID / TABLE ROW DRIFT
  for (const el of document.querySelectorAll('*')) {
    if (isHidden(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'grid' || cs.display === 'inline-grid') {
      const items = gridItemsOf(el);
      const byRow = new Map();
      for (const item of items) {
        const ics = getComputedStyle(item);
        if (ics.position === 'absolute' || ics.position === 'fixed') continue;
        const rStart = parseInt(ics.gridRowStart, 10);
        // Group explicit gridRowStart rows, OR implicit single-row cells by shared container top within 4px
        const key = Number.isFinite(rStart) ? `r:${rStart}` : `y:${Math.round(item.getBoundingClientRect().top / 4)}`;
        if (!byRow.has(key)) byRow.set(key, []);
        byRow.get(key).push(item);
      }
      for (const [, cells] of byRow) {
        if (cells.length < 2) continue;
        const entries = [];
        for (const cell of cells) {
          if (isStickyClamped(cell, el)) continue;
          const m = firstTextMetrics(cell);
          if (!m || !inViewport(m)) continue;
          if (isStickyClamped(m.host, el)) continue;
          entries.push({ cell, m });
        }
        if (entries.length < 2) continue;
        const horiz = entries.filter(e => !e.m.vertical);
        if (horiz.length < 2) continue;
        // Sort left-to-right so the leftmost horizontal cell (e.g. date or row label) is the reference anchor.
        horiz.sort((a, b) => a.m.left - b.m.left);
        const anchor = horiz[0];
        for (let i = 1; i < horiz.length; i++) {
          const cur = horiz[i];
          // Must actually sit in separate horizontal columns (not stacked vertically)
          if (cur.m.left < anchor.m.right - 2) continue;
          const dy = cur.m.baseline - anchor.m.baseline;
          if (Math.abs(dy) > tolerance) {
            add(
              'grid-row',
              `row alignment: "${cur.m.text}" baseline is ${dy > 0 ? '+' : ''}${fmt(dy)} vs "${anchor.m.text}"`,
              Math.abs(dy),
            );
          }
        }
      }
    } else if (el.tagName === 'TR') {
      const cells = [...el.children].filter(c => c.tagName === 'TD' || c.tagName === 'TH');
      const entries = cells.map(c => firstTextMetrics(c)).filter(m => m && inViewport(m));
      if (entries.length >= 2) {
        entries.sort((a, b) => a.left - b.left);
        const anchor = entries[0];
        for (let i = 1; i < entries.length; i++) {
          const dy = entries[i].baseline - anchor.baseline;
          if (Math.abs(dy) > tolerance) {
            add(
              'table-row',
              `table alignment: "${entries[i].text}" baseline is ${dy > 0 ? '+' : ''}${fmt(dy)} vs "${anchor.text}"`,
              Math.abs(dy),
            );
          }
        }
      }
    }
  }

  // 3. FLEX HORIZONTAL ROW DRIFT
  for (const el of document.querySelectorAll('*')) {
    if (isHidden(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display !== 'flex' && cs.display !== 'inline-flex') continue;
    if (cs.flexDirection !== 'row' && cs.flexDirection !== 'row-reverse') continue;
    const kids = [...el.children].filter(c => {
      const kcs = getComputedStyle(c);
      return kcs.display !== 'none' && kcs.position !== 'absolute' && kcs.position !== 'fixed';
    });
    if (kids.length < 2) continue;
    const entries = [];
    for (const k of kids) {
      if (isStickyClamped(k, el)) continue;
      const m = firstTextMetrics(k);
      if (!m || !inViewport(m)) continue;
      if (isStickyClamped(m.host, el)) continue;
      entries.push({ k, m, r: k.getBoundingClientRect() });
    }
    if (entries.length < 2) continue;
    // Compare adjacent peers on the same horizontal flex line
    entries.sort((a, b) => a.m.left - b.m.left);
    const alignCenter = cs.alignItems === 'center';
    for (let i = 0; i < entries.length - 1; i++) {
      const a = entries[i], b = entries[i + 1];
      if (a.m.vertical !== b.m.vertical) continue;
      if (b.m.left < a.m.right - 2) continue;
      const vOverlap = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (vOverlap <= 0) continue;
      const sameSize = Math.abs(a.m.fontSize - b.m.fontSize) <= 1.5;
      const dy = sameSize || !alignCenter ? (b.m.baseline - a.m.baseline) : (b.m.mid - a.m.mid);
      if (Math.abs(dy) > tolerance && Math.abs(dy) <= maxNearMiss) {
        add(
          'flex-row',
          `flex alignment: "${b.m.text}" is ${dy > 0 ? '+' : ''}${fmt(dy)} vs "${a.m.text}"`,
          Math.abs(dy),
        );
      }
    }
  }

  // 4. NEAR-MISS VISUAL SCAN: catch any horizontally adjacent first-line text runs
  // whose vertical boxes overlap (read as one line) yet drift by (tolerance, maxNearMiss].
  const leaves = [];
  const leafSelector = 'a, button, h1, h2, h3, h4, p, label, td, th, li, span, div';
  for (const el of document.querySelectorAll(leafSelector)) {
    if (isHidden(el)) continue;
    // Only take tight text-bearing elements (direct non-empty text node child)
    let hasDirectText = false;
    for (const ch of el.childNodes) {
      if (ch.nodeType === 3 && /\S/.test(ch.nodeValue || '')) { hasDirectText = true; break; }
    }
    if (!hasDirectText) continue;
    if (isStickyClamped(el, null)) continue;
    const m = firstTextMetrics(el);
    if (!m || !inViewport(m)) continue;
    if (isStickyClamped(m.host, null)) continue;
    const sc = scrollAncestor(el).node;
    const fx = fixedRoot(el);
    leaves.push({ el, m, sc, fx });
  }
  // Sort by vertical position to prune comparisons in O(N * k)
  leaves.sort((a, b) => a.m.top - b.m.top || a.m.left - b.m.left);
  for (let i = 0; i < leaves.length; i++) {
    const a = leaves[i];
    for (let j = i + 1; j < leaves.length; j++) {
      const b = leaves[j];
      if (b.m.top > a.m.bottom + maxNearMiss) break;
      if (a.sc !== b.sc || a.fx !== b.fx) continue;
      if (a.m.vertical || b.m.vertical) continue;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // Skip two inline spans inside the same text block (e.g. a bold word inside a sentence)
      if (a.el.parentElement === b.el.parentElement && getComputedStyle(a.el).display === 'inline' && getComputedStyle(b.el).display === 'inline') continue;
      const left = a.m.left <= b.m.left ? a : b;
      const right = left === a ? b : a;
      const gapX = right.m.left - left.m.right;
      if (gapX < -1 || gapX > 160) continue;
      const overlapY = Math.min(left.m.bottom, right.m.bottom) - Math.max(left.m.top, right.m.top);
      const minH = Math.min(left.m.height, right.m.height);
      if (overlapY < minH * 0.25) continue;
      const dy = right.m.baseline - left.m.baseline;
      if (Math.abs(dy) > tolerance && Math.abs(dy) <= maxNearMiss) {
        add(
          'near-miss',
          `near-miss alignment: "${right.m.text}" baseline is ${dy > 0 ? '+' : ''}${fmt(dy)} vs "${left.m.text}"`,
          Math.abs(dy),
        );
      }
    }
  }

  return problems.sort((a, b) => b.severity - a.severity).map(p => p.text);
}
