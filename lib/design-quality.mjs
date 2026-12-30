// Deterministic Design Quality evaluator (0–100, higher = better) for any
// rendered web page or HTML mockup (web, macOS native, or iOS).
// Driven by bin/design-quality (and alias bin/cognitive-complexity).
//
// Evaluates 8 orthogonal dimensions grounded in Bauhaus/Swiss grid discipline,
// Gestalt psychology, cognitive load, and interactive ergonomics:
//   1. calm       (18%): viewport breathing space (55-80% sweet spot; blank pages penalized),
//                        DOM/control/word restraint
//   2. grid       (16%): 2/3/4-column grid snap %, alignment edge discipline, scroll-peek framing
//   3. typography (14%): single typeface, style restraint, Vignelli scale jumps (>=1.48x),
//                        focal size contrast (>=2.2x)
//   4. proximity  (14%): Gestalt Law of Proximity inside cards (inner text gap <= 6px and
//                        strictly tighter than outer media/card gap) + horizontal detached-pair check
//   5. purity     (12%): zero packed micro-metadata ("a · b · c"), zero ornamental numeric
//                        prefixes inside controls ("02 Put your..."), zero eyebrows/kickers
//   6. balance    (10%): text-to-visual form balance (flags text walls), corner-radius discipline
//                        & wide-pill detector, sibling list rhythm (height CV <= 0.25), color restraint
//   7. affordance (10%): unmistakable input/composer surface or 4-sided frame + clear action cue,
//                        single-focus discipline (no competing zones in one viewport)
//   8. ergonomics  (6%): touch targets (>=44x44 px, >=16 px apart), WCAG text contrast, zero broken media
//
// Auto-excludes mockup-serve chrome and .mockup-bar so mockups measure only the design.

export function evaluateDesignQuality({ fullPage = false, ignoreSelector = '' } = {}) {
  const view = { w: innerWidth, h: innerHeight };
  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch]';
  const BUILTIN_IGNORE = '#__mockup_serve_root, [data-mockup-serve], .ms-bar, .ms-toolbar, .mockup-bar';
  const skipSel = ignoreSelector ? `${BUILTIN_IGNORE}, ${ignoreSelector}` : BUILTIN_IGNORE;

  const isIgnored = (el) => {
    try { return !!(el.matches(skipSel) || el.closest(skipSel)); } catch { return false; }
  };

  const parseRgba = (c) => {
    if (!c || c === 'transparent' || c === 'none') return null;
    const m = c.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/);
    if (!m) return null;
    const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (a <= 0.01) return null;
    return { r, g, b, a };
  };

  const normColor = (c) => {
    const p = parseRgba(c);
    if (!p) return null;
    const r = Math.round(p.r), g = Math.round(p.g), b = Math.round(p.b);
    const a = Math.round(p.a * 20) / 20;
    return a >= 0.99 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  };

  const blend = (fg, bg) => {
    const a = fg.a;
    return {
      r: fg.r * a + bg.r * (1 - a),
      g: fg.g * a + bg.g * (1 - a),
      b: fg.b * a + bg.b * (1 - a),
      a: 1,
    };
  };

  const relLum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };

  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1), l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const pageBg = parseRgba(getComputedStyle(document.body).backgroundColor)
    || parseRgba(getComputedStyle(document.documentElement).backgroundColor)
    || { r: 255, g: 255, b: 255, a: 1 };

  const effectiveBg = (el) => {
    const stack = [];
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const p = parseRgba(getComputedStyle(cur).backgroundColor);
      if (p) stack.push(p);
    }
    let acc = pageBg;
    for (let i = stack.length - 1; i >= 0; i--) acc = blend(stack[i], acc);
    return acc;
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

  const labelFor = (el) => {
    const h = el.querySelector(':scope > h1, :scope > h2, :scope > h3');
    if (h) return h.innerText.trim().slice(0, 32);
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').slice(0, 32);
    const txt = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (txt && txt.length <= 36) return txt;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean)[0] : '';
    return cls ? `.${cls}` : el.tagName.toLowerCase();
  };

  const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

  let visibleElements = 0;
  let divSpanCount = 0;
  let interactiveCount = 0;
  let wordCount = 0;
  let brokenImages = 0;

  const fontFamilyCounts = new Map();
  const fontSizeCounts = new Map();
  const fontSizeUsage = {}; // rounded computed px -> up to 8 selectors, for --max-font-sizes
  const describeEl = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + [...el.classList].slice(0, 2).map((c) => `.${c}`).join('');
  const fontWeightCounts = new Map();
  const typeStyleCounts = new Map();
  const textColorCounts = new Map();
  const bgColorCounts = new Map();
  const borderColorCounts = new Map();
  const radiusCounts = new Map();

  const xEdges = [];
  const yEdges = [];
  const blockLefts = [];
  const contentRects = [];
  const textRects = [];
  const visualRects = [];
  const interactiveBoxes = [];

  const packedLines = [];
  const seenPacked = new Set();
  const ornamentalPrefixes = [];
  const eyebrows = [];
  const widePills = [];
  const harshSquareControls = [];
  const cornerIssues = [];
  const borderSegments = [];
  const sectionOverflows = [];
  const pageGridCols = new Map();
  const framedWindowMedia = [];
  const jaggedLists = [];
  const proximityIssues = [];
  const detachedPairs = [];
  const affordanceIssues = [];
  const touchIssues = [];
  const edgeIssues = [];
  const contrastIssues = [];
  const seenContrast = new Set();
  const fractionalFontSizes = [];
  const seenFractionalSizes = new Set();
  const controlLabelCounts = new Map();
  const visibleImages = [];
  const textOverlayCandidates = [];

  const inc = (map, key) => map.set(key, (map.get(key) || 0) + 1);

  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') continue;
    if (isIgnored(el)) continue;
    // Count an SVG as one visual element rather than inflating DOM counts with inner path/rect primitives.
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;

    const r = el.getBoundingClientRect();
    if (!visible(el, r)) continue;

    visibleElements += 1;
    if (el.tagName === 'DIV' || el.tagName === 'SPAN') divSpanCount += 1;
    if (el.tagName === 'IMG' && el.complete && el.naturalWidth === 0) brokenImages += 1;
    if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0 && r.width >= 120 && r.height >= 80) {
      visibleImages.push({ el, r, s: getComputedStyle(el) });
    }

    const s = getComputedStyle(el);

    // BAUHAUS GRID UNITY: record column counts of page-level multi-column CSS grids (>=80% viewport width).
    if ((s.display === 'grid' || s.display === 'inline-grid') && r.width >= view.w * 0.8 && r.height >= 40) {
      const tracks = (s.gridTemplateColumns || '').trim().split(/\s+/).map(parseFloat).filter(n => !Number.isNaN(n) && n >= 80);
      if (tracks.length >= 2) {
        if (!pageGridCols.has(tracks.length)) pageGridCols.set(tracks.length, []);
        pageGridCols.get(tracks.length).push(labelFor(el));
      }
    }

    // WHOLE-WINDOW SCREENSHOTS: never put a CSS border, contrasting box, or padding frame around a whole app window.
    if ((el.tagName === 'IMG' || el.tagName === 'VIDEO') && r.width >= 280 && r.height >= 140 && r.width < view.w * 0.96) {
      const srcStr = (el.getAttribute('src') || '') + ' ' + (el.getAttribute('poster') || '') + ' ' + (el.getAttribute('alt') || '') + ' ' + (el.getAttribute('aria-label') || '');
      const isWindowCapture = el.hasAttribute('data-window-media')
        || el.parentElement?.hasAttribute('data-window-media')
        || /from-app|window|timeline|editor|screenshot|studio app/i.test(srcStr);
      if (isWindowCapture) {
        const checkFrame = (node, tag) => {
          const ns = getComputedStyle(node);
          const hasBorder = ['Top', 'Right', 'Bottom', 'Left'].some(
            side => parseFloat(ns[`border${side}Width`]) > 0 && ns[`border${side}Style`] !== 'none' && !!parseRgba(ns[`border${side}Color`]),
          );
          const hasOutline = parseFloat(ns.outlineWidth) > 0 && ns.outlineStyle !== 'none' && !!parseRgba(ns.outlineColor);
          const pad = Math.max(parseFloat(ns.paddingTop) || 0, parseFloat(ns.paddingRight) || 0, parseFloat(ns.paddingBottom) || 0, parseFloat(ns.paddingLeft) || 0);
          const bgRaw = parseRgba(ns.backgroundColor);
          const bgContrasts = bgRaw ? Math.abs(relLum(blend(bgRaw, pageBg)) - relLum(pageBg)) >= 0.004 : false;
          const reasons = [];
          if (hasBorder) reasons.push('border');
          if (hasOutline) reasons.push('outline');
          if (pad >= 2) reasons.push(`${Math.round(pad)}px padding`);
          if (bgContrasts) reasons.push('contrasting background box');
          if (reasons.length) framedWindowMedia.push(`${tag} "${labelFor(el)}" has ${reasons.join(' + ')} around window screenshot`);
        };
        checkFrame(el, el.tagName.toLowerCase());
        const par = el.parentElement;
        if (par && par !== document.body && !isIgnored(par)) {
          const pr = par.getBoundingClientRect();
          if (Math.abs(pr.width - r.width) <= 48 && Math.abs(pr.height - r.height) <= 48) {
            checkFrame(par, labelFor(par));
          }
        }
      }
    }

    const isInteractive = el.matches(INTERACTIVE);
    if (isInteractive) {
      interactiveCount += 1;
      const lbl = (el.getAttribute('aria-label') || el.innerText || el.placeholder || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 36);
      interactiveBoxes.push({ el, r, label: lbl });
      const visText = (el.innerText || '').trim().replace(/\s+/g, ' ');
      if (visText.length >= 3 && visText.length <= 40 && !el.closest('nav')) {
        const key = visText.toLowerCase();
        if (!controlLabelCounts.has(key)) controlLabelCounts.set(key, { raw: visText, count: 0 });
        controlLabelCounts.get(key).count += 1;
      }
    }

    const bg = normColor(s.backgroundColor);
    if (bg) inc(bgColorCounts, bg);

    let borderSides = 0;
    let visibleBorderSides = 0;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') {
        borderSides += 1;
        const bc = normColor(s[`border${side}Color`]);
        if (bc) {
          inc(borderColorCounts, bc);
          visibleBorderSides += 1;
          const horiz = side === 'Top' || side === 'Bottom';
          borderSegments.push({
            el: labelFor(el),
            side,
            horiz,
            pos: Math.round(side === 'Top' ? r.top : side === 'Bottom' ? r.bottom : side === 'Left' ? r.left : r.right),
            span: horiz ? [Math.round(r.left), Math.round(r.right)] : [Math.round(r.top), Math.round(r.bottom)],
          });
        }
      }
    }
    const hasOwnBorder = visibleBorderSides > 0;

    // Corner radius discipline (neither harsh unstyled 0px boxes on controls nor generic wide pills)
    const isMediaBox = el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS'
      || (s.backgroundImage && s.backgroundImage !== 'none');
    if ((bg || hasOwnBorder || isMediaBox) && r.width >= 20 && r.height >= 20 && r.width < view.w * 0.98) {
      const maxR = Math.max(
        parseFloat(s.borderTopLeftRadius) || 0,
        parseFloat(s.borderTopRightRadius) || 0,
        parseFloat(s.borderBottomRightRadius) || 0,
        parseFloat(s.borderBottomLeftRadius) || 0,
      );
      const isSmallCircle = Math.abs(r.width - r.height) <= 4 && r.width <= 48 && maxR >= r.width / 2 - 2;
      if (!isSmallCircle) {
        const isPill = maxR >= Math.min(r.width, r.height) / 2 - 1 && maxR >= 16 && r.width > r.height * 1.4;
        inc(radiusCounts, isPill ? 'pill' : `${Math.round(maxR)}px`);
        if (isPill && r.width >= 220) {
          widePills.push(`${labelFor(el)} (${Math.round(r.width)}×${Math.round(r.height)})`);
        }
        const isStyledControlOrWell = (
          (isInteractive && (bg || visibleBorderSides === 4)) ||
          (el.tagName === 'FORM' && (bg || visibleBorderSides === 4))
        );
        if (isStyledControlOrWell && maxR < 3) {
          harshSquareControls.push(`${labelFor(el)} (radius ${Math.round(maxR)}px)`);
        }
        // iOS proportional & concentric corner check:
        // Large cards/wells (>=240x100) need generous >=14px curvature (not pinched 6-10px tips),
        // and nested rounded controls must have smaller radius than their enclosing rounded container.
        if (!isPill && maxR >= 3 && r.width >= 240 && r.height >= 100 && maxR < 14) {
          cornerIssues.push(`Large box "${labelFor(el)}" (${Math.round(r.width)}×${Math.round(r.height)}) has small ${Math.round(maxR)}px corners (use >=14px iOS-scale + corner-shape: squircle)`);
        }
        if (!isPill && maxR >= 4 && el.parentElement) {
          let anc = el.parentElement;
          for (let d = 0; d < 2 && anc && anc !== document.body; d++, anc = anc.parentElement) {
            const as = getComputedStyle(anc);
            const ancR = parseFloat(as.borderTopLeftRadius) || 0;
            if (ancR >= 6 && ancR < 100) {
              const ar = anc.getBoundingClientRect();
              const inset = Math.min(r.left - ar.left, ar.right - r.right, r.top - ar.top, ar.bottom - r.bottom);
              if (inset >= 6 && ancR < maxR + 4) {
                cornerIssues.push(`Non-concentric nested corners: "${labelFor(el)}" (${Math.round(maxR)}px) inside "${labelFor(anc)}" (${Math.round(ancR)}px)`);
              }
              break;
            }
          }
        }
      }
    }

    const directText = hasDirectText(el);
    const isLeafText = directText && el.children.length === 0;

    // Section/container clipping & overflow: flag text/controls sliced by an ancestor border or overflow:hidden/clip box
    if (directText || isInteractive) {
      for (let anc = el.parentElement; anc && anc !== document.body && anc !== document.documentElement; anc = anc.parentElement) {
        if (isIgnored(anc)) continue;
        const as = getComputedStyle(anc);
        const ar = anc.getBoundingClientRect();
        if (ar.height < 40) continue;
        const clipsY = as.overflowY === 'hidden' || as.overflowY === 'clip';
        const clipsX = as.overflowX === 'hidden' || as.overflowX === 'clip';
        const hasSecRule = anc.tagName === 'SECTION' && parseFloat(as.borderBottomWidth) > 0 && as.borderBottomStyle !== 'none' && !!parseRgba(as.borderBottomColor);
        if ((clipsY || hasSecRule) && r.bottom > ar.bottom + 2 && r.top < ar.bottom + 2) {
          sectionOverflows.push(`"${labelFor(el)}" clipped by ${labelFor(anc)} (${Math.round(r.bottom)}px > ${Math.round(ar.bottom)}px)`);
          break;
        }
        if (clipsX && r.width < ar.width && (r.right > ar.right + 2 || r.left < ar.left - 2) && r.left < ar.right && r.right > ar.left) {
          sectionOverflows.push(`"${labelFor(el)}" horizontally clipped by ${labelFor(anc)} (x=${Math.round(r.right)}px > ${Math.round(ar.right)}px)`);
          break;
        }
      }
    }

    // Viewport edge-hugging controls: interactive controls should never touch the top or side edges of the window
    if (isInteractive && r.width < view.w - 24) {
      if (window.scrollY === 0 && r.top >= -1 && r.top < 8) {
        edgeIssues.push(`"${labelFor(el)}" touches top viewport edge (top=${Math.round(r.top)}px < 8px)`);
      }
      if (r.left < 12 || r.right > view.w - 12) {
        edgeIssues.push(`"${labelFor(el)}" touches horizontal viewport edge (x=[${Math.round(r.left)}, ${Math.round(r.right)}] in ${view.w}px)`);
      }
    }

    if (directText || isInteractive) {
      const fam = (s.fontFamily.split(',')[0] || '').replace(/['"]/g, '').trim();
      const rawSize = parseFloat(s.fontSize);
      const size = Math.round(rawSize * 10) / 10;
      const weight = s.fontWeight;
      const tc = normColor(s.color);
      if (rawSize > 0 && Math.abs(rawSize - Math.round(rawSize)) > 0.05) {
        const exact = +rawSize.toFixed(2);
        if (!seenFractionalSizes.has(exact)) {
          seenFractionalSizes.add(exact);
          fractionalFontSizes.push(`"${labelFor(el)}" (${exact}px — use whole-px font sizes)`);
        }
      }
      if (fam) inc(fontFamilyCounts, fam);
      if (size) inc(fontSizeCounts, size);
      if (rawSize > 0) {
        const bucket = (fontSizeUsage[Math.round(rawSize)] ||= []);
        const d = describeEl(el);
        if (bucket.length < 8 && !bucket.includes(d)) bucket.push(d);
      }
      if (weight) inc(fontWeightCounts, weight);
      if (fam && size) inc(typeStyleCounts, `${fam} ${size}px/${weight}`);
      if (tc) inc(textColorCounts, tc);

      // WCAG contrast check on visible direct text (skip text over hero background images)
      if (directText && !el.closest('.hero-3x3, [data-over-photo]')) {
        const fgRaw = parseRgba(s.color);
        if (fgRaw) {
          const ebg = effectiveBg(el);
          const fg = blend(fgRaw, ebg);
          const ratio = contrastRatio(fg, ebg);
          const isLarge = size >= 24 || (size >= 18.5 && Number(weight) >= 700);
          const minRatio = isLarge ? 3.0 : 4.5;
          if (ratio < minRatio) {
            const txt = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 32);
            const key = `${txt}:${ratio.toFixed(1)}`;
            if (txt && !seenContrast.has(key)) {
              seenContrast.add(key);
              contrastIssues.push(`"${txt}" (${ratio.toFixed(1)}:1 < ${minRatio}:1)`);
            }
          }
        }
      }
    }

    // Collect content occupancy rects (text vs meaningful visual form)
    if (directText) {
      const overlayTxt = (el.innerText || '').trim().replace(/\s+/g, ' ');
      if (overlayTxt.length >= 12 && r.width >= 60 && r.height >= 16) {
        textOverlayCandidates.push({ el, r, txt: overlayTxt, bg: parseRgba(s.backgroundColor) });
      }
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
    const tagL = el.tagName.toLowerCase();
    const isFullBgMedia = (tagL === 'img' || tagL === 'video') && r.width > view.w * 0.85 && r.height > view.h * 0.55;
    const isVisualEl = (
      ((tagL === 'img' || tagL === 'svg' || tagL === 'video' || tagL === 'canvas') && !isFullBgMedia && r.width >= 28 && r.height >= 28) ||
      (s.backgroundImage && s.backgroundImage !== 'none' && r.width < view.w * 0.8 && r.width >= 28 && r.height >= 28)
    );
    if (isVisualEl) {
      contentRects.push(r);
      visualRects.push(r);
    } else if (isInteractive) {
      contentRects.push(r);
    }

    // Alignment edges: track true vertical column starts (ignore full-bleed viewport
    // wrappers at x=0 and non-first horizontal inline peers inside <nav> or single-row <form>).
    const isFullBleedWrapper = r.left <= 2 && r.width >= view.w - 4;
    const inlineHost = el.parentElement && (el.parentElement.tagName === 'NAV' || el.parentElement.tagName === 'FORM')
      ? el.parentElement : null;
    const isHorizontalPeer = inlineHost && el !== inlineHost.firstElementChild
      && Math.abs(r.top - inlineHost.firstElementChild.getBoundingClientRect().top) <= 12;
    if ((directText || isInteractive || bg || hasOwnBorder) && r.height > 4 && !isFullBleedWrapper && !isHorizontalPeer) {
      xEdges.push(r.left);
      yEdges.push(r.top);
      if (r.left > 4 && r.width >= 80 && r.width < view.w * 0.96) blockLefts.push(r.left);
    }

    // PURITY 1: Packed micro-metadata ("9 tracks · 112 plays · Listed · 3d ago")
    const text = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (text.length > 0 && text.length <= 140 && (isLeafText || (directText && el.children.length <= 3))) {
      const sepMatches = text.match(/\s[·•|]\s/g);
      if (sepMatches && sepMatches.length >= 2 && !seenPacked.has(text)) {
        seenPacked.add(text);
        const facts = text.split(/\s[·•|]\s/).map(p => p.trim()).filter(Boolean).length;
        packedLines.push({ text, facts });
      }
    }

    // PURITY 2: Ornamental numeric prefixes inside interactive controls/prompts ("02 Put your good mic...")
    if ((el.tagName === 'BUTTON' || el.tagName === 'A') && text.length > 4 && text.length <= 100) {
      const firstChild = el.firstElementChild;
      const firstChildTxt = firstChild ? (firstChild.innerText || '').trim() : '';
      const hasIndexChild = firstChild && /^0?\d{1,2}[.)]?$/.test(firstChildTxt);
      const hasIndexText = /^0\d\s+\S/.test(text);
      if (hasIndexChild || hasIndexText) {
        ornamentalPrefixes.push(`"${text.slice(0, 44)}"`);
      }
    }

    // PURITY 3: Eyebrow / uppercase kicker above headings
    if (isLeafText && text.length >= 3 && text.length <= 48 && !/^H[1-6]$/.test(el.tagName)) {
      const size = parseFloat(s.fontSize);
      const ls = parseFloat(s.letterSpacing) || 0;
      const isUpper = s.textTransform === 'uppercase' || (text === text.toUpperCase() && /[A-Z]{3,}/.test(text));
      if (isUpper && size <= 13 && ls >= 0.6) {
        const next = el.nextElementSibling;
        if (next && /^H[1-3]$/.test(next.tagName)) {
          eyebrows.push(`"${text}" above <${next.tagName.toLowerCase()}>`);
        }
      }
    }

    // AFFORDANCE: Text input / textarea composer clarity
    if ((el.tagName === 'INPUT' && (!el.type || ['text', 'search', 'email', 'url'].includes(el.type))) || el.tagName === 'TEXTAREA') {
      const boxEl = el.closest('form, [role="search"], .composer-wrap, .composer-box, .composer-rule') || el;
      const bs = getComputedStyle(boxEl);
      const br = boxEl.getBoundingClientRect();
      const boxBgRaw = parseRgba(bs.backgroundColor) || parseRgba(s.backgroundColor);
      const boxEffBg = boxBgRaw ? blend(boxBgRaw, pageBg) : effectiveBg(boxEl);
      const lumDiff = Math.abs(relLum(boxEffBg) - relLum(pageBg));
      let full4Borders = 0;
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(bs[`border${side}Width`]) > 0 && bs[`border${side}Style`] !== 'none' && parseRgba(bs[`border${side}Color`])) {
          full4Borders += 1;
        }
      }
      let own4Borders = 0;
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && parseRgba(s[`border${side}Color`])) {
          own4Borders += 1;
        }
      }
      const hasSurfaceWell = lumDiff >= 0.015;
      const hasClosedFrame = full4Borders === 4 || own4Borders === 4;
      if (!hasSurfaceWell && !hasClosedFrame) {
        affordanceIssues.push(`Unclear input "${(el.placeholder || labelFor(el)).slice(0, 32)}": no surface contrast and open sides (looks like a divider, not a field)`);
      }
      if (br.height < 48) {
        affordanceIssues.push(`Input "${(el.placeholder || labelFor(el)).slice(0, 28)}" too short (${Math.round(br.height)}px < 48px)`);
      }
      // Check excessive dead top padding above text inside a single-input composer/input box
      if (boxEl !== el && br.height >= 72 && boxEl.querySelectorAll('input:not([type=hidden]), textarea').length === 1) {
        const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.4;
        const innerPadTop = el.tagName === 'TEXTAREA'
          ? (parseFloat(s.paddingTop) || 0)
          : Math.max(0, (r.height - lh) / 2);
        const topSpace = Math.round((r.top - br.top) + innerPadTop);
        if (topSpace > 24) {
          affordanceIssues.push(`Composer "${(el.placeholder || labelFor(el)).slice(0, 28)}" has ${topSpace}px empty space above text (keep <=24px)`);
        }
      }
    }

    // PROXIMITY 1: Gestalt vertical proximity inside card/media+text items
    // When a container holds [media, title, subtitle/cue], the gap between title & subtitle
    // must be tight (<= 6px) AND strictly smaller than media-to-title gap (ratio <= 0.6).
    if (el.children.length >= 3 && el.children.length <= 5 && r.width <= view.w * 0.65 && r.height <= 600) {
      const kids = [...el.children].filter(ch => {
        const cr = ch.getBoundingClientRect();
        return visible(ch, cr) && cr.height >= 12;
      });
      if (kids.length >= 3) {
        const first = kids[0];
        const firstTag = first.tagName.toLowerCase();
        const firstStyle = getComputedStyle(first);
        const firstIsMedia = firstTag === 'img' || firstTag === 'video' || firstTag === 'svg'
          || (firstStyle.backgroundImage && firstStyle.backgroundImage !== 'none')
          || (first.querySelector('img, svg') && first.getBoundingClientRect().height >= 60);
        const restAreShortText = kids.slice(1).every(k => {
          const kr = k.getBoundingClientRect();
          return kr.height >= 12 && kr.height <= 44 && (k.innerText || '').trim().length > 0;
        });
        if (firstIsMedia && restAreShortText) {
          const r0 = kids[0].getBoundingClientRect();
          const r1 = kids[1].getBoundingClientRect();
          const r2 = kids[2].getBoundingClientRect();
          const isStacked = r1.top >= r0.bottom - 2 && r2.top >= r1.bottom - 2;
          if (isStacked) {
            const outerGap = Math.round(r1.top - r0.bottom);
            const innerGap = Math.round(r2.top - r1.bottom);
            if (innerGap > 6 || (outerGap > 0 && innerGap >= outerGap * 0.75)) {
              const t1 = (kids[1].innerText || '').trim().slice(0, 24);
              const t2 = (kids[2].innerText || '').trim().slice(0, 20);
              proximityIssues.push(`"${t1}" → "${t2}" gap ${innerGap}px vs media gap ${outerGap}px (text pair looks detached)`);
            }
          }
        }
      }
    }

    // PROXIMITY 2: Detached horizontal pairs (2 short text/control items pushed far apart across a wide row)
    if (el.children.length === 2 && el.tagName !== 'HEADER' && el.tagName !== 'NAV' && !el.closest('header, nav') && r.width >= 300) {
      const c0 = el.children[0], c1 = el.children[1];
      const r0 = c0.getBoundingClientRect(), r1 = c1.getBoundingClientRect();
      if (visible(c0, r0) && visible(c1, r1) && Math.abs(r0.top - r1.top) <= 14 && r0.height <= 48 && r1.height <= 48) {
        const horizGap = Math.round(r1.left - r0.right);
        const combinedW = r0.width + r1.width;
        const c0Text = (c0.innerText || '').trim();
        const c1Text = (c1.innerText || '').trim();
        const isPlainTextPair = c0Text.length > 0 && c1Text.length > 0 && c0Text.length <= 48 && c1Text.length <= 28
          && !c0.matches('input') && !c1.matches('input, button.btn-solid, button.pill-gold');
        if (isPlainTextPair && horizGap >= 160 && horizGap > combinedW * 1.1) {
          detachedPairs.push(`"${c0Text.slice(0, 22)}" ← ${horizGap}px void → "${c1Text.slice(0, 18)}"`);
        }
      }
    }

    // RHYTHM: Jagged uneven sibling lists (vertical lists AND horizontal card rows whose
    // content heights vary unevenly even when CSS Grid stretches the outer boxes)
    if (el.children.length >= 2 && el.tagName !== 'NAV') {
      const groups = new Map();
      for (const ch of el.children) {
        if (isIgnored(ch)) continue;
        const cr = ch.getBoundingClientRect();
        if (!visible(ch, cr) || cr.height < 16) continue;
        const key = `${ch.tagName}:${typeof ch.className === 'string' ? ch.className.trim() : ''}`;
        if (!groups.has(key)) groups.set(key, []);
        let contentBottom = cr.bottom;
        if (ch.children.length > 0) {
          let maxB = cr.top;
          for (const sub of ch.children) {
            const sr = sub.getBoundingClientRect();
            if (visible(sub, sr) && sr.bottom > maxB) maxB = sr.bottom;
          }
          if (maxB > cr.top + 8) contentBottom = maxB;
        }
        groups.get(key).push({ cr, contentH: Math.round(contentBottom - cr.top) });
      }
      for (const items of groups.values()) {
        if (items.length < 2) continue;
        const rows = clusterPositions(items.map(x => x.cr.top), 6);
        if (rows.length >= 2 && items.length >= 3) {
          const heights = items.map(x => Math.round(x.cr.height));
          const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
          if (mean >= 18) {
            const variance = heights.reduce((a, h) => a + (h - mean) ** 2, 0) / heights.length;
            const cv = Math.sqrt(variance) / mean;
            if (cv > 0.25) {
              jaggedLists.push({ container: labelFor(el), cv: +cv.toFixed(2), heights });
            }
          }
        } else if (rows.length === 1 && items.length >= 2) {
          const heights = items.map(x => x.contentH);
          const minH = Math.min(...heights), maxH = Math.max(...heights);
          const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
          if (minH >= 120 && (maxH - minH) >= 48) {
            const variance = heights.reduce((a, h) => a + (h - mean) ** 2, 0) / heights.length;
            const cv = Math.sqrt(variance) / mean;
            if (cv > 0.10) {
              jaggedLists.push({ container: labelFor(el), cv: +cv.toFixed(2), heights });
            }
          }
        }
      }
    }
  }

  // BORDER / RULE COLLISION DETECTOR: parallel borders overlapping >=30px and sitting 1-24px apart
  const ruleCollisions = [];
  const seenRulePairs = new Set();
  for (let i = 0; i < borderSegments.length; i++) {
    for (let j = i + 1; j < borderSegments.length; j++) {
      const a = borderSegments[i], b = borderSegments[j];
      if (a.horiz !== b.horiz) continue;
      const dist = Math.abs(a.pos - b.pos);
      if (dist >= 1 && dist <= 24) {
        const overlap = Math.min(a.span[1], b.span[1]) - Math.max(a.span[0], b.span[0]);
        if (overlap >= 30) {
          const key = `${a.horiz ? 'H' : 'V'}:${Math.min(a.pos, b.pos)}:${Math.max(a.pos, b.pos)}`;
          if (!seenRulePairs.has(key)) {
            seenRulePairs.add(key);
            ruleCollisions.push(`${a.el}.${a.side}@${a.pos}px & ${b.el}.${b.side}@${b.pos}px (${dist}px apart)`);
          }
        }
      }
    }
  }

  // ERGONOMICS: Touch target minimum size (>=44px) and spacing (>=16px)
  for (const b of interactiveBoxes) {
    if (b.el.tagName === 'INPUT' && (b.el.type === 'checkbox' || b.el.type === 'radio')) continue;
    if (Math.round(b.r.width) < 44 || Math.round(b.r.height) < 44) {
      touchIssues.push(`"${b.label}" is ${Math.round(b.r.width)}×${Math.round(b.r.height)}px (<44px)`);
    }
  }
  for (let i = 0; i < interactiveBoxes.length; i++) {
    for (let j = i + 1; j < interactiveBoxes.length; j++) {
      const a = interactiveBoxes[i], b = interactiveBoxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const dx = Math.max(0, Math.max(a.r.left - b.r.right, b.r.left - a.r.right));
      const dy = Math.max(0, Math.max(a.r.top - b.r.bottom, b.r.top - a.r.bottom));
      const dist = Math.hypot(dx, dy);
      if (dist < 15.5) {
        touchIssues.push(`"${a.label}" & "${b.label}" are ${Math.round(dist)}px apart (<16px)`);
      }
    }
  }

  // FOCUS DISCIPLINE: Count distinct competing heading/form semantic zones visible in viewport
  let viewportHeadings = 0;
  for (const h of document.querySelectorAll('h1, h2, h3')) {
    if (isIgnored(h)) continue;
    const hr = h.getBoundingClientRect();
    if (hr.width > 1 && hr.height > 1 && hr.bottom > 0 && hr.top < view.h && getComputedStyle(h).display !== 'none') {
      viewportHeadings += 1;
    }
  }

  // Alignment & 2/3/4-column Bauhaus grid fit
  const xClusters = clusterPositions(xEdges, 3);
  const yClusters = clusterPositions(yEdges, 3);
  const strayXEdges = xClusters.filter(c => c.count === 1).map(c => c.pos);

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
          bestGrid = { cols, snapPct: Math.round((hits / blockLefts.length) * 100), offGridCount: blockLefts.length - hits };
        }
      }
    }
  }

  // Typography metrics: enforce whole-px golden-ratio (φ ≈ 1.618, φ² ≈ 2.618, φ³ ≈ 4.236) jumps
  const fontSizes = [...fontSizeCounts.keys()].sort((a, b) => a - b);
  const weakTypeSteps = [];
  const nonPhiTypeSteps = [];
  const PHI_BANDS = [
    [1.54, 1.70], // φ  = 1.618 (±5%)
    [2.48, 2.76], // φ² = 2.618 (±5%)
    [4.02, 4.45], // φ³ = 4.236 (±5%)
  ];
  for (let i = 0; i < fontSizes.length - 1; i++) {
    const ratio = fontSizes[i + 1] / fontSizes[i];
    if (ratio > 1.04 && ratio < 1.48) {
      weakTypeSteps.push(`${fontSizes[i]}→${fontSizes[i + 1]}px (${ratio.toFixed(2)}×)`);
    } else if (ratio >= 1.48 && !PHI_BANDS.some(([lo, hi]) => ratio >= lo && ratio <= hi)) {
      nonPhiTypeSteps.push(`${fontSizes[i]}→${fontSizes[i + 1]}px (${ratio.toFixed(2)}×; target φ≈1.62× or φ²≈2.62×)`);
    }
  }

  // REPEATED ACTION LABELS: identical visible control labels repeated >= 3× create visual noise
  const repeatedControlLabels = [];
  let repeatedControlExtra = 0;
  for (const { raw, count } of controlLabelCounts.values()) {
    if (count >= 3) {
      repeatedControlLabels.push(`"${raw}" repeated ${count}×`);
      repeatedControlExtra += (count - 2);
    }
  }

  // TEXT OVER COMPLEX PHOTOS: sample pixel edge energy + luminance variance of the <img> region behind text
  const textOverBusyPhoto = [];
  let busyPhotoPenalty = 0;
  if (visibleImages.length && textOverlayCandidates.length) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const seenPhotoText = new Set();
    for (const t of textOverlayCandidates) {
      // Skip text sitting on an opaque non-transparent own background box
      if (t.bg && t.bg.a >= 0.85) continue;
      // Find a rendered <img> behind this text (overlapping >= 50% of text area, earlier in DOM order)
      const host = visibleImages.find(im => {
        if (im.el.contains(t.el) || t.el.contains(im.el)) return false;
        const ox = Math.max(0, Math.min(t.r.right, im.r.right) - Math.max(t.r.left, im.r.left));
        const oy = Math.max(0, Math.min(t.r.bottom, im.r.bottom) - Math.max(t.r.top, im.r.top));
        if ((ox * oy) < (t.r.width * t.r.height * 0.5)) return false;
        return !!(im.el.compareDocumentPosition(t.el) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      if (!host) continue;
      const key = `${t.txt.slice(0, 28)}`;
      if (seenPhotoText.has(key)) continue;
      seenPhotoText.add(key);

      let complexity = 0;
      try {
        const iw = host.el.naturalWidth, ih = host.el.naturalHeight;
        const rw = host.r.width, rh = host.r.height;
        const fit = host.s.objectFit || 'fill';
        let drawW = rw, drawH = rh, offX = 0, offY = 0;
        if (fit === 'cover') {
          const sc = Math.max(rw / iw, rh / ih);
          drawW = iw * sc; drawH = ih * sc;
          const posParts = (host.s.objectPosition || '50% 50%').split(/\s+/);
          const px = posParts[0]?.endsWith('%') ? parseFloat(posParts[0]) / 100 : 0.5;
          const py = posParts[1]?.endsWith('%') ? parseFloat(posParts[1]) / 100 : 0.5;
          offX = (rw - drawW) * px;
          offY = (rh - drawH) * py;
        }
        const sx = Math.max(0, Math.floor(((t.r.left - host.r.left - offX) / drawW) * iw));
        const sy = Math.max(0, Math.floor(((t.r.top - host.r.top - offY) / drawH) * ih));
        const sw = Math.max(1, Math.min(iw - sx, Math.ceil((t.r.width / drawW) * iw)));
        const sh = Math.max(1, Math.min(ih - sy, Math.ceil((t.r.height / drawH) * ih)));
        const cw = Math.min(120, Math.max(24, Math.round(t.r.width / 4)));
        const ch = Math.min(60, Math.max(12, Math.round(t.r.height / 4)));
        canvas.width = cw; canvas.height = ch;
        ctx.clearRect(0, 0, cw, ch);
        ctx.drawImage(host.el, sx, sy, sw, sh, 0, 0, cw, ch);
        const data = ctx.getImageData(0, 0, cw, ch).data;
        const lum = new Float32Array(cw * ch);
        let sum = 0;
        for (let k = 0, p = 0; k < lum.length; k++, p += 4) {
          const l = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
          lum[k] = l; sum += l;
        }
        const mean = sum / lum.length;
        let varSum = 0, edgeSum = 0, edgeN = 0;
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const idx = y * cw + x;
            const d = lum[idx] - mean;
            varSum += d * d;
            if (x + 1 < cw) { edgeSum += Math.abs(lum[idx + 1] - lum[idx]); edgeN++; }
            if (y + 1 < ch) { edgeSum += Math.abs(lum[idx + cw] - lum[idx]); edgeN++; }
          }
        }
        const edgeEnergy = edgeN ? edgeSum / edgeN : 0;
        const lumStd = Math.sqrt(varSum / lum.length);
        let rawComplexity = edgeEnergy * 1.4 + lumStd * 0.35;
        // Account for dark gradient scrim overlays (::after / ::before) between the photo and text
        const hostBox = host.el.closest('.slide, .bleed, figure, section, article, div') || host.el.parentElement;
        if (hostBox) {
          let scrimA = 0;
          const yFrac = Math.max(0, Math.min(1, ((t.r.top + t.r.bottom) / 2 - host.r.top) / Math.max(1, host.r.height)));
          for (const pseudo of ['::after', '::before']) {
            const bgImg = getComputedStyle(hostBox, pseudo).backgroundImage || '';
            if (!bgImg.includes('gradient')) continue;
            const stops = [...bgImg.matchAll(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)\s*([\d.]+)%/g)]
              .map(m => ({ a: Number(m[1]), p: Number(m[2]) / 100 }));
            if (stops.length >= 2) {
              let a = stops[0].a;
              if (yFrac >= stops[stops.length - 1].p) a = stops[stops.length - 1].a;
              else {
                for (let si = 0; si < stops.length - 1; si++) {
                  if (yFrac >= stops[si].p && yFrac <= stops[si + 1].p) {
                    const span = Math.max(0.001, stops[si + 1].p - stops[si].p);
                    a = stops[si].a + ((yFrac - stops[si].p) / span) * (stops[si + 1].a - stops[si].a);
                    break;
                  }
                }
              }
              scrimA = Math.max(scrimA, a);
            }
          }
          rawComplexity *= (1 - scrimA * 0.72);
        }
        complexity = +rawComplexity.toFixed(1);
      } catch {
        // Cross-origin untainted fallback: still flag long prose (>= 45 chars) laid directly on photos
        if (t.txt.length >= 45) complexity = 22;
      }
      const isLongProse = t.txt.length >= 45;
      const threshold = isLongProse ? 14 : 24;
      if (complexity >= threshold) {
        const weight = isLongProse
          ? Math.min(28, Math.round((complexity - 10) * 1.1))
          : Math.min(18, Math.round((complexity - 18) * 0.75));
        busyPhotoPenalty += Math.max(8, weight);
        textOverBusyPhoto.push(`"${t.txt.slice(0, 34)}" over busy photo (complexity ${complexity}, ${t.txt.length} chars)`);
      }
    }
  }
  const dominantBodySize = [...fontSizeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 16;
  const maxFontSize = fontSizes[fontSizes.length - 1] || dominantBodySize;
  const focalRatio = +(maxFontSize / dominantBodySize).toFixed(2);
  // Desktop prose paragraphs (<p> with >= 25 chars) should be >= 16px (17-18px editorial standard).
  const tinyProse = [];
  if (view.w >= 1024) {
    for (const p of document.querySelectorAll('p')) {
      if (isIgnored(p)) continue;
      const pr = p.getBoundingClientRect();
      if (!visible(p, pr)) continue;
      const txt = (p.innerText || '').trim().replace(/\s+/g, ' ');
      if (txt.length < 25) continue;
      const ps = Math.round(parseFloat(getComputedStyle(p).fontSize) * 2) / 2;
      if (ps < 16) tinyProse.push(`"${txt.slice(0, 34)}" (${ps}px < 16px)`);
    }
  }

  // Occupancy grid (60×40) for whitespace % and text-to-visual balance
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

  const distinctColors = new Set([...textColorCounts.keys(), ...bgColorCounts.keys(), ...borderColorCounts.keys()]);
  const distinctRadii = [...radiusCounts.keys()];
  const totalPackedFacts = packedLines.reduce((sum, p) => sum + p.facts, 0);

  // ---------------------------------------------------------------------------
  // 8 ORTHOGONAL DIMENSION SUB-SCORES (0–100 each, higher = better)
  // ---------------------------------------------------------------------------

  // 1. Calm & Whitespace (sweet spot 55–82%; anti-gaming penalty for empty blank pages >90%)
  let wsScore = 100;
  if (whitespacePct < 55) wsScore -= (55 - whitespacePct) * 2.0;
  else if (whitespacePct > 86) wsScore -= (whitespacePct - 86) * 5.0; // blank-page anti-gaming!
  if (wordCount < 12) wsScore -= (12 - wordCount) * 3.5;              // empty-content anti-gaming!
  const domPen = Math.max(0, visibleElements - 65) * 0.4 + Math.max(0, interactiveCount - 16) * 1.5 + Math.max(0, wordCount - 120) * 0.25;
  const calmScore = clamp(wsScore - domPen);

  // BAUHAUS MIXED-GRID DETECTOR: mixing incompatible column modules (e.g. 2-col and 3-col) breaks vertical alignment.
  const mixedGridIssues = [];
  const usedGridCounts = [...pageGridCols.keys()].sort((a, b) => a - b);
  for (let i = 0; i < usedGridCounts.length; i++) {
    for (let j = i + 1; j < usedGridCounts.length; j++) {
      const a = usedGridCounts[i], b = usedGridCounts[j];
      if (b % a !== 0) {
        mixedGridIssues.push(
          `Incompatible ${a}-col (${pageGridCols.get(a)[0]}) and ${b}-col (${pageGridCols.get(b)[0]}) grids on one page`,
        );
      }
    }
  }

  // 2. Grid & Spatial Alignment (also catches mixed column systems, accidental double rules, and section border overflows)
  const gridSnapPen = Math.max(0, 96 - bestGrid.snapPct) * 1.4;
  const edgeEntropyPen = Math.max(0, xClusters.length - 8) * 3.0 + Math.max(0, strayXEdges.length - 4) * 2.5;
  const ruleCollisionPen = ruleCollisions.length * 12 + sectionOverflows.length * 28 + mixedGridIssues.length * 28;
  const gridScore = clamp(100 - gridSnapPen - edgeEntropyPen - ruleCollisionPen);

  // 3. Typographic Hierarchy & Restraint
  const fontFamPen = Math.max(0, fontFamilyCounts.size - 1) * 22;
  const typeStylePen = Math.max(0, typeStyleCounts.size - 6) * 6;
  const weakStepPen = weakTypeSteps.length * 16 + nonPhiTypeSteps.length * 16;
  const fractionalFontPen = Math.min(48, fractionalFontSizes.length * 22);
  const tinyProsePen = Math.min(36, tinyProse.length * 14);
  const focalPen = fontSizes.length >= 1 && focalRatio < 2.2 ? Math.round((2.2 - focalRatio) * 28) : 0;
  const typographyScore = clamp(100 - fontFamPen - typeStylePen - weakStepPen - fractionalFontPen - tinyProsePen - focalPen);

  // 4. Gestalt Proximity & Grouping
  const proximityScore = clamp(100 - proximityIssues.length * 14 - detachedPairs.length * 14);

  // 5. Signal Purity & Anti-Clutter
  const purityScore = clamp(
    100
    - packedLines.length * 16 - totalPackedFacts * 3
    - ornamentalPrefixes.length * 12
    - eyebrows.length * 18
    - Math.min(48, repeatedControlExtra * 16)
  );

  // 6. Visual Balance & Craft
  const textWallPen = textSharePct > 82 ? Math.round((textSharePct - 82) * 2.2) : 0;
  const radiusPen = Math.max(0, distinctRadii.length - 3) * 10 + widePills.length * 18
    + Math.min(45, harshSquareControls.length * 10) + Math.min(36, cornerIssues.length * 9);
  const jaggedPen = jaggedLists.length * 22;
  const framedWindowPen = Math.min(48, framedWindowMedia.length * 26);
  const busyPhotoPen = Math.min(54, busyPhotoPenalty);
  const colorPen = Math.max(0, distinctColors.size - 6) * 7;
  const balanceScore = clamp(100 - textWallPen - radiusPen - jaggedPen - framedWindowPen - busyPhotoPen - colorPen);

  // 7. Interactive Affordance & Focus
  const focusPen = !fullPage && viewportHeadings > 3 ? (viewportHeadings - 3) * 14 : 0;
  const affordanceScore = clamp(100 - affordanceIssues.length * 28 - focusPen);

  // 8. Ergonomics & Accessibility
  const ergonomicsScore = clamp(100 - touchIssues.length * 12 - edgeIssues.length * 25 - contrastIssues.length * 10 - brokenImages * 30);

  const dimensions = {
    calm: calmScore,
    grid: gridScore,
    typography: typographyScore,
    proximity: proximityScore,
    purity: purityScore,
    balance: balanceScore,
    affordance: affordanceScore,
    ergonomics: ergonomicsScore,
  };

  const score = Math.round(
    calmScore * 0.18 +
    gridScore * 0.16 +
    typographyScore * 0.14 +
    proximityScore * 0.14 +
    purityScore * 0.12 +
    balanceScore * 0.10 +
    affordanceScore * 0.10 +
    ergonomicsScore * 0.06
  );

  return {
    viewport: `${view.w}x${view.h}`,
    scope: fullPage ? 'full-page' : 'viewport',
    score,
    dimensions,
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
      fontSizeUsage,
      weakTypeSteps,
      nonPhiTypeSteps,
      fractionalFontSizes: fractionalFontSizes.length,
      tinyProse: tinyProse.length,
      focalRatio,
      typeStyles: typeStyleCounts.size,
      distinctColors: distinctColors.size,
      distinctRadii,
      widePills: widePills.length,
      harshSquareControls: harshSquareControls.length,
      cornerIssues: cornerIssues.length,
      ruleCollisions: ruleCollisions.length,
      sectionOverflows: sectionOverflows.length,
      mixedGridIssues: mixedGridIssues.length,
      framedWindowMedia: framedWindowMedia.length,
      textOverBusyPhoto: textOverBusyPhoto.length,
      jaggedLists: jaggedLists.length,
      bestGrid: `${bestGrid.cols}-col`,
      gridSnapPct: bestGrid.snapPct,
      xAlignPoints: xClusters.length,
      yAlignPoints: yClusters.length,
      viewportHeadings,
      packedLines: packedLines.length,
      ornamentalPrefixes: ornamentalPrefixes.length,
      eyebrows: eyebrows.length,
      repeatedControlLabels: repeatedControlLabels.length,
      proximityIssues: proximityIssues.length,
      detachedPairs: detachedPairs.length,
      affordanceIssues: affordanceIssues.length,
      touchIssues: touchIssues.length,
      edgeIssues: edgeIssues.length,
      contrastIssues: contrastIssues.length,
      brokenImages,
    },
    offenders: {
      weakTypeSteps,
      nonPhiTypeSteps,
      fractionalFontSizes: fractionalFontSizes.slice(0, 8),
      tinyProse: tinyProse.slice(0, 6),
      widePills: widePills.slice(0, 6),
      harshSquareControls: harshSquareControls.slice(0, 8),
      cornerIssues: cornerIssues.slice(0, 8),
      ruleCollisions: ruleCollisions.slice(0, 8),
      sectionOverflows: sectionOverflows.slice(0, 6),
      mixedGridIssues: mixedGridIssues.slice(0, 6),
      framedWindowMedia: framedWindowMedia.slice(0, 6),
      textOverBusyPhoto: textOverBusyPhoto.slice(0, 8),
      jaggedLists: jaggedLists.slice(0, 6),
      proximityIssues: proximityIssues.slice(0, 8),
      detachedPairs: detachedPairs.slice(0, 8),
      ornamentalPrefixes: ornamentalPrefixes.slice(0, 8),
      eyebrows: eyebrows.slice(0, 6),
      repeatedControlLabels: repeatedControlLabels.slice(0, 8),
      packedLines: packedLines.sort((a, b) => b.facts - a.facts).slice(0, 8),
      affordanceIssues: affordanceIssues.slice(0, 6),
      touchIssues: touchIssues.slice(0, 8),
      edgeIssues: edgeIssues.slice(0, 8),
      contrastIssues: contrastIssues.slice(0, 8),
      strayXEdges: strayXEdges.slice(0, 10),
    },
  };
}

/**
 * Deterministic font-size budget gate. `usage` is metrics.fontSizeUsage
 * ({ roundedPx: [selectors] }); fails when more than `max` distinct sizes exist.
 */
export function checkMaxFontSizes(usage, max) {
  const sizes = Object.keys(usage || {}).map(Number).sort((a, b) => a - b);
  const ok = sizes.length <= max;
  const lines = ok ? [] : [
    `${sizes.length} distinct computed font sizes (max ${max}): ${sizes.map((n) => `${n}px`).join(', ')}`,
    ...sizes.map((n) => `  ${n}px: ${usage[n].join(', ')}`),
  ];
  return { ok, sizes, lines };
}
