import "../../test-support/test-dom"

import { describe, expect, test } from "bun:test"

import { PICTURE_PIXELS_MAX, pagePictureOf, pictureScaleOf, type PagePictureInput } from "./page-picture"

const page = (overrides: Partial<PagePictureInput> = {}): PagePictureInput => ({
  html: "<h1 onclick='go()'>Report</h1><script>document.title='x'</script><pre class='mermaid'>graph TD; A-->B</pre>",
  title: "page-1",
  width: 600,
  height: 400,
  theme: "light",
  style: ":where(h1){font-size:32px}",
  tokens: { ink: "#111" },
  draw: async () => ({ svg: "<svg xmlns='http://www.w3.org/2000/svg'><text>drawn A to B</text></svg>" }),
  ...overrides,
})

const shown = async (input: PagePictureInput) => decodeURIComponent(await pagePictureOf(input))

describe("a page's picture", () => {
  test("is an SVG image of the page at its width and height, with the page stylesheet and the theme's tokens, its diagrams drawn, and nothing that runs", async () => {
    const picture = await shown(page())
    expect(picture.startsWith("data:image/svg+xml")).toBe(true)
    expect(picture).toContain('<foreignObject x="0" y="0" width="600" height="400">')
    expect(picture).toContain(":where(h1){font-size:32px}")
    expect(picture).toContain("--tend-ink:#111")
    expect(picture).toContain("Report")
    expect(picture).toContain("drawn A to B")
    expect(picture).not.toContain("<script")
    expect(picture).not.toContain("onclick")
  })

  test("is drawn once per html, width and theme, and again when any of them changes", async () => {
    let draws = 0
    const counted = (overrides: Partial<PagePictureInput>) => page({ html: "<pre class='mermaid'>x</pre>", draw: async () => { draws += 1; return { svg: "<svg xmlns='http://www.w3.org/2000/svg'/>" } }, ...overrides })
    await pagePictureOf(counted({}))
    await pagePictureOf(counted({}))
    expect(draws).toBe(1)
    await pagePictureOf(counted({ width: 800 }))
    await pagePictureOf(counted({ theme: "dark" }))
    await pagePictureOf(counted({ html: "<pre class='mermaid'>y</pre>" }))
    expect(draws).toBe(4)
  })

  test("is drawn at the screen's density at the zoom it shows below, and a page too big for that is drawn smaller rather than taking unbounded memory", () => {
    expect(pictureScaleOf(720, 3000, 0.7)).toBe(0.7)
    const huge = pictureScaleOf(8300, 20_000, 0.7)
    expect(huge).toBeLessThan(0.7)
    expect(Math.round(8300 * huge * 20_000 * huge)).toBe(PICTURE_PIXELS_MAX)
  })
})
