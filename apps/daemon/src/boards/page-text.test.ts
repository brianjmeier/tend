import { expect, test } from "bun:test"
import { pageTextFace } from "./page-text"

test("a page's text face is its headings, paragraphs, tables and figures in order, with their ids, and nothing it never shows", () => {
  const html = [
    "<title>Not shown</title><style>h1{color:red}</style><script>alert(1)</script>",
    '<main><h1 id="t">Sprint   grooming</h1><p class="tend-meta">Grooming · <b>Tiago</b>, Brian</p>',
    '<figure class="tend-board" id="flow"></figure><figcaption>One decision</figcaption>',
    '<table><tr><th>Item</th><th>Owner</th></tr><tr id="row-1"><td>Telemetry <i>cleanup</i></td><td>Tiago</td></tr></table>',
    "<ul><li>first</li><li>second</li></ul><h3>Next</h3><div>Loose words<br>on two lines</div></main>",
  ].join("")
  expect(pageTextFace(html)).toEqual({ kind: "text", blocks: [
    { kind: "heading", level: 1, text: "Sprint grooming", id: "t" },
    { kind: "paragraph", text: "Grooming · Tiago, Brian", id: null },
    { kind: "figure", id: "flow" },
    { kind: "paragraph", text: "One decision", id: null },
    { kind: "table", id: null, rows: [
      { id: null, cells: [{ text: "Item", head: true }, { text: "Owner", head: true }] },
      { id: "row-1", cells: [{ text: "Telemetry cleanup", head: false }, { text: "Tiago", head: false }] },
    ] },
    { kind: "paragraph", text: "• first", id: null },
    { kind: "paragraph", text: "• second", id: null },
    { kind: "heading", level: 3, text: "Next", id: null },
    { kind: "paragraph", text: "Loose words on two lines", id: null },
  ] })
})

test("a page with no markup is one paragraph of its words, and entities read as their characters", () => {
  expect(pageTextFace("Plain &amp; simple")).toEqual({ kind: "text", blocks: [{ kind: "paragraph", text: "Plain & simple", id: null }] })
})

test("a table's caption is read before it, a table inside a cell reads as that cell's words, and a list item's first block keeps its bullet", () => {
  const html = [
    "<table><caption>Owners</caption><tr><th>Item</th><td>Lead <table><tr><td>inner</td><td>cells</td></tr></table> after</td></tr>",
    "<tr><td>Next</td></tr></table>",
    "<ul><li><p>first</p> rest</li><li>second</li></ul>",
  ].join("")
  expect(pageTextFace(html)).toEqual({ kind: "text", blocks: [
    { kind: "paragraph", text: "Owners", id: null },
    { kind: "table", id: null, rows: [
      { id: null, cells: [{ text: "Item", head: true }, { text: "Lead inner cells after", head: false }] },
      { id: null, cells: [{ text: "Next", head: false }] },
    ] },
    { kind: "paragraph", text: "• first", id: null },
    { kind: "paragraph", text: "rest", id: null },
    { kind: "paragraph", text: "• second", id: null },
  ] })
})

test("a page of only inline runs or loose cells still reads as paragraphs", () => {
  expect(pageTextFace("<span>Owner</span> <span>Tiago</span>")).toEqual({ kind: "text", blocks: [{ kind: "paragraph", text: "Owner Tiago", id: null }] })
  expect(pageTextFace("<td>Telemetry</td>")).toEqual({ kind: "text", blocks: [{ kind: "paragraph", text: "Telemetry", id: null }] })
})
