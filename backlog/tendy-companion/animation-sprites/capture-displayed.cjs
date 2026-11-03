// Plays the app's face route in real browsers at Retina scale: every frame's pixels, and how long each frame stays up.
// Called by measure-displayed.py. PLAYWRIGHT_CORE names an existing playwright-core; WEBKIT_RUN its WebKit, if it is not the matching one.
const fs = require("fs");
const path = require("path");
const pw = require(process.env.PLAYWRIGHT_CORE);
const [appDir, atlasFile, nullFile, outDir] = process.argv.slice(2);
const POSES = ["quiet", "attentive", "working", "presenting"];
const css = ["face.css", "sprite.css"].map((f) => fs.readFileSync(path.join(appDir, "src/face", f), "utf8")).join("\n");
const dataUrl = (f) => "data:image/png;base64," + fs.readFileSync(f).toString("base64");
const page_html = (atlas) => `<!doctype html><style>${css}*{box-sizing:border-box}html,body{margin:0;background:#f6f4ef}#h{position:absolute;left:20px;top:20px}[data-sprite]{background-image:url(${atlas})}</style><div id=h><span data-face data-pose=quiet style="--scarf:#4943af"><span data-sprite></span></span></div>`;
const browsers = {
  webkit: () => pw.webkit.launch(process.env.WEBKIT_RUN ? { executablePath: process.env.WEBKIT_RUN } : {}),
  chromium: () => pw.chromium.launch(),
};

async function frames(page, pose, dir) {
  await page.evaluate((p) => { document.querySelector("[data-face]").dataset.pose = p; }, pose);
  const times = await page.evaluate(() => {
    const a = document.getAnimations()[0];
    a.pause();
    const k = a.effect.getKeyframes();
    const d = a.effect.getTiming().duration;
    const out = [];
    for (let i = 0; i < k.length - 1; i++) if (k[i + 1].offset > k[i].offset) out.push(((k[i].offset + k[i + 1].offset) / 2) * d);
    return out;
  });
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 0; n < times.length; n++) {
    await page.evaluate((t) => { document.getAnimations()[0].currentTime = t; }, times[n]);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: path.join(dir, String(n).padStart(3, "0") + ".png"), clip: { x: 20, y: 20, width: 32, height: 32 } });
  }
}

async function onScreen(page, pose) {
  await page.evaluate((p) => { const f = document.querySelector("[data-face]"); f.dataset.pose = p; for (const a of document.getAnimations()) { a.cancel(); a.play(); } }, pose);
  return page.evaluate(() => new Promise((done) => {
    const sprite = document.querySelector("[data-sprite]");
    let last = null, lastT = 0;
    const gaps = [];
    const start = performance.now();
    const go = (t) => {
      const v = getComputedStyle(sprite).backgroundPosition;
      if (v !== last) { if (last !== null) gaps.push(t - lastT); last = v; lastT = t; }
      if (performance.now() - start < 8000) requestAnimationFrame(go); else done(gaps);
    };
    requestAnimationFrame(go);
  }));
}

(async () => {
  const timing = {};
  for (const [name, launch] of Object.entries(browsers)) {
    const browser = await launch();
    const page = await (await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 200, height: 200 } })).newPage();
    timing[name] = {};
    for (const [kind, file] of [["null", nullFile], ["atlas", atlasFile]]) {
      await page.setContent(page_html(dataUrl(file)));
      await page.waitForFunction(() => document.getAnimations().length > 0);
      await page.waitForTimeout(300);
      for (const pose of POSES) {
        if (kind === "atlas") timing[name][pose] = await onScreen(page, pose);
        await frames(page, pose, path.join(outDir, name, kind, pose));
      }
    }
    await browser.close();
  }
  fs.writeFileSync(path.join(outDir, "timing.json"), JSON.stringify(timing));
})().catch((e) => { console.error(e); process.exit(1); });
