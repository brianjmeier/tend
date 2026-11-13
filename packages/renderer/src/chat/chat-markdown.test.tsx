import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import { installExternalLinkPort } from "../platform/external-links"
import { installMachineFileLinkPort } from "../platform/machine-file-links"
import { ChatToastProvider, ChatWholeTextProvider, Markdown } from "./chat-markdown"
import { ClipboardContext } from "../platform/clipboard"
import { ChatSessionRefsProvider, chatSessionRefsOf } from "./chat-session-refs"
import type { TendBoardSession } from "../../../protocol/src/client"
import { boardSession } from "../../../protocol/test-support/board-snapshots"

afterEach(() => {
  cleanup()
  installExternalLinkPort()
  installMachineFileLinkPort()
})

describe("markdown links", () => {
  test("hands a web address to the desktop shell", () => {
    const opened: string[] = []
    installExternalLinkPort({
      open: async (href) => {
        opened.push(href)
      },
    })
    const view = render(<Markdown text="[Tend](https://tend.dev/docs)" />)

    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/docs"])
  })

  test("hands an uppercase scheme to the shell normalised", () => {
    const opened: string[] = []
    installExternalLinkPort({
      open: async (href) => {
        opened.push(href)
      },
    })
    const view = render(<Markdown text="[Tend](HTTPS://tend.dev/docs)" />)

    expect(fireEvent.click(view.getByRole("link", { name: "Tend" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/docs"])
  })

  test("opens an absolute file link on the SSH machine that authored it", () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({
      open: async (target) => {
        opened.push(target)
      },
    })
    const view = render(
      <Markdown
        text="[worker](/home/brian/tend/src/worker.ts:42:7)"
        machine={{ id: "brian@10.0.0.7", sshHost: "dev-brian" }}
      />,
    )

    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(false)
    expect(opened).toEqual([
      {
        machine: "brian@10.0.0.7",
        sshHost: "dev-brian",
        path: "/home/brian/tend/src/worker.ts",
        line: 42,
        column: 7,
      },
    ])
  })

  test("decodes an angle-wrapped file URL and its line fragment", () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({
      open: async (target) => {
        opened.push(target)
      },
    })
    const view = render(
      <Markdown
        text="[report](<file:///Users/brian/My%20Report.pdf#L12C3>)"
        machine={{ id: "local" }}
      />,
    )

    expect(fireEvent.click(view.getByRole("link", { name: "report" }))).toBe(false)
    expect(opened).toEqual([
      {
        machine: "local",
        path: "/Users/brian/My Report.pdf",
        line: 12,
        column: 3,
      },
    ])
  })

  test("a local file link carries its line and column to the port", () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({
      open: async (target) => {
        opened.push(target)
      },
    })
    const view = render(
      <Markdown
        text="[worker](/home/brian/tend/src/worker.ts:42:7)"
        machine={{ id: "local", sshHost: "local" }}
      />,
    )

    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(false)
    expect(opened).toEqual([
      {
        machine: "local",
        sshHost: "local",
        path: "/home/brian/tend/src/worker.ts",
        line: 42,
        column: 7,
      },
    ])
  })

  test("a file link without a native port is inert, never a browser navigation", () => {
    installMachineFileLinkPort()
    const view = render(<Markdown text="[notes](/home/brian/notes.md:12)" machine={{ id: "local" }} />)
    expect(fireEvent.click(view.getByRole("link", { name: "notes" }))).toBe(false)
  })

  test("a file link wears a file glyph and the mono fact voice; a web link stays plain text", () => {
    const view = render(
      <Markdown
        text="[worker](/home/brian/tend/src/worker.ts:42) [docs](https://tend.dev/docs)"
        machine={{ id: "dev-brian" }}
      />,
    )

    const file = view.getByRole("link", { name: "worker" })
    expect(file.hasAttribute("data-file-link")).toBe(true)
    expect(file.querySelector("svg")).not.toBeNull()
    expect(file.className).toContain("font-mono")
    expect(file.className).toContain("text-fact")
    expect(file.className).toContain("text-accent-text")

    const web = view.getByRole("link", { name: "docs" })
    expect(web.hasAttribute("data-file-link")).toBe(false)
    expect(web.querySelector("svg")).toBeNull()
    expect(web.className).not.toContain("font-mono")
    expect(web.className).toContain("text-accent-text")
  })

  test("without a port the press says where the file opens", () => {
    const said: string[] = []
    installMachineFileLinkPort()
    const view = render(
      <Markdown
        text="[worker](/home/brian/tend/src/worker.ts:42)"
        machine={{ id: "brian@10.0.0.7", sshHost: "dev-brian" }}
        notice={(words) => said.push(words)}
      />,
    )

    expect(fireEvent.click(view.getByRole("link", { name: "worker" }))).toBe(false)
    expect(said).toEqual(["Opens on dev-brian from the desktop"])
  })

  test("a port that refuses says so; one that opens says nothing", async () => {
    const said: string[] = []
    const errors = console.error
    console.error = () => {}
    installMachineFileLinkPort({
      open: () => Promise.reject(new Error("Tend could not open this file link.")),
    })
    const view = render(
      <Markdown
        text="[worker](/home/brian/tend/src/worker.ts:42)"
        machine={{ id: "dev-brian" }}
        notice={(words) => said.push(words)}
      />,
    )

    fireEvent.click(view.getByRole("link", { name: "worker" }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    console.error = errors
    expect(said).toEqual(["Tend could not open this file link."])

    said.length = 0
    installMachineFileLinkPort({ open: async () => {} })
    fireEvent.click(view.getByRole("link", { name: "worker" }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(said).toEqual([])
  })

  test("does not open an app route or an unsafe scheme as a machine file", () => {
    const web: string[] = []
    const files: unknown[] = []
    installExternalLinkPort({ open: async (href) => void web.push(href) })
    installMachineFileLinkPort({ open: async (target) => void files.push(target) })
    const view = render(
      <Markdown
        text="[route](/chat/settings) [unsafe](javascript:alert(1))"
        machine={{ id: "local" }}
      />,
    )

    expect(fireEvent.click(view.getByRole("link", { name: "route" }))).toBe(true)
    expect(view.getByRole("link", { name: "unsafe" }).getAttribute("href")).toBe("#")
    expect(fireEvent.click(view.getByRole("link", { name: "unsafe" }))).toBe(true)
    expect(web).toEqual([])
    expect(files).toEqual([])
  })
})

describe("markdown block characterization", () => {
  test("renders headings, lists, quotes, and joined paragraph lines", () => {
    const view = render(
      <Markdown
        text={[
          "# Primary",
          "## Secondary",
          "",
          "first paragraph line",
          "second paragraph line",
          "",
          "- alpha",
          "- beta",
          "",
          "1. one",
          "2) two",
          "",
          "> quoted",
          "> together",
        ].join("\n")}
      />,
    )

    expect(view.getByRole("heading", { level: 4, name: "Primary" })).toBeTruthy()
    expect(view.getByRole("heading", { level: 4, name: "Secondary" })).toBeTruthy()
    expect(view.getByText("first paragraph line second paragraph line")).toBeTruthy()
    expect(view.container.querySelector("ul")?.textContent).toBe("alphabeta")
    expect(view.container.querySelector("ol")?.textContent).toBe("onetwo")
    expect(view.container.querySelector("blockquote")?.textContent).toBe(
      "quoted together",
    )
  })

  test("marks only an unterminated code fence as open", () => {
    const closed = render(
      <Markdown text={["```ts", "const answer = 42", "```"].join("\n")} />,
    )
    expect(closed.container.querySelector("pre")?.textContent).not.toContain("▌")
    expect(closed.getByText("ts")).toBeTruthy()
    expect(closed.container.querySelector("code")?.textContent).toBe(
      "const answer = 42",
    )
    cleanup()

    const open = render(<Markdown text={["```", "still arriving"].join("\n")} />)
    expect(open.container.querySelector("pre")?.textContent).toContain("▌")
    expect(open.container.querySelector("code")?.textContent).toBe("still arriving")
  })

  test("renders supported inline marks and leaves incomplete marks literal", () => {
    const view = render(
      <Markdown text="Use `code`, **strong**, *emphasis*, and **unfinished" />,
    )

    expect(view.container.querySelector("code")?.textContent).toBe("code")
    expect(view.container.querySelector("strong")?.textContent).toBe("strong")
    expect(view.container.querySelector("em")?.textContent).toBe("emphasis")
    expect(view.getByText(/and \*\*unfinished/)).toBeTruthy()
  })
})

describe("markdown pipe tables", () => {
  test("keeps a long result table inside its own scroller with readable columns", () => {
    const view = render(
      <Markdown
        text={[
          "| Round | Result |",
          "| --- | --- |",
          "| 4 (builder + prover) | Security-equivalent across many positions, but a long result must not widen the chat column or crush Round into letters. |",
        ].join("\n")}
      />,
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
    const view = render(
      <Markdown
        text={[
          "| Worker | Task | Status of the work |",
          "| --- | --- | --- |",
          "| c14eb563 | Sol review | reported, archived ✅ |",
          "| bf69ab59 | PR fix agent | reported, archived ✅ |",
        ].join("\n")}
      />,
    )

    const table = view.getByRole("table")
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Worker", "Task", "Status of the work"])
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) =>
          Array.from(row.querySelectorAll("th, td"))
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      ["Worker", "Task", "Status of the work"],
      ["c14eb563", "Sol review", "reported, archived ✅"],
      ["bf69ab59", "PR fix agent", "reported, archived ✅"],
    ])
  })

  test("renders a table whose divider uses short dashes", () => {
    const view = render(
      <Markdown
        text={[
          "| PR | Head | Note |",
          "| -- | :- | -: |",
          "| #3810 | b0393ad | |",
        ].join("\n")}
      />,
    )

    const table = view.getByRole("table")
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) =>
          Array.from(row.querySelectorAll("th, td"))
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      ["PR", "Head", "Note"],
      ["#3810", "b0393ad", ""],
    ])
  })

  test("does not turn ordinary prose containing pipes into a table", () => {
    const view = render(<Markdown text="worker | task | status" />)

    expect(view.queryByRole("table")).toBeNull()
    expect(view.getByText("worker | task | status")).toBeTruthy()
  })

  test("keeps escaped and code-span pipes inside their cells", () => {
    const view = render(
      <Markdown
        text={[
          "| Expression | Meaning |",
          "| :--- | ---: |",
          "| `left | right` | A \\| B |",
        ].join("\n")}
      />,
    )

    const cells = view.getAllByRole("cell")
    expect(cells.map((cell) => cell.textContent)).toEqual(["left | right", "A | B"])
    expect(cells[1]?.className).toContain("text-right")
  })

  test("starts a table after prose without flattening its rows", () => {
    const view = render(
      <Markdown
        text={[
          "Worker accounting:",
          "| Worker | Status |",
          "| --- | --- |",
          "| c14 | done |",
        ].join("\n")}
      />,
    )

    expect(view.getByText("Worker accounting:")).toBeTruthy()
    expect(view.getByRole("table")).toBeTruthy()
  })
})

describe("markdown autolinks", () => {
  const anchors = (view: { container: HTMLElement }): readonly HTMLAnchorElement[] =>
    Array.from(view.container.querySelectorAll("a"))

  test("links a bare address in assistant prose and routes the press to the shell", () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => void opened.push(href) })
    const url =
      "https://linear.app/example-org/issue/EX-5077/an-image-heavy-binder-pdf-trips-the-visual-evidence"
    const view = render(<Markdown text={`The ticket is ${url} and it is open.`} />)

    const link = view.getByRole("link", { name: url })
    expect(link.getAttribute("href")).toBe(url)
    expect(anchors(view)).toHaveLength(1)
    expect(fireEvent.click(link)).toBe(false)
    expect(opened).toEqual([url])
    expect(view.container.textContent).toBe(`The ticket is ${url} and it is open.`)
  })

  test("normalises a mixed-case scheme before the shell sees it", () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => void opened.push(href) })
    const view = render(<Markdown text="Try HTTPS://Tend.dev/Docs now" />)

    expect(fireEvent.click(view.getByRole("link", { name: "HTTPS://Tend.dev/Docs" }))).toBe(false)
    expect(opened).toEqual(["https://tend.dev/Docs"])
  })

  test("keeps queries, fragments, encoding, ports, localhost and IP hosts intact", () => {
    const cases = [
      "https://example.com/search?q=a%20b&n=2#frag",
      "http://localhost:5173/board?id=7",
      "http://127.0.0.1:8080/health",
      "http://[::1]:8080/health",
    ]
    const view = render(<Markdown text={cases.join(" ")} />)

    expect(anchors(view).map((a) => a.textContent)).toEqual(cases)
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/search?q=a%20b&n=2#frag",
      "http://localhost:5173/board?id=7",
      "http://127.0.0.1:8080/health",
      "http://[::1]:8080/health",
    ])
  })

  test("links an internationalized domain", () => {
    const view = render(<Markdown text="See https://例え.テスト/道 for the spec" />)
    const link = view.getByRole("link", { name: "https://例え.テスト/道" })
    expect(link.getAttribute("href")).toContain("xn--")
  })

  test("separates sentence punctuation and enclosing brackets from the destination", () => {
    const view = render(
      <Markdown
        text={[
          "Read https://example.com/a.",
          "then (https://example.com/b),",
          "then [https://example.com/c]",
          "and https://en.wikipedia.org/wiki/Foo_(bar).",
        ].join(" ")}
      />,
    )

    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/a",
      "https://example.com/b",
      "https://example.com/c",
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ])
    expect(view.container.textContent).toContain("https://example.com/a.")
    expect(view.container.textContent).toContain("(https://example.com/b),")
  })

  test("an angle-delimited address keeps punctuation the prose would have taken", () => {
    const view = render(<Markdown text="Fetch <https://example.com/a.> now" />)

    const link = view.getByRole("link", { name: "https://example.com/a." })
    expect(link.getAttribute("href")).toBe("https://example.com/a.")
    expect(view.container.textContent).toBe("Fetch https://example.com/a. now")
  })

  test("links scheme-less web addresses under the default https scheme", () => {
    const view = render(<Markdown text="Try www.example.com or example.com/path today" />)

    expect(anchors(view).map((a) => a.textContent)).toEqual(["www.example.com", "example.com/path"])
    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://www.example.com/",
      "https://example.com/path",
    ])
  })

  test("leaves filenames, versions and email addresses alone", () => {
    const view = render(
      <Markdown text="Edit worker.ts, run deploy.sh at 1.2.3 and write brian@example.com" />,
    )
    expect(anchors(view)).toHaveLength(0)
  })

  test("a host under an unlisted suffix stays literal, never a shorter host", () => {
    const view = render(<Markdown text="Open example.com.ar/status now" />)

    expect(anchors(view)).toHaveLength(0)
    expect(view.container.textContent).toContain("example.com.ar/status")
  })

  test("a sentence's final dot still ends a scheme-less address", () => {
    const view = render(<Markdown text="Visit example.com. Then leave." />)

    expect(view.getByRole("link", { name: "example.com" }).getAttribute("href")).toBe(
      "https://example.com/",
    )
    expect(view.container.textContent).toBe("Visit example.com. Then leave.")
  })

  test("a scheme-less host keeps its port under the default scheme", () => {
    const view = render(<Markdown text="Open example.com:8443/status now" />)

    expect(
      view.getByRole("link", { name: "example.com:8443/status" }).getAttribute("href"),
    ).toBe("https://example.com:8443/status")
  })

  test("an address must start a word, not sit inside one", () => {
    const view = render(<Markdown text="xhttps://bad and https://example.com/good" />)

    expect(anchors(view).map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/good",
    ])
    expect(view.container.textContent).toContain("xhttps://bad")
  })

  test("never autolinks an executable or data scheme", () => {
    const view = render(
      <Markdown
        text={[
          "javascript:alert(1)",
          "<javascript:alert(1)>",
          "data:text/html,hello",
          "vbscript://x.test",
        ].join(" ")}
      />,
    )

    expect(anchors(view)).toHaveLength(0)
    expect(view.container.textContent).toContain("javascript:alert(1)")
  })

  test("an explicit Markdown link keeps one anchor, never a nested one", () => {
    const view = render(
      <Markdown text="[EX-5077](https://linear.app/example-org/issue/EX-5077) is the ticket" />,
    )

    expect(anchors(view)).toHaveLength(1)
    expect(anchors(view)[0]?.textContent).toBe("EX-5077")
    expect(anchors(view)[0]?.querySelector("a")).toBeNull()
    expect(anchors(view)[0]?.getAttribute("href")).toBe(
      "https://linear.app/example-org/issue/EX-5077",
    )
  })

  test("inline and fenced code stay literal", () => {
    const view = render(
      <Markdown
        text={["Use `https://example.com/a` here", "", "```", "https://example.com/b", "```"].join("\n")}
      />,
    )

    expect(anchors(view)).toHaveLength(0)
    expect(view.container.querySelector("code")?.textContent).toBe("https://example.com/a")
  })

  test("links inside bold, italic, headings, lists, quotes and tables", () => {
    const view = render(
      <Markdown
        text={[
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
        ].join("\n")}
      />,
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
    const view = render(<Markdown text="https://example.com/a_b_c and *stress* after" />)

    expect(view.getByRole("link", { name: "https://example.com/a_b_c" }).getAttribute("href")).toBe(
      "https://example.com/a_b_c",
    )
    expect(view.container.querySelector("em")?.textContent).toBe("stress")
  })

  test("routes a bare file URL to the machine that authored it", () => {
    const opened: unknown[] = []
    installMachineFileLinkPort({ open: async (target) => void opened.push(target) })
    const view = render(
      <Markdown
        text="Wrote file:///home/brian/tend/src/worker.ts#L42 just now"
        machine={{ id: "brian@10.0.0.7", sshHost: "dev-brian" }}
      />,
    )

    const link = view.getByRole("link", { name: "file:///home/brian/tend/src/worker.ts#L42" })
    expect(link.hasAttribute("data-file-link")).toBe(true)
    expect(fireEvent.click(link)).toBe(false)
    expect(opened).toEqual([
      {
        machine: "brian@10.0.0.7",
        sshHost: "dev-brian",
        path: "/home/brian/tend/src/worker.ts",
        line: 42,
      },
    ])
  })

  test("a bare file URL without a machine stays plain prose", () => {
    const view = render(<Markdown text="Wrote file:///home/brian/notes.md today" />)
    expect(anchors(view)).toHaveLength(0)
  })

  test("mailto is authored, not autolinked; the authored link still stands", () => {
    const view = render(<Markdown text="mailto:brian@example.com and [mail](mailto:brian@example.com)" />)

    expect(anchors(view)).toHaveLength(1)
    expect(anchors(view)[0]?.getAttribute("href")).toBe("mailto:brian@example.com")
  })

  test("without a shell the browser keeps the navigation", () => {
    installExternalLinkPort()
    const view = render(<Markdown text="See https://example.com/a for more" />)
    expect(fireEvent.click(view.getByRole("link", { name: "https://example.com/a" }))).toBe(true)
  })

  test("a partly streamed address links as far as it has arrived, and grows with it", () => {
    const view = render(<Markdown text="Ticket https://linear.app/get-th" />)
    expect(view.getByRole("link", { name: "https://linear.app/get-th" }).getAttribute("href")).toBe(
      "https://linear.app/get-th",
    )

    view.rerender(<Markdown text="Ticket https://linear.app/example-org/issue/EX-5077 opened" />)
    expect(
      view.getByRole("link", { name: "https://linear.app/example-org/issue/EX-5077" }).getAttribute("href"),
    ).toBe("https://linear.app/example-org/issue/EX-5077")
    expect(anchors(view)).toHaveLength(1)
  })

  test("a scheme with nothing behind it is not yet a link", () => {
    const view = render(<Markdown text="Ticket https:// and https:" />)
    expect(anchors(view)).toHaveLength(0)
  })

  test("long prose keeps its text and only the final address is a link", () => {
    const text = `${"a-b.c_d/e?f=g ".repeat(4000)}https://example.com/end`
    const view = render(<Markdown text={text} />)
    const links = view.getAllByRole("link")
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute("href")).toBe("https://example.com/end")
    expect(view.container.textContent).toBe(text)
  })
})

describe("sessions named in the words", () => {
  const worker: TendBoardSession = boardSession("sess-9d17c32c-a5ff", {
    callsign: "amber-otter",
    displayName: "Rebase #3822",
    terminal: "pi",
  })
  const refsOpening = (opened: Array<[string, string]>) =>
    chatSessionRefsOf(new Map([[worker.id, worker]]), (id, how) => opened.push([id, how]))

  test("a callsign or an id the board knows reads as the session's name and opens it", () => {
    const opened: Array<[string, string]> = []
    const view = render(
      <ChatSessionRefsProvider value={refsOpening(opened)}>
        <Markdown text={"Mail me (sess-9d17c32c-a5ff) or amber-otter when `amber-otter` is green."} />
      </ChatSessionRefsProvider>,
    )
    const chips = view.getAllByRole("button", { name: "Rebase #3822" })
    expect(chips).toHaveLength(3)
    expect(view.container.textContent).not.toContain("sess-9d17c32c-a5ff")
    fireEvent.click(chips[0]!)
    fireEvent.click(chips[1]!, { metaKey: true })
    expect(opened).toEqual([["sess-9d17c32c-a5ff", "beside"], ["sess-9d17c32c-a5ff", "tab"]])
  })

  test("a session called by one word reads as its name where the name stands alone, and not as the plant or inside a longer word", () => {
    const clover: TendBoardSession = boardSession("sess-1b2c3d4e-0001", { callsign: "Clover", displayName: "Retry cap", terminal: "pi" })
    const view = render(
      <ChatSessionRefsProvider value={chatSessionRefsOf(new Map([[clover.id, clover]]), () => {})}>
        <Markdown text="Ask Clover, not Clover-leaf or a field of clover." />
      </ChatSessionRefsProvider>,
    )
    expect(view.getAllByRole("button", { name: "Retry cap" })).toHaveLength(1)
    expect(view.container.textContent).toContain("not Clover-leaf or a field of clover.")
  })

  test("a session called by two words reads as its name, and two names in a row are two sessions", () => {
    const moss: TendBoardSession = boardSession("sess-1b2c3d4e-0002", { callsign: "Moss Tayberry", displayName: "Refund proration", terminal: "pi" })
    const clover: TendBoardSession = boardSession("sess-1b2c3d4e-0001", { callsign: "Clover", displayName: "Retry cap", terminal: "pi" })
    const view = render(
      <ChatSessionRefsProvider value={chatSessionRefsOf(new Map([[moss.id, moss], [clover.id, clover]]), () => {})}>
        <Markdown text="Moss Tayberry answered. Clover Then Clover Moss Tayberry spoke; Moss alone did not." />
      </ChatSessionRefsProvider>,
    )
    expect(view.getAllByRole("button", { name: "Refund proration" })).toHaveLength(2)
    expect(view.getAllByRole("button", { name: "Retry cap" })).toHaveLength(2)
    expect(view.container.textContent).toContain("; Moss alone did not.")
  })

  test("a word pair nobody is called by stays words", () => {
    const view = render(
      <ChatSessionRefsProvider value={refsOpening([])}>
        <Markdown text="a well-known idea from sess-unknown" />
      </ChatSessionRefsProvider>,
    )
    expect(view.queryAllByRole("button")).toHaveLength(0)
    expect(view.container.textContent).toContain("a well-known idea from sess-unknown")
  })
})

describe("copying a code block", () => {
  const heldClipboard = () => {
    const written: string[] = []
    return { written, clipboard: { write: async (text: string | Promise<string>) => { written.push(await text) } } }
  }
  const toasts = () => {
    const said: [string, string][] = []
    return { said, toast: (words: string, tone: "info" | "error") => { said.push([words, tone]) } }
  }

  test("writes exactly the block's text to the person's clipboard and says it copied the language", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <Markdown text={"Paste this:\n\n```sql\nselect id\n  from cases\n where poc = true;\n```\n\nThen run it."} />
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["Copied sql", "info"]]))
    expect(written).toEqual(["select id\n  from cases\n where poc = true;"])
  })

  test("a block with no language says only that it copied", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <Markdown text={"```\nbun test\n```"} />
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["Copied", "info"]]))
    expect(written).toEqual(["bun test"])
  })

  test("says so when the clipboard refuses", async () => {
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={{ write: async () => { throw new Error("NotAllowedError") } }}>
        <ChatToastProvider value={toast}>
          <Markdown text={"```sql\nselect 1;\n```"} />
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["The clipboard refused", "error"]]))
  })

  test("a block cut short in view copies the whole block once the full message is read", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <ChatWholeTextProvider value={async () => ["Before.\n\n```sh\necho one\n```\n\nPaste this:\n\n```sql\nselect id\n  from cases\n where poc = true;\n```"]}>
            <Markdown text={"Paste this:\n\n```sql\nselect id\n  fr"} />
          </ChatWholeTextProvider>
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["Copied sql", "info"]]))
    expect(written).toEqual(["select id\n  from cases\n where poc = true;"])
  })

  test("a closed block in a cut message copies exactly what is shown, never a longer block that starts the same", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    let reads = 0
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <ChatWholeTextProvider value={async () => { reads++; return ["```sql\nselect 1\n```\n\n```sql\nselect 1;\ndrop table cases;\n```"] }}>
            <Markdown text={"```sql\nselect 1\n```\n\n```sql\nselect 1;\ndr"} />
          </ChatWholeTextProvider>
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getAllByRole("button", { name: "Copy" })[0]!)

    await waitFor(() => expect(said).toEqual([["Copied sql", "info"]]))
    expect(written).toEqual(["select 1"])
    expect(reads).toBe(0)
  })

  test("a cut block that more than one whole block could finish is refused, not guessed", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <ChatWholeTextProvider value={async () => ["```sql\nselect id from cases;\n```\n\n```sql\nselect id from users;\n```"]}>
            <Markdown text={"```sql\nselect id"} />
          </ChatWholeTextProvider>
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["The rest of this block could not be read", "error"]]))
    expect(written).toEqual([])
  })

  test("a cut block too large to read here is not copied in part", async () => {
    const { written, clipboard } = heldClipboard()
    const { said, toast } = toasts()
    const view = render(
      <ClipboardContext.Provider value={clipboard}>
        <ChatToastProvider value={toast}>
          <ChatWholeTextProvider value={async () => null}>
            <Markdown text={"```sql\nselect id\n  fr"} />
          </ChatWholeTextProvider>
        </ChatToastProvider>
      </ClipboardContext.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Copy" }))

    await waitFor(() => expect(said).toEqual([["This block is too large to copy here; open the full content", "error"]]))
    expect(written).toEqual([])
  })
})
