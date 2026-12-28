// Two-directional tests for lib/alignment.mjs:
//   - Cleanly aligned grid, table, flex toolbar, mixed font sizes, wrapped rows,
//     and sticky-inside-overflow:clip MUST produce 0 problems.
//   - Every planted defect (grid row offset, sticky trapped in overflow:hidden,
//     flex toolbar drift, wrapped-row center shift, side-by-side near-miss)
//     MUST fail and name the misaligned text.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer';
import { CHROME_LAUNCH_ARGS } from '../lib/chrome.mjs';
import { findAlignmentProblems } from '../lib/alignment.mjs';

const chromePath = execFileSync(
  'bash',
  ['-c', '. ./lib/chrome.sh && resolve_chrome && echo "$CHROME_PATH"'],
  { encoding: 'utf8' },
).trim();

const BASE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 20px; padding: 24px; }
  button { font: inherit; background: none; border: 0; text-align: left; }
`;

async function check(browser, html, opts = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 700 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const res = await page.evaluate(findAlignmentProblems, opts);
  await page.close();
  return res;
}

const browser = await puppeteer.launch({ headless: 'shell', executablePath: chromePath, args: CHROME_LAUNCH_ARGS });
try {
  // 1. Clean reference: grid with mixed font sizes (date + small weekday), wrapped 2-line event,
  //    sticky-inside-overflow:clip, and aligned flex toolbar -> 0 problems.
  const clean = `<!doctype html><html><head><style>${BASE}
    header { display: flex; align-items: baseline; gap: 20px; margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: 50px 140px 260px; gap: 0 16px; }
    .date { grid-column: 1; display: flex; align-items: baseline; gap: 5px; padding: 6px 0; }
    .date small { font-size: 11.5px; color: #666; }
    .where { grid-column: 2; padding: 6px 0; overflow: clip; }
    .where .sticky { position: sticky; top: 48px; }
    .plan { grid-column: 3; padding: 6px 0; }
    .outlined { border: 2px solid red; padding: 4px 8px; border-radius: 8px; }
  </style></head><body>
    <header><button>Today</button><button>To-do</button><button>Add</button></header>
    <div class="grid">
      <div class="date" style="grid-row:1/span 2"><span>29</span><small>T</small></div>
      <div class="where" style="grid-row:1/span 4"><span class="sticky">Joshua Tree</span></div>
      <div class="plan" style="grid-row:1/span 2">Drive Berkeley to Joshua Tree and stop at Morro Bay on the way</div>
      <div class="date" style="grid-row:3/span 2"><span>30</span><small>W</small></div>
      <div class="plan outlined" style="grid-row:3/span 2">San Francisco to Lisbon</div>
    </div>
  </body></html>`;
  const cleanProblems = await check(browser, clean);
  assert.deepEqual(cleanProblems, [], `clean page should have 0 problems, got: ${JSON.stringify(cleanProblems)}`);

  // 2. Planted defect: sticky trapped inside overflow:hidden (the Joshua Tree bug).
  const stickyTrap = clean.replace('overflow: clip;', 'overflow: hidden;');
  const trapProblems = await check(browser, stickyTrap);
  assert.ok(trapProblems.some(p => p.includes('sticky trap') && p.includes('Joshua Tree')),
    `expected sticky trap for Joshua Tree, got: ${JSON.stringify(trapProblems)}`);

  // 3. Planted defect: 3px vertical padding mismatch in a grid row (the to-book / is-inside bug).
  const rowDrift = clean.replace('padding: 4px 8px;', 'padding: 7px 8px;');
  const driftProblems = await check(browser, rowDrift);
  assert.ok(driftProblems.some(p => p.includes('San Francisco to Lisbon') && p.includes('+3px')),
    `expected +3px row drift for San Francisco to Lisbon, got: ${JSON.stringify(driftProblems)}`);

  // 4. Planted defect: flex toolbar item nudged down by 3px (the Today misalignment bug).
  const flexDrift = clean.replace('<button>Today</button>', '<button style="transform:translateY(3px)">Today</button>');
  const flexProblems = await check(browser, flexDrift);
  assert.ok(flexProblems.some(p => p.includes('Today') || p.includes('To-do')),
    `expected flex drift on Today/To-do, got: ${JSON.stringify(flexProblems)}`);

  // 5. Planted defect: vertically centered wrapped 2-line button next to top-aligned date.
  const wrapDrift = `<!doctype html><html><head><style>${BASE}
    .grid { display: grid; grid-template-columns: 44px 160px; gap: 0 10px; }
    .date { grid-column: 1; padding-top: 14px; }
    .btn { grid-column: 2; display: flex; align-items: center; min-height: 44px; line-height: 18px; }
  </style></head><body>
    <div class="grid">
      <div class="date" style="grid-row:1">31 T</div>
      <button class="btn" style="grid-row:1">New Year's Eve in Joshua Tree with friends</button>
    </div>
  </body></html>`;
  const wrapProblems = await check(browser, wrapDrift);
  assert.ok(wrapProblems.some(p => p.includes("New Year's Eve")),
    `expected drift on wrapped 2-line button, got: ${JSON.stringify(wrapProblems)}`);

  // 6. Planted defect: near-miss side-by-side layout (no grid/flex, e.g. absolute/float) off by 5px.
  const nearMiss = `<!doctype html><html><head><style>${BASE}</style></head><body>
    <div style="position:relative;height:60px">
      <span style="position:absolute;left:20px;top:15px">31 T</span>
      <span style="position:absolute;left:80px;top:10px">Joshua Tree</span>
    </div>
  </body></html>`;
  const nearProblems = await check(browser, nearMiss);
  assert.ok(nearProblems.some(p => p.includes('near-miss') && p.includes('Joshua Tree') && p.includes('31 T')),
    `expected near-miss for Joshua Tree vs 31 T, got: ${JSON.stringify(nearProblems)}`);

  // 7. A fixed bottom dock never false-positives against scrolling page text passing behind it.
  const fixedOverlap = `<!doctype html><html><head><style>${BASE}
    .row { position: absolute; left: 16px; top: 660px; }
    nav { position: fixed; left: 0; right: 0; bottom: 0; height: 48px; display: flex; align-items: center; justify-content: center; background: #fff; }
  </style></head><body>
    <div class="row">8</div>
    <nav><button>To-do</button></nav>
  </body></html>`;
  const fixedProblems = await check(browser, fixedOverlap);
  assert.deepEqual(fixedProblems, [], `fixed bar should not compare with scrolling page, got: ${JSON.stringify(fixedProblems)}`);

  // 8. Sideways vertical-rl text beside horizontal grid cells never false-positives horizontal baselines.
  const verticalRail = `<!doctype html><html><head><style>${BASE}
    .grid { display: grid; grid-template-columns: 44px 44px 180px; gap: 0 8px; }
    .date { grid-column: 1; padding: 12px 0; }
    .rail { grid-column: 2; padding: 12px 0; writing-mode: vertical-rl; }
    .plan { grid-column: 3; padding: 12px 0; }
  </style></head><body>
    <div class="grid">
      <div class="date" style="grid-row:1/span 4">18 M</div>
      <div class="rail" style="grid-row:1/span 4">Zurich</div>
      <div class="plan" style="grid-row:1/span 2">Dupixent pen</div>
    </div>
  </body></html>`;
  const vertProblems = await check(browser, verticalRail);
  assert.deepEqual(vertProblems, [], `vertical-rl rail should not compare against horizontal baseline, got: ${JSON.stringify(vertProblems)}`);

  console.log('alignment.test.mjs: all 8 assertions passed');
} finally {
  await browser.close();
}
