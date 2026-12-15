import { describe, expect, test } from "bun:test"

import { decodeWith, PROCEDURES, type PageBody } from "../../../../packages/protocol/src/index"
import { phonePageOf } from "./pages"

const onTheWire = (body: PageBody) => decodeWith(PROCEDURES["boards.phonePage"].answer, phonePageOf({ revision: 3, body }))

describe("a page read for the phone", () => {
  test("carries a page of words whole, html or markdown, as the wire decodes it", () => {
    const html: PageBody = { kind: "html", html: "<h1>Seed list</h1><p>Sow the beans.</p>" }
    const markdown: PageBody = { kind: "markdown", markdown: "# Seed list\n\nSow the beans." }
    expect([onTheWire(html), onTheWire(markdown)]).toEqual([
      { kind: "decoded", value: { kind: "crossed", revision: 3, body: html } },
      { kind: "decoded", value: { kind: "crossed", revision: 3, body: markdown } },
    ])
  })

  test("only the scripted page's title and revision cross, never its html or words inside a script", () => {
    const html = `<!-- <title>Comment</title> --><script>const sample = '</scripture><title>Script</title>'</script>
      <TITLE lang="en"> Seed   plan &amp; costs &mdash; &#50; </TITLE><p>For the computer only.</p>`
    const body: PageBody = { kind: "scripted", html, presses: [], tells: true }
    const expected = { kind: "notCrossed", revision: 3, title: "Seed plan & costs — 2" } as const
    expect(phonePageOf({ revision: 3, body })).toEqual(expected)
    expect(onTheWire(body)).toEqual({ kind: "decoded", value: expected })
  })

  test("a drawing's SVG label is not the title of an untitled page", () => {
    const body: PageBody = { kind: "scripted", html: "<svg><title>One bean</title></svg>", presses: [], tells: false }
    expect(onTheWire(body)).toEqual({ kind: "decoded", value: { kind: "notCrossed", revision: 3, title: "" } })
  })
})
