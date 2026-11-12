import { expect, test } from "bun:test"
import { webkit } from "playwright"

import { PAGE_KIT_STYLE } from "../../packages/renderer/src/boards/page-kit"

const browserProof = process.env.TEND_PAGE_KIT_BROWSER_PROOF === "1" ? test : test.skip

const PROSE = "The backfill runs on today's schema and every boundary change goes to the boundary project as a second, smaller migration once identity is frozen at what is built, which keeps the documents table and registry stable for everyone reading it."

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>${PAGE_KIT_STYLE}</style><style>body{max-width:none}</style></head><body>
<table class="tend-table" id="moves"><thead><tr><th>Move</th><th>Goes to</th><th>Why</th></tr></thead>
<tbody><tr><td>${PROSE}</td><td>boundary</td><td>${PROSE} ${PROSE}</td></tr></tbody></table>
</body></html>`

browserProof("a plain tend-table on a 900 px page keeps a short header on one line beside long prose", async () => {
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } })
    await page.setContent(PAGE)
    const header = await page.evaluate(() => {
      const th = document.querySelector("#moves th:nth-of-type(2)")!
      const range = document.createRange()
      range.selectNodeContents(th)
      return { lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size }
    })
    expect(header.lines).toBe(1)
  } finally {
    await browser.close()
  }
}, 30_000)
