/**
 * The door to Mermaid, without opening it (BD-53): what refuses before
 * Mermaid runs — ZenUML, a source over the bound — how an error's line
 * and message are read out of what Mermaid throws, which keys a source's
 * own directive may not touch, and that the Mermaid installed is the one
 * the type table was read from: a bump fails here until the table is
 * read again at the new tag.
 */

import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry"
import { MERMAID_HEADER_KEYWORDS } from "../../../boards/src/board-mermaid"
import { diagramThemeOf } from "../../../kit/src/board-diagram-theme"
import {
  diagramErrorOf,
  loadMermaid,
  mermaidRenderer,
  NO_DIAGRAM_TYPE,
  SECURED_KEYS,
  SOURCE_TOO_LONG,
  ZENUML_REFUSAL,
} from "./mermaid-render"

const root = join(import.meta.dir, "../../../..")
const fixtures = join(root, "packages/boards/src/board-mermaid-fixtures")
const theme = diagramThemeOf({}, "light")

/** Read the package Bun actually resolves, including a worktree's parent install. */
const installedMermaidVersion = (): string => {
  let directory = dirname(createRequire(import.meta.url).resolve("mermaid"))
  while (directory !== dirname(directory)) {
    const manifest = join(directory, "package.json")
    if (existsSync(manifest)) {
      const installed = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string; version?: string }
      if (installed.name === "mermaid" && installed.version !== undefined) return installed.version
    }
    directory = dirname(directory)
  }
  throw new Error("The resolved Mermaid package has no manifest.")
}

const deferred = () => {
  let release!: () => void
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { promise, release: () => release() }
}

test("parse and render take the same global-configuration lane in both orders", async () => {
  const module = await loadMermaid()
  const mutable = module as unknown as {
    render(id: string, source: string, element?: Element): Promise<{ svg: string }>
    parse(source: string, options?: unknown): Promise<unknown>
  }
  const originalRender = mutable.render
  const originalParse = mutable.parse
  const svg = (id: string) => `<svg id="${id}" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`
  try {
    const enteredRender = deferred(), heldRender = deferred()
    const events: string[] = []
    mutable.render = async (id) => {
      events.push("render-start")
      enteredRender.release()
      await heldRender.promise
      events.push("render-end")
      return { svg: svg(id) }
    }
    mutable.parse = async () => { events.push("parse-start"); return { diagramType: "info" } }
    const rendering = mermaidRenderer.render("render-first", "info", theme)
    await enteredRender.promise
    const parsing = mermaidRenderer.parse("info")
    try {
      await Promise.resolve()
      expect(events).toEqual(["render-start"])
    } finally {
      heldRender.release()
      await Promise.all([rendering, parsing])
    }
    expect(events).toEqual(["render-start", "render-end", "parse-start"])

    const enteredParse = deferred(), heldParse = deferred()
    events.length = 0
    mutable.parse = async () => {
      events.push("parse-start")
      enteredParse.release()
      await heldParse.promise
      events.push("parse-end")
      return { diagramType: "info" }
    }
    mutable.render = async (id) => { events.push("render-start"); return { svg: svg(id) } }
    const parsingFirst = mermaidRenderer.parse("info")
    await enteredParse.promise
    const renderingSecond = mermaidRenderer.render("render-second", "info", theme)
    try {
      await Promise.resolve()
      expect(events).toEqual(["parse-start"])
    } finally {
      heldParse.release()
      await Promise.all([parsingFirst, renderingSecond])
    }
    expect(events).toEqual(["parse-start", "parse-end", "render-start"])
  } finally {
    mutable.render = originalRender
    mutable.parse = originalParse
  }
})

describe("the Mermaid the board carries", () => {
  test("is the one the type table was read from, pinned exactly, and the table has every row it says", () => {
    const pinned = JSON.parse(readFileSync(join(fixtures, "version.json"), "utf8")) as { mermaid: string; rows: number }
    const declared = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies: Record<string, string> }
    expect(installedMermaidVersion()).toBe(pinned.mermaid)
    expect(declared.dependencies.mermaid).toBe(pinned.mermaid)
    const rows = JSON.parse(readFileSync(join(fixtures, "types.json"), "utf8")) as { keyword: string }[]
    expect(rows).toHaveLength(pinned.rows)
    for (const row of rows) expect(MERMAID_HEADER_KEYWORDS, row.keyword).toContain(row.keyword)
  })

  test("ZenUML is refused in Brian's words before Mermaid runs, and so is a source over the bound", async () => {
    expect(await mermaidRenderer.render("id", "zenuml\n  A->B: hi\n", theme)).toEqual({ error: { message: ZENUML_REFUSAL } })
    expect(await mermaidRenderer.parse("%% a comment\nzenuml\n")).toEqual({ message: ZENUML_REFUSAL })
    const long = `pie\n${"%% x\n".repeat(BOARD_MAX_MERMAID_CHARS / 5)}`
    expect(long.length).toBeGreaterThan(BOARD_MAX_MERMAID_CHARS)
    expect(await mermaidRenderer.render("id", long, theme)).toEqual({ error: { message: SOURCE_TOO_LONG } })
    expect(SOURCE_TOO_LONG).toBe("The source is over 50,000 characters")
    expect(ZENUML_REFUSAL).toBe("ZenUML is not supported on the board")
  })

  test("a directive in the source may not reset the look, the theme, the security, or write a stylesheet into the drawing", () => {
    for (const key of ["securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "theme", "themeVariables", "themeCSS", "darkMode", "look", "fontFamily", "htmlLabels", "deterministicIds"]) {
      expect(SECURED_KEYS).toContain(key)
    }
  })
})

describe("an error read out of what Mermaid throws", () => {
  test("a jison error carries its line in hash.loc, or hash.line from zero", () => {
    const jison = Object.assign(new Error("Parse error on line 3:\n...B: hi\n-----^\nExpecting 'NEWLINE', got 'TXT'"), {
      hash: { line: 2, loc: { first_line: 3 } },
    })
    expect(diagramErrorOf(jison)).toEqual({ line: 3, message: "Expecting 'NEWLINE', got 'TXT'" })
    expect(diagramErrorOf(Object.assign(new Error("bad"), { hash: { line: 4 } }))).toEqual({ line: 5, message: "bad" })
  })

  test("a langium error carries its line on the first lexer or parser error", () => {
    const lexed = Object.assign(new Error("Parsing failed: Lexer error on line 2, column 3: unexpected character"), {
      result: { lexerErrors: [{ line: 2 }], parserErrors: [] },
    })
    expect(diagramErrorOf(lexed)).toEqual({ line: 2, message: "unexpected character" })
    const parsed = Object.assign(new Error("Parsing failed:  Parse error on line 7, column 1: Expecting token of type 'NEWLINE'"), {
      result: { lexerErrors: [], parserErrors: [{ token: { startLine: 7 } }] },
    })
    expect(diagramErrorOf(parsed)).toEqual({ line: 7, message: "Expecting token of type 'NEWLINE'" })
  })

  test("no diagram type is one short sentence, and an error with no line has none", () => {
    expect(diagramErrorOf(new Error("No diagram type detected matching given configuration for text: notADiagram\n  A->B"))).toEqual({
      message: NO_DIAGRAM_TYPE,
    })
    expect(diagramErrorOf("a string")).toEqual({ message: "a string" })
    expect(diagramErrorOf(undefined)).toEqual({ message: "Mermaid refused the source" })
    expect(diagramErrorOf(new Error(""))).toEqual({ message: "Mermaid refused the source" })
  })
})
