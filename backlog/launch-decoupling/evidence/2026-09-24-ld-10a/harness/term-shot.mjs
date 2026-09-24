// Renders a captured terminal transcript as a terminal-style PNG.
// usage: node term-shot.mjs <in.txt> <out.png> <title>
import { readFileSync } from "node:fs"
import { chromium } from "/home/user/wt-ld10a/node_modules/playwright/index.mjs"

const [input, output, title] = process.argv.slice(2)
const text = readFileSync(input, "utf8").replace(/\x1b\[[0-9;]*m/g, "")
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])
const lines = esc(text).split("\n").map((line) =>
  /\(fail\)|error:|FAILED|panicked| fail$|^test result: FAILED/.test(line) ? `<span class="bad">${line}</span>`
  : /\(pass\)|^test .* ok$| ok$|test result: ok| 0 fail/.test(line) ? `<span class="good">${line}</span>`
  : /^\$ /.test(line) ? `<span class="cmd">${line}</span>` : line).join("\n")
const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#0f1115;color:#d7dae0;font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,"DejaVu Sans Mono",monospace}
.bar{background:#1b1e24;color:#9aa1ad;padding:8px 14px;font:12px system-ui,sans-serif;border-bottom:1px solid #2a2e36}
pre{margin:0;padding:12px 14px;white-space:pre-wrap;word-break:break-word}
.good{color:#7fd29b}.bad{color:#ff8b83}.cmd{color:#8fb8ff}
</style><div class="bar">${esc(title)}</div><pre>${lines}</pre>`
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"] })
const page = await browser.newPage({ viewport: { width: 1000, height: 400 }, deviceScaleFactor: 1 })
await page.setContent(html)
await page.screenshot({ path: output, fullPage: true })
await browser.close()
