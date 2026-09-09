import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { installExternalLinkPort } from "../platform/external-links"
import { installMachineFileLinkPort } from "../platform/machine-file-links"
import { Markdown } from "./chat-markdown"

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

  /* Ledger 299: a local link's position reaches the port too — the shell
     opens the editor at the line rather than the top of the file. */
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

  /* Ledger 297: a file link is the shell's, not the browser's — a glyph and
     the mono fact voice say so, and the web link's accent underline stays. */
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
    expect(file.className).toContain("hover:underline")

    const web = view.getByRole("link", { name: "docs" })
    expect(web.hasAttribute("data-file-link")).toBe(false)
    expect(web.querySelector("svg")).toBeNull()
    expect(web.className).not.toContain("font-mono")
    expect(web.className).toContain("text-accent-text")
  })

  /* Ledger 299: the phone installs no machine-file port; the press is not
     silence — it names the machine the file lives on. */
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
