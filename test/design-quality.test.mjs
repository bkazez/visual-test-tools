// Anti-gaming torture benchmark for lib/design-quality.mjs.
// Every planted defective control MUST fail its targeted dimension (< 80),
// and the clean Bauhaus reference MUST score >= 94 overall with >= 88 on every dimension.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer';
import { CHROME_LAUNCH_ARGS } from '../lib/chrome.mjs';
import { evaluateDesignQuality } from '../lib/design-quality.mjs';

const chromePath = execFileSync(
  'bash',
  ['-c', '. ./lib/chrome.sh && resolve_chrome && echo "$CHROME_PATH"'],
  { encoding: 'utf8' },
).trim();

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0c0b0a; color: #f2ede4; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 17px; line-height: 1.5; }
  a, button, input { font-family: inherit; font-size: inherit; color: inherit; background: none; border: 0; }
  .wrap { width: 100%; padding: 0 56px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px; }
  header { height: 64px; align-items: center; border-bottom: 1px solid rgba(242,237,228,0.18); }
  nav { display: flex; gap: 28px; }
  nav a { min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; color: rgba(242,237,228,0.72); text-decoration: none; }
  h1 { font-size: 45px; font-weight: 700; line-height: 1.06; }
  h2 { font-size: 28px; font-weight: 700; }
  .box { background: #181614; border: 1px solid rgba(242,237,228,0.18); border-radius: 18px; corner-shape: squircle; padding: 10px 12px; display: flex; gap: 16px; align-items: center; }
  .box input { flex: 1; height: 44px; }
  .box button { min-width: 48px; height: 44px; border-radius: 10px; corner-shape: squircle; background: #e2cc94; color: #0c0b0a; font-weight: 700; padding: 0 18px; }
`;

const GOLD_HTML = `<!doctype html><html><head><style>${BASE_CSS}
  main { padding-top: 88px; }
  .left { grid-column: 1 / span 2; display: flex; flex-direction: column; gap: 28px; }
  .right { grid-column: 3; }
  .prompts { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 40px; }
  .prompts button { min-height: 44px; text-align: left; color: rgba(242,237,228,0.72); }
  .card { display: flex; flex-direction: column; }
  .card svg { width: 100%; height: 220px; display: block; border-radius: 18px; corner-shape: squircle; border: 1px solid rgba(242,237,228,0.18); margin-bottom: 12px; }
  .card .t { font-weight: 700; }
  .card .s { color: rgba(242,237,228,0.72); margin-top: 2px; }
</style></head><body>
  <header class="wrap">
    <div><strong>Continuo</strong></div>
    <nav><a href="#a">Pro</a><a href="#b">Editor</a><a href="#c">Recorder</a></nav>
    <div style="text-align:right"><button style="min-width:44px;min-height:44px">Ben</button></div>
  </header>
  <main class="wrap">
    <div class="left">
      <h1>Drop in a rough audio or video and tell Continuo what you want to hear.</h1>
      <p style="color:rgba(242,237,228,0.72)">Align takes, clean up room tone, sync audio and video, and publish straight to continuo.fm.</p>
      <form class="box">
        <button type="button" style="background:#0c0b0a;color:#f2ede4">Upload</button>
        <input type="text" placeholder="Describe what you want to hear">
        <button type="submit">Send</button>
      </form>
      <div class="prompts">
        <button type="button">Edit the best takes together</button>
        <button type="button">Put your good mic on your video</button>
        <button type="button">Make a dry room sound like a hall</button>
        <button type="button">Keep soft passages clear and peaks natural</button>
      </div>
    </div>
    <div class="right">
      <div class="card">
        <svg viewBox="0 0 360 220"><rect width="360" height="220" fill="#181614"/><path d="M20 110 L340 110" stroke="#e2cc94" stroke-width="2"/></svg>
        <div class="t">Bach Partita No. 2</div>
        <div class="s">2 notes</div>
      </div>
    </div>
  </main>
</body></html>`;

const CONTROLS = [
  {
    name: '01-blank-page-cheat',
    targetDim: 'calm',
    maxExpected: 70,
    html: `<!doctype html><html><head><style>${BASE_CSS}</style></head><body><h1 style="margin:60px">Hello</h1></body></html>`,
  },
  {
    name: '02-generic-pill-text-wall',
    targetDim: 'balance',
    maxExpected: 70,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .pill { border-radius: 999px; border: 1px solid #555; background: #1a1a1a; width: 640px; height: 54px; display: flex; align-items: center; padding: 0 20px; }
    </style></head><body style="padding:80px"><h1>Ask anything</h1><p style="margin:20px 0">Plain wall of text with zero visual form and a giant rounded pill box.</p><div class="pill"><input type="text" placeholder="Ask" style="flex:1;height:44px"></div></body></html>`,
  },
  {
    name: '03-ornamental-prefixes',
    targetDim: 'purity',
    maxExpected: 70,
    html: `<!doctype html><html><head><style>${BASE_CSS} button { display:flex; gap:12px; min-height:44px; margin:16px 0; } em { color:#e2cc94; font-style:normal; }</style></head><body style="padding:60px">
      <button><em>01</em>Edit the best takes together</button>
      <button><em>02</em>Put your good mic on your video</button>
      <button><em>03</em>Make a dry room sound like a hall</button>
      <button><em>04</em>Keep soft passages clear and peaks natural</button>
    </body></html>`,
  },
  {
    name: '04-gestalt-card-proximity-break',
    targetDim: 'proximity',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .sleeve { width: 380px; display: flex; flex-direction: column; gap: 12px; margin: 40px; }
      .art { width: 100%; height: 220px; background: linear-gradient(#333,#111); }
    </style></head><body>
      <div class="sleeve"><div class="art"></div><div>Schubert Piano Trio in E-flat</div><div>31 plays</div></div>
      <div class="sleeve"><div class="art"></div><div>Bach Partita No. 2</div><div>2 notes</div></div>
    </body></html>`,
  },
  {
    name: '05-detached-horizontal-pair',
    targetDim: 'proximity',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .row { width: 520px; display: flex; justify-content: space-between; margin: 40px; }
    </style></head><body>
      <div class="row"><span>Schubert Piano Trio</span><span>31 plays</span></div>
      <div class="row"><span>Bach Partita No. 2</span><span>2 notes</span></div>
    </body></html>`,
  },
  {
    name: '06-unclear-hairline-chat-input',
    targetDim: 'affordance',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .hairline { width: 700px; margin: 80px; border-top: 1px solid rgba(255,255,255,0.16); border-bottom: 1px solid #fff; display: flex; }
      .hairline input { flex: 1; height: 48px; background: transparent; }
    </style></head><body><form class="hairline"><input type="text" placeholder="Tell Continuo what to edit"></form></body></html>`,
  },
  {
    name: '07-jagged-uneven-list',
    targetDim: 'balance',
    maxExpected: 78,
    html: `<!doctype html><html><head><style>${BASE_CSS} .feed { width: 340px; margin: 40px; display: flex; flex-direction: column; gap: 16px; }</style></head><body>
      <div class="feed">
        <h2>Listening now</h2>
        <div class="item"><p>Sarabande played in Utrecht</p></div>
        <div class="item"><p>Laurens at 1:42</p><p>“Love the breath before the cadence — keep Take 2 and lift the quiet tail gently.”</p></div>
        <div class="item"><p>Schubert played in Berlin</p></div>
        <div class="item"><p>Paula at 4:08</p><p>“Soprano spot feels 1 dB close on the high G.”</p></div>
      </div>
    </body></html>`,
  },
  {
    name: '08-weak-type-half-steps',
    targetDim: 'typography',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}</style></head><body style="padding:60px">
      <div style="font-size:36px">Headline</div>
      <div style="font-size:22px">Subheading</div>
      <div style="font-size:17px">Body paragraph text</div>
      <div style="font-size:14px">Small caption text</div>
    </body></html>`,
  },
  {
    name: '09-packed-metadata-and-eyebrow',
    targetDim: 'purity',
    maxExpected: 65,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .eyebrow { text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; color: #e2cc94; }
    </style></head><body style="padding:60px">
      <div class="eyebrow">STUDIO WORKSPACE</div>
      <h1>Your Recordings</h1>
      <p>9 tracks · 112 plays · Listed · 3d ago</p>
      <p>Utrecht · Sarabande · 4m</p>
    </body></html>`,
  },
  {
    name: '10-competing-zones-and-bad-touch',
    targetDim: 'ergonomics',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .tiny { width: 24px; height: 24px; background: #e2cc94; color: #000; display: inline-block; margin-right: 2px; }
    </style></head><body style="padding:40px">
      <h1>Main</h1><h2>Feed</h2><h2>Library</h2><h2>Explore</h2><h2>Stats</h2>
      <button class="tiny">A</button><button class="tiny">B</button><button class="tiny">C</button>
    </body></html>`,
  },
  {
    name: '11-accidental-double-rules',
    targetDim: 'grid',
    maxExpected: 70,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .outer { width: 700px; margin: 60px; padding: 14px; border: 1px solid rgba(242,237,228,0.2); border-radius: 8px; }
      .inner-btn { padding: 10px 16px; min-height: 44px; border: 1px solid rgba(242,237,228,0.2); border-radius: 8px; }
      .under-rule { width: 700px; margin: 16px 60px; border-top: 1px solid rgba(242,237,228,0.2); padding-top: 12px; }
    </style></head><body>
      <div class="outer"><button class="inner-btn">Upload audio</button></div>
      <div class="under-rule">Prompt line with accidental second rule 16px below outer box</div>
    </body></html>`,
  },
  {
    name: '12-text-sliced-by-section-border',
    targetDim: 'grid',
    maxExpected: 78,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      section { height: 120px; border-bottom: 1px solid rgba(242,237,228,0.2); padding: 90px 56px 0; }
      .btn { min-height: 44px; display: inline-flex; align-items: center; }
    </style></head><body><section><button class="btn">Prompt text sliced right through by section border</button></section></body></html>`,
  },
  {
    name: '13-harsh-square-controls',
    targetDim: 'balance',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .sq-box { width: 640px; margin: 60px; padding: 16px; background: #181614; border: 1px solid rgba(242,237,228,0.2); border-radius: 0; display: flex; gap: 16px; }
      .sq-btn { min-height: 44px; padding: 0 20px; background: #e2cc94; color: #0c0b0a; border-radius: 0; font-weight: 700; }
      .sq-sub { min-height: 44px; padding: 0 20px; border: 1px solid rgba(242,237,228,0.2); border-radius: 0; }
    </style></head><body>
      <form class="sq-box"><button type="button" class="sq-sub">Upload</button><input style="flex:1;height:44px" placeholder="Ask"><button type="submit" class="sq-btn">Send</button></form>
      <svg style="margin:0 60px" width="320" height="180"><rect width="320" height="180" fill="#181614"/></svg>
    </body></html>`,
  },
  {
    name: '14-non-ios-pinched-and-non-concentric-corners',
    targetDim: 'balance',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .well { width: 640px; margin: 60px; padding: 16px; background: #181614; border: 1px solid rgba(242,237,228,0.2); border-radius: 8px; display: flex; flex-direction: column; gap: 12px; }
      .well button { min-height: 44px; padding: 0 20px; border-radius: 8px; background: #e2cc94; color: #0c0b0a; font-weight: 700; }
      .card-small-r { width: 360px; height: 220px; margin: 0 60px; border-radius: 8px; background: #181614; }
    </style></head><body>
      <form class="well"><input style="height:36px" placeholder="Ask"><div style="display:flex;gap:16px"><button type="button">Upload</button><button type="submit">Send</button></div></form>
      <svg class="card-small-r" viewBox="0 0 360 220"><rect width="360" height="220" fill="#181614"/></svg>
    </body></html>`,
  },
  {
    name: '15-excessive-composer-top-padding',
    targetDim: 'affordance',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .padded { width: 640px; margin: 60px; padding: 18px 16px 14px; background: #181614; border: 1px solid rgba(242,237,228,0.2); border-radius: 18px; display: flex; flex-direction: column; gap: 16px; }
      .padded input { height: 52px; }
    </style></head><body>
      <form class="padded"><input type="text" placeholder="Ask Continuo"><button type="submit" style="height:44px;width:100px;background:#e2cc94;color:#0c0b0a;border-radius:10px">Send</button></form>
    </body></html>`,
  },
  {
    name: '16-tiny-desktop-prose',
    targetDim: 'typography',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS} p { font-size: 13px; max-width: 52ch; margin-top: 12px; }</style></head><body style="padding:60px">
      <h1>Headline</h1>
      <p>Body prose rendered at 13px on a 1440px desktop screen looks cramped and hard to read.</p>
      <p>A second paragraph at 13px fails desktop editorial typography readability standards.</p>
    </body></html>`,
  },
  {
    name: '17-mixed-2col-and-3col-grids',
    targetDim: 'grid',
    maxExpected: 72,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .g3 { width: 100%; padding: 40px 56px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px; }
      .g2 { width: 100%; padding: 40px 56px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; }
    </style></head><body>
      <section class="g3"><div><h2>One</h2><p>Three-column grid section.</p></div><div><h2>Two</h2><p>Second column.</p></div><div><h2>Three</h2><p>Third column.</p></div></section>
      <section class="g2"><div><h2>Left</h2><p>Switched mid-page to incompatible two-column grid.</p></div><div><h2>Right</h2><p>Centerline breaks vertical alignment.</p></div></section>
    </body></html>`,
  },
  {
    name: '18-bordered-window-screenshot',
    targetDim: 'balance',
    maxExpected: 74,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .shot-wrap { width: 640px; margin: 60px; background: #181614; border: 1px solid rgba(242,237,228,0.22); border-radius: 18px; overflow: hidden; }
      .shot-wrap img { width: 100%; height: 360px; display: block; }
    </style></head><body>
      <figure class="shot-wrap" data-window-media><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='360'%3E%3Crect width='640' height='360' fill='%23121212'/%3E%3C/svg%3E" alt="Continuo mastering timeline window"></figure>
    </body></html>`,
  },
  {
    name: '19-fractional-font-sizes',
    targetDim: 'typography',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      h1 { font-size: 51.5px; }
      h2 { font-size: 27.6px; margin-top: 20px; }
      p { font-size: 16.5px; margin-top: 12px; }
    </style></head><body style="padding:60px">
      <h1>Fluid fractional headline</h1>
      <h2>Viewport-scaled subheading</h2>
      <p>Fractional pixel font sizes blur thin strokes and break crisp grid rendering.</p>
    </body></html>`,
  },
  {
    name: '20-uneven-card-row-heights',
    targetDim: 'balance',
    maxExpected: 78,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 34px; padding: 55px; }
      .card { display: flex; flex-direction: column; }
      .card .pic { height: 220px; background: #231a14; border-radius: 16px; margin-bottom: 13px; }
      .card h2 { margin-bottom: 4px; }
      .card a { margin-top: 13px; min-height: 44px; display: inline-flex; align-items: center; }
    </style></head><body>
      <div class="cards">
        <article class="card"><div class="pic"></div><h2>Grands motets of Rameau and Mondonville</h2><p>Philharmonie de Paris, Philharmonie Luxembourg and the Chapelle Royale, Versailles</p><a href="#a">About the project</a></article>
        <article class="card"><div class="pic"></div><h2>The Chosen One</h2><p>Milton Court, London</p></article>
        <article class="card"><div class="pic"></div><h2>Christmas Oratorio</h2><p>Stadtcasino Basel</p></article>
      </div>
    </body></html>`,
  },
  {
    name: '21-clipped-hero-controls',
    targetDim: 'grid',
    maxExpected: 72,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .hero { height: 220px; overflow: hidden; padding: 32px 56px; display: flex; flex-direction: column; gap: 20px; }
      .hero input { height: 48px; width: 280px; border: 1px solid rgba(242,237,228,0.2); border-radius: 10px; padding: 0 14px; }
    </style></head><body>
      <header class="hero">
        <h1>Headline that pushes the form down</h1>
        <p>Long intro paragraph that makes the hero taller than its fixed height container.</p>
        <form><input type="email" placeholder="you@example.com"></form>
      </header>
    </body></html>`,
  },
  {
    name: '22-controls-touching-viewport-edge',
    targetDim: 'ergonomics',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .bar { display: flex; justify-content: space-between; align-items: flex-start; padding: 0 56px; }
      .bar a { min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; }
    </style></head><body>
      <div class="bar"><a href="#a">Continuo</a><a href="#b" style="background:#e2cc94;color:#0c0b0a;padding:0 18px;border-radius:10px">Sign in</a></div>
    </body></html>`,
  },
  {
    name: '23-non-phi-type-scale',
    targetDim: 'typography',
    maxExpected: 72,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      body { font-size: 21px; }
      h1 { font-size: 48px; }
      h2 { font-size: 32px; margin-top: 20px; }
      p { font-size: 21px; margin-top: 12px; }
    </style></head><body style="padding:60px">
      <h1>Arbitrary 48px headline</h1>
      <h2>Non-golden 32px title (32/21 = 1.52x)</h2>
      <p>Type scale jumps should follow golden-ratio powers (phi ~ 1.62x or phi^2 ~ 2.62x).</p>
    </body></html>`,
  },
  {
    name: '24-text-over-busy-photo',
    targetDim: 'balance',
    maxExpected: 75,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .stage { position: relative; width: 100%; height: 600px; overflow: hidden; }
      .stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .copy { position: relative; z-index: 2; padding: 360px 56px 0; max-width: 640px; }
    </style></head><body>
      <section class="stage">
        <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='200'%3E%3Cdefs%3E%3Cpattern id='p' width='12' height='12' patternUnits='userSpaceOnUse'%3E%3Crect width='6' height='6' fill='%23fff'/%3E%3Crect x='6' y='6' width='6' height='6' fill='%23fff'/%3E%3Crect x='6' width='6' height='6' fill='%23111'/%3E%3Crect y='6' width='6' height='6' fill='%23111'/%3E%3C/pattern%3E%3C/defs%3E%3Crect width='400' height='200' fill='url(%23p)'/%3E%3C/svg%3E" alt="Busy patterned stage">
        <div class="copy">
          <h1>Text over busy stage texture</h1>
          <p>Long editorial prose placed directly over a high-frequency bright photograph creates severe visual noise and destroys readability.</p>
        </div>
      </section>
    </body></html>`,
  },
  {
    name: '25-repeated-action-labels',
    targetDim: 'purity',
    maxExpected: 70,
    html: `<!doctype html><html><head><style>${BASE_CSS}
      .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 34px; padding: 56px; }
      .card button { min-height: 44px; min-width: 44px; margin-top: 8px; }
    </style></head><body>
      <div class="grid">
        <div class="card"><h2>Video One</h2><button type="button">Send video</button></div>
        <div class="card"><h2>Video Two</h2><button type="button">Send video</button></div>
        <div class="card"><h2>Video Three</h2><button type="button">Send video</button></div>
        <div class="card"><h2>Video Four</h2><button type="button">Send video</button></div>
      </div>
    </body></html>`,
  },
];

const browser = await puppeteer.launch({ headless: 'shell', executablePath: chromePath, args: CHROME_LAUNCH_ARGS });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });

  // 1. Verify clean Bauhaus gold reference clears the high bar.
  await page.setContent(GOLD_HTML, { waitUntil: 'load' });
  const gold = await page.evaluate(evaluateDesignQuality, { fullPage: false });
  console.log(`PASS? GOLD reference: ${gold.score}/100`, gold.dimensions);
  assert.ok(gold.score >= 92, `Gold reference scored ${gold.score} (<92): ${JSON.stringify(gold.offenders)}`);
  for (const [k, v] of Object.entries(gold.dimensions)) {
    assert.ok(v >= 85, `Gold reference dimension ${k}=${v} (<85): ${JSON.stringify(gold.offenders)}`);
  }

  // 2. Verify 100% of planted anti-gaming / flaw controls FAIL their targeted dimension.
  for (const ctrl of CONTROLS) {
    await page.setContent(ctrl.html, { waitUntil: 'load' });
    const res = await page.evaluate(evaluateDesignQuality, { fullPage: true });
    const actual = res.dimensions[ctrl.targetDim];
    const ok = actual <= ctrl.maxExpected;
    console.log(`${ok ? 'CAUGHT' : 'MISSED'} ${ctrl.name}: ${ctrl.targetDim}=${actual}/100 (overall ${res.score}/100)`);
    assert.ok(ok, `Planted control ${ctrl.name} was NOT caught: ${ctrl.targetDim}=${actual} > ${ctrl.maxExpected}`);
  }

  console.log(`All ${CONTROLS.length}/${CONTROLS.length} planted controls caught + GOLD reference passed (${gold.score}/100).`);
} finally {
  await browser.close();
}
