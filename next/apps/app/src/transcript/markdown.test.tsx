import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { TendyId } from "../../../../packages/protocol/src/index"
import type { Notice } from "../kit/refusal"
import { Markdown, WordsContext, type Words } from "./markdown"
import { NO_TENDY_REFS, tendyRefsOf, type TendyRefs } from "./tendy-refs"

afterEach(cleanup)

type Held = { readonly opened: string[]; readonly written: string[]; readonly said: Notice[]; readonly words: Words }

const held = (copy: (text: string) => Promise<void>): Held => {
  const opened: string[] = []
  const written: string[] = []
  const said: Notice[] = []
  return {
    opened,
    written,
    said,
    words: {
      open: (href) => void opened.push(href),
      copy: async (text) => {
        await copy(text)
        written.push(text)
      },
      notice: (notice) => void said.push(notice),
      tendies: NO_TENDY_REFS,
    },
  }
}

const writes = async (): Promise<void> => {}

const md = (text: string, world: Held = held(writes)) => {
  const view = render(
    <WordsContext.Provider value={world.words}>
      <Markdown text={text} drawnIn="row" />
    </WordsContext.Provider>,
  )
  return { view, ...world }
}

const anchors = (view: { container: HTMLElement }): readonly HTMLAnchorElement[] => Array.from(view.container.querySelectorAll("a"))

describe("markdown links", () => {
  test("hands a web address to the shell", () => {
    const { view, opened } = md("[Tend](https://tend.dev/docs)")
    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/docs"])
  })

  test("hands an uppercase scheme to the shell normalised", () => {
    const { view, opened } = md("[Tend](HTTPS://tend.dev/docs)")
    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/docs"])
  })

  test("a web link is accent text and nothing more", () => {
    const { view } = md("[docs](https://tend.dev/docs)")
    const web = view.getByRole("link", { name: "docs" })
    expect(web.querySelector("svg")).toBeNull()
    expect(web.className).not.toContain("font-mono")
    expect(web.className).toContain("text-accent-text")
  })

  test("a machine path is a link the browser keeps, never handed to the shell", () => {
    const { view, opened } = md("[worker](/home/someone/tend/src/worker.ts:42:7)")
    expect(view.getByRole("link", { name: "worker" }).hasAttribute("data-file-link")).toBe(false)
    expect(opened).toEqual([])
  })

  test("does not open an app route or an unsafe scheme", () => {
    const { view, opened } = md("[route](/chat/settings) [unsafe](javascript:alert(1))")
    expect(fireEvent.click(view.getByRole("link", { name: "route" }))).toBe(true)
    expect(view.getByRole("link", { name: "unsafe" }).getAttribute("href")).toBe("#")
    expect(fireEvent.click(view.getByRole("link", { name: "unsafe" }))).toBe(true)
    expect(opened).toEqual([])
  })
})

describe("markdown block characterization", () => {
  test("renders headings, lists, quotes, and joined paragraph lines", () => {
    const { view } = md(
      ["# Primary", "## Secondary", "", "first paragraph line", "second paragraph line", "", "- alpha", "- beta", "", "1. one", "2) two", "", "> quoted", "> together"].join("\n"),
    )
    expect(view.getByRole("heading", { level: 4, name: "Primary" })).toBeTruthy()
    expect(view.getByRole("heading", { level: 4, name: "Secondary" })).toBeTruthy()
    expect(view.getByText("first paragraph line second paragraph line")).toBeTruthy()
    expect(view.container.querySelector("ul")?.textContent).toBe("alphabeta")
    expect(view.container.querySelector("ol")?.textContent).toBe("onetwo")
    expect(view.container.querySelector("blockquote")?.textContent).toBe("quoted together")
  })

  test("a heading of any level from one to six ends the paragraph above it", () => {
    const { view } = md(["a line", "###### Six"].join("\n"))
    expect(view.getByText("a line").tagName).toBe("P")
    expect(view.getByRole("heading", { level: 4, name: "Six" })).toBeTruthy()
  })

  test("marks only an unterminated code fence as open", () => {
    const closed = md(["```ts", "const answer = 42", "```"].join("\n")).view
    expect(closed.container.querySelector("pre")?.textContent).not.toContain("▌")
    expect(closed.getByText("ts")).toBeTruthy()
    expect(closed.container.querySelector("code")?.textContent).toBe("const answer = 42")
    cleanup()
    const open = md(["```", "still arriving"].join("\n")).view
    expect(open.container.querySelector("pre")?.textContent).toContain("▌")
    expect(open.container.querySelector("code")?.textContent).toBe("still arriving")
  })

  test("renders supported inline marks and leaves incomplete marks literal", () => {
    const { view } = md("Use `code`, **strong**, *emphasis*, and **unfinished")
    expect(view.container.querySelector("code")?.textContent).toBe("code")
    expect(view.container.querySelector("strong")?.textContent).toBe("strong")
    expect(view.container.querySelector("em")?.textContent).toBe("emphasis")
    expect(view.getByText(/and \*\*unfinished/)).toBeTruthy()
  })
})

const rowsOf = (table: HTMLElement): string[][] => within(table).getAllByRole("row").map((row) => Array.from(row.querySelectorAll("th, td")).map((cell) => cell.textContent ?? ""))

describe("markdown pipe tables", () => {
  test("keeps a long result table inside its own scroller with readable columns", () => {
    const { view } = md(
      [
        "| Round | Result |",
        "| --- | --- |",
        "| 4 (builder + prover) | Security-equivalent across many positions, but a long result must not widen the chat column or crush Round into letters. |",
      ].join("\n"),
    )
    const table = view.getByRole("table")
    const scroller = table.parentElement
    expect(scroller?.className).toContain("overflow-x-auto")
    expect(scroller?.className).toContain("w-full")
    expect(table.className).toContain("w-max")
    expect(table.className).toContain("min-w-full")
    expect(within(table).getAllByRole("columnheader")[0]?.className).toContain("min-w-[8rem]")
    expect(view.container.firstElementChild?.className).toContain("max-w-full")
  })

  test("preserves the rows and columns of an agent-authored table", () => {
    const { view } = md(
      ["| Worker | Task | Status of the work |", "| --- | --- | --- |", "| c14eb563 | Sol review | reported, archived ✅ |", "| bf69ab59 | PR fix agent | reported, archived ✅ |"].join("\n"),
    )
    const table = view.getByRole("table")
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Worker", "Task", "Status of the work"])
    expect(rowsOf(table)).toEqual([
      ["Worker", "Task", "Status of the work"],
      ["c14eb563", "Sol review", "reported, archived ✅"],
      ["bf69ab59", "PR fix agent", "reported, archived ✅"],
    ])
  })

  test("renders a table whose divider uses short dashes", () => {
    const { view } = md(["| PR | Head | Note |", "| -- | :- | -: |", "| #3810 | b0393ad | |"].join("\n"))
    expect(rowsOf(view.getByRole("table"))).toEqual([
      ["PR", "Head", "Note"],
      ["#3810", "b0393ad", ""],
    ])
  })

  test("does not turn ordinary prose containing pipes into a table", () => {
    const { view } = md("worker | task | status")
    expect(view.queryByRole("table")).toBeNull()
    expect(view.getByText("worker | task | status")).toBeTruthy()
  })

  test("keeps escaped and code-span pipes inside their cells", () => {
    const { view } = md(["| Expression | Meaning |", "| :--- | ---: |", "| `left | right` | A \\| B |"].join("\n"))
    const cells = view.getAllByRole("cell")
    expect(cells.map((cell) => cell.textContent)).toEqual(["left | right", "A | B"])
    expect(cells[1]?.className).toContain("text-right")
  })

  test("starts a table after prose without flattening its rows", () => {
    const { view } = md(["Worker accounting:", "| Worker | Status |", "| --- | --- |", "| c14 | done |"].join("\n"))
    expect(view.getByText("Worker accounting:")).toBeTruthy()
    expect(view.getByRole("table")).toBeTruthy()
  })
})

describe("markdown autolinks", () => {
  test("links a bare address in assistant prose and routes the press to the shell", () => {
    const url = "https://linear.app/example-org/issue/EX-5077/an-image-heavy-binder-pdf-trips-the-visual-evidence"
    const { view, opened } = md(`The ticket is ${url} and it is open.`)
    const link = view.getByRole("link", { name: url })
    expect(link.getAttribute("href")).toBe(url)
    expect(anchors(view)).toHaveLength(1)
    expect(fireEvent.click(link)).toBe(false)
    expect(opened).toEqual([url])
    expect(view.container.textContent).toBe(`The ticket is ${url} and it is open.`)
  })

  test("normalises a mixed-case scheme before the shell sees it", () => {
    const { view, opened } = md("Try HTTPS://Tend.dev/Docs now")
    expect(fireEvent.click(view.getByRole("link", { name: "HTTPS://Tend.dev/Docs" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/Docs"])
  })

  test("keeps queries, fragments, encoding, ports, localhost and IP hosts intact", () => {
    const cases = ["https://example.com/search?q=a%20b&n=2#frag", "http://localhost:5173/board?id=7", "http://127.0.0.1:8080/health", "http://[::1]:8080/health"]
    const { view } = md(cases.join(" "))
    expect(anchors(view).map((a) => a.textContent)).toEqual(cases)
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual(cases)
  })

  test("links an internationalized domain", () => {
    const { view } = md("See https://例え.テスト/道 for the spec")
    expect(view.getByRole("link", { name: "https://例え.テスト/道" }).getAttribute("href")).toContain("xn--")
  })

  test("separates sentence punctuation and enclosing brackets from the destination", () => {
    const { view } = md(["Read https://example.com/a.", "then (https://example.com/b),", "then [https://example.com/c]", "and https://en.wikipedia.org/wiki/Foo_(bar)."].join(" "))
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual(["https://example.com/a", "https://example.com/b", "https://example.com/c", "https://en.wikipedia.org/wiki/Foo_(bar)"])
    expect(view.container.textContent).toContain("https://example.com/a.")
    expect(view.container.textContent).toContain("(https://example.com/b),")
  })

  test("an angle-delimited address keeps punctuation the prose would have taken", () => {
    const { view } = md("Fetch <https://example.com/a.> now")
    expect(view.getByRole("link", { name: "https://example.com/a." }).getAttribute("href")).toBe("https://example.com/a.")
    expect(view.container.textContent).toBe("Fetch https://example.com/a. now")
  })

  test("links scheme-less web addresses under the default https scheme", () => {
    const { view } = md("Try www.example.com or example.com/path today")
    expect(anchors(view).map((a) => a.textContent)).toEqual(["www.example.com", "example.com/path"])
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual(["https://www.example.com/", "https://example.com/path"])
  })

  test("leaves filenames, versions and email addresses alone", () => {
    expect(anchors(md("Edit worker.ts, run deploy.sh at 1.2.3 and write someone@example.com").view)).toHaveLength(0)
  })

  test("a host under an unlisted suffix stays literal, never a shorter host", () => {
    const { view } = md("Open example.com.ar/status now")
    expect(anchors(view)).toHaveLength(0)
    expect(view.container.textContent).toContain("example.com.ar/status")
  })

  test("a sentence's final dot still ends a scheme-less address", () => {
    const { view } = md("Visit example.com. Then leave.")
    expect(view.getByRole("link", { name: "example.com" }).getAttribute("href")).toBe("https://example.com/")
    expect(view.container.textContent).toBe("Visit example.com. Then leave.")
  })

  test("a scheme-less host keeps its port under the default scheme", () => {
    expect(md("Open example.com:8443/status now").view.getByRole("link", { name: "example.com:8443/status" }).getAttribute("href")).toBe("https://example.com:8443/status")
  })

  test("an address must start a word, not sit inside one", () => {
    const { view } = md("xhttps://bad and https://example.com/good")
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual(["https://example.com/good"])
    expect(view.container.textContent).toContain("xhttps://bad")
  })

  test("never autolinks an executable or data scheme", () => {
    const { view } = md(["javascript:alert(1)", "<javascript:alert(1)>", "data:text/html,hello", "vbscript://x.test"].join(" "))
    expect(anchors(view)).toHaveLength(0)
    expect(view.container.textContent).toContain("javascript:alert(1)")
  })

  test("an explicit Markdown link keeps one anchor, never a nested one", () => {
    const { view } = md("[EX-5077](https://linear.app/example-org/issue/EX-5077) is the ticket")
    expect(anchors(view)).toHaveLength(1)
    expect(anchors(view)[0]?.textContent).toBe("EX-5077")
    expect(anchors(view)[0]?.querySelector("a")).toBeNull()
    expect(anchors(view)[0]?.getAttribute("href")).toBe("https://linear.app/example-org/issue/EX-5077")
  })

  test("inline and fenced code stay literal", () => {
    const { view } = md(["Use `https://example.com/a` here", "", "```", "https://example.com/b", "```"].join("\n"))
    expect(anchors(view)).toHaveLength(0)
    expect(view.container.querySelector("code")?.textContent).toBe("https://example.com/a")
  })

  test("links inside bold, italic, headings, lists, quotes and tables", () => {
    const { view } = md(
      [
        "# https://example.com/heading",
        "",
        "**https://example.com/bold** and *https://example.com/italic*",
        "",
        "- https://example.com/item",
        "",
        "> https://example.com/quote",
        "",
        "| Where |",
        "| --- |",
        "| https://example.com/cell |",
      ].join("\n"),
    )
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/heading",
      "https://example.com/bold",
      "https://example.com/italic",
      "https://example.com/item",
      "https://example.com/quote",
      "https://example.com/cell",
    ])
    expect(view.container.querySelector("strong a")).not.toBeNull()
    expect(view.container.querySelector("em a")).not.toBeNull()
  })

  test("an underscored path is one link, never emphasis", () => {
    const { view } = md("https://example.com/a_b_c and *stress* after")
    expect(view.getByRole("link", { name: "https://example.com/a_b_c" }).getAttribute("href")).toBe("https://example.com/a_b_c")
    expect(view.container.querySelector("em")?.textContent).toBe("stress")
  })

  test("a bare file URL stays plain prose", () => {
    expect(anchors(md("Wrote file:///home/someone/notes.md today").view)).toHaveLength(0)
  })

  test("mailto is authored, not autolinked; the authored link still stands", () => {
    const { view } = md("mailto:someone@example.com and [mail](mailto:someone@example.com)")
    expect(anchors(view)).toHaveLength(1)
    expect(anchors(view)[0]?.getAttribute("href")).toBe("mailto:someone@example.com")
  })

  test("a scheme with nothing behind it is not yet a link", () => {
    expect(anchors(md("Ticket https:// and https:").view)).toHaveLength(0)
  })

  test("long prose keeps its text and only the final address is a link", () => {
    const text = `${"a-b.c_d/e?f=g ".repeat(4000)}https://example.com/end`
    const { view } = md(text)
    const links = view.getAllByRole("link")
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute("href")).toBe("https://example.com/end")
    expect(view.container.textContent).toBe(text)
  })
})

describe("copying a code block", () => {
  test("writes exactly the block's text through the clipboard handed in and says it copied the language", async () => {
    const { view, written, said } = md("Paste this:\n\n```sql\nselect id\n  from cases\n where poc = true;\n```\n\nThen run it.")
    fireEvent.click(view.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(said).toEqual([{ words: "Copied sql", tone: "info" }]))
    expect(written).toEqual(["select id\n  from cases\n where poc = true;"])
  })

  test("a block with no language says only that it copied", async () => {
    const { view, written, said } = md("```\nbun test\n```")
    fireEvent.click(view.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(said).toEqual([{ words: "Copied", tone: "info" }]))
    expect(written).toEqual(["bun test"])
  })

  test("says so when the clipboard refuses", async () => {
    const { view, said } = md(
      "```sql\nselect 1;\n```",
      held(async () => {
        throw new Error("NotAllowedError")
      }),
    )
    fireEvent.click(view.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(said).toEqual([{ words: "The clipboard refused", tone: "error" }]))
  })
})

describe("Tendies named in a reply (from chat-session-refs.tsx and chat-markdown-inline.tsx)", () => {
  const MOSS = TendyId.spelled("t-moss")
  const TAYBERRY = TendyId.spelled("t-moss-tayberry")
  const SAGE_ONE = TendyId.spelled("t-sage-1")
  const SAGE_TWO = TendyId.spelled("t-sage-2")
  const ROSTER = [
    { id: MOSS, name: "moss" },
    { id: TAYBERRY, name: "Moss Tayberry" },
    { id: SAGE_ONE, name: "sage" },
    { id: SAGE_TWO, name: "sage" },
    { id: TendyId.spelled("t-tidal"), name: "tidal" },
    { id: TendyId.spelled("t-tidal-wren"), name: "tidal wren" },
  ]

  const named = (text: string) => {
    const opened: TendyId[] = []
    const refs: TendyRefs = tendyRefsOf(ROSTER, (tendy) => void opened.push(tendy))
    const world = held(writes)
    const view = render(
      <WordsContext.Provider value={{ ...world.words, tendies: refs }}>
        <Markdown text={text} drawnIn="row" />
      </WordsContext.Provider>,
    )
    const chips = () => [...view.container.querySelectorAll("[data-tendy-ref]")].map((chip) => [chip.textContent, chip.getAttribute("title"), chip.getAttribute("data-tendy-ref"), chip.querySelector("svg") !== null])
    return { view, opened, chips }
  }

  test("a name and an id in the words read as the Tendy's chip, its name with the users mark and its id as the title", () => {
    const { view, chips } = named("Ask moss, or t-moss-tayberry, to check.")
    expect(chips()).toEqual([
      ["moss", "t-moss", "t-moss", true],
      ["Moss Tayberry", "t-moss-tayberry", "t-moss-tayberry", true],
    ])
    expect(view.container.textContent).toBe("Ask moss, or Moss Tayberry, to check.")
  })

  test("the longest name that starts at a word wins, and a name inside a longer word or in another case stays words", () => {
    const { chips, view } = named("Moss Tayberry and mossy Moss and moss.")
    expect(chips().map(([name, id]) => [name, id])).toEqual([["Moss Tayberry", "t-moss-tayberry"], ["moss", "t-moss"]])
    expect(view.container.textContent).toBe("Moss Tayberry and mossy Moss and moss.")
    expect(named("Ask tidal wren, not tidal.").chips().map(([, id]) => id)).toEqual(["t-tidal-wren", "t-tidal"])
  })

  test("a backticked name is the chip; a name in bold is too, and one inside a web link's words stays words", () => {
    const { chips, view } = named("Run `moss` then **t-sage-1**, see [moss](https://example.com/moss).")
    expect(chips().map(([name]) => name)).toEqual(["moss", "sage"])
    expect(view.getByRole("link", { name: "moss" }).getAttribute("href")).toBe("https://example.com/moss")
  })

  test("a name two Tendies share stays words though each id links, and a name no Tendy has stays words", () => {
    const { chips, view } = named("sage said t-sage-2 and fern agree.")
    expect(chips().map(([, id]) => id)).toEqual(["t-sage-2"])
    expect(view.container.textContent).toBe("sage said sage and fern agree.")
  })

  test("a click on a chip and a ⌘ click both open the Tendy as a board row's click does", () => {
    const { opened, view } = named("Ask moss and t-moss-tayberry.")
    const [first, second] = [...view.container.querySelectorAll<HTMLElement>("[data-tendy-ref]")]
    fireEvent.click(first!)
    fireEvent.click(second!, { metaKey: true })
    expect(opened).toEqual([MOSS, TAYBERRY])
  })
})
