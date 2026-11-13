import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rmSync as removeTemporaryDirectory } from "node:fs"

const createdTemporaryDirectories: string[] = []
const mkdtempSync = (prefix: string): string => {
  const directory = createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync as createTemporaryDirectory, readdirSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { compile } from "tailwindcss"

import { MAXIMUM_STATION_VIEW_BYTES } from "../../../../packages/protocol/src/station-view-surface"
import { compareSpecificity, rulesOf, selectorsOf, specificityOf, type Specificity } from "./css-specificity"
import { buildStationViewModule } from "./station-view"
import { NOT_SAMPLED } from "../runtime/cpu-sample"
import { UNWATCHED, watchMainThread, type MainThreadWatch } from "../runtime/main-thread-watch"
import {
  buildStationViewStyles,
  carriesDeclarationDelimiter,
  openStationViewSheets,
  openViewSheets,
  stationViewStylesSnippet,
  scanStyleCandidates,
  type StyleCandidateFile,
  tailwindCandidatesFrom,
  viewSheetFault,
  withoutRootTokens,
} from "./station-view-styles"

const buildFailure = async (build: Promise<unknown>): Promise<string | null> =>
  build.then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

const writeStyleFixture = () => {
  const root = mkdtempSync(join(tmpdir(), "tend-view-styles-"))
  const stationDirectory = join(root, "stations", "demo")
  const sharedUiDirectory = join(root, "ui")
  mkdirSync(stationDirectory, { recursive: true })
  mkdirSync(sharedUiDirectory, { recursive: true })
  writeFileSync(
    join(stationDirectory, "tend.view.tsx"),
    `export default () => <section className="mt-7">Demo</section>`,
  )
  writeFileSync(
    join(sharedUiDirectory, "status.tsx"),
    `export const Status = () => <p className="bg-paper type-stamp">Ready</p>`,
  )
  return {
    stationDirectory,
    viewPath: join(stationDirectory, "tend.view.tsx"),
  }
}

describe("a view's sheet never redefines the app's tokens (ledger 188)", () => {
  test("every :root / :host rule is dropped, inside a layer too; the base layer and the faces with them; the utilities stay", () => {
    const css = [
      "@layer theme{:root,:host{--color-paper:#fff;--color-red:#c2453a}}",
      "@layer base{:root{color-scheme:light}*{box-sizing:border-box}}",
      ":root[data-appearance=dark]{--color-paper:#000}",
      "@font-face{font-family:Geist;src:url(a.woff2)}",
      "@media (prefers-reduced-motion){.a{transition:none}}",
      ".mt-7{margin-top:1.75rem}",
    ].join("\n")
    const kept = withoutRootTokens(css)
    expect(kept).not.toMatch(/:root|:host/)
    expect(kept).not.toContain("box-sizing")
    expect(kept).not.toContain("@font-face")
    expect(kept).toContain("@media (prefers-reduced-motion){.a{transition:none}}")
    expect(kept).toContain(".mt-7{margin-top:1.75rem}")
  })

  test("a brace inside a string or a comment does not fool the walk", () => {
    const css = '.a::before{content:"{"}/* } */:root{--color-paper:#fff}.b{color:red}'
    const kept = withoutRootTokens(css)
    expect(kept).toContain('.a::before{content:"{"}')
    expect(kept).not.toContain(":root")
    expect(kept).toContain(".b{color:red}")
  })

  test("a compiled sheet carries the utilities and no token block", async () => {
    const { stationDirectory } = writeStyleFixture()
    const { css } = await buildStationViewStyles(stationDirectory, new Set())
    expect(css).toContain("mt-7")
    expect(css).not.toMatch(/:root|:host/)
  })
})

describe("station-authored view styles", () => {
  test("scans source files in relative-path order while excluding hidden dependency trees", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    for (const directory of ["z", ".tend-ui", ".hidden", "node_modules/pkg"]) {
      mkdirSync(join(root, directory), { recursive: true })
    }
    writeFileSync(join(root, "z", "later.ts"), `"mt-9"`)
    writeFileSync(join(root, ".tend-ui", "carried.tsx"), `"mt-8"`)
    writeFileSync(join(root, ".hidden", "ignored.ts"), `"mt-96"`)
    writeFileSync(join(root, "node_modules", "pkg", "ignored.js"), `"mt-96"`)
    writeFileSync(join(root, "ignored.css"), `.ignored {}`)

    const files = await scanStyleCandidates([root], () => true)

    expect(files.map((file) => file.relativePath)).toEqual([
      ".tend-ui/carried.tsx",
      "z/later.ts",
    ])
  })

  test("scans a symlinked station directory at its logical relative path", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const stationsDirectory = join(root, "stations")
    const linkedTarget = join(root, "elsewhere", "linked-station")
    mkdirSync(join(stationsDirectory, "plain-station"), { recursive: true })
    mkdirSync(linkedTarget, { recursive: true })
    writeFileSync(
      join(stationsDirectory, "plain-station", "tend.view.tsx"),
      `"mt-7"`,
    )
    writeFileSync(join(linkedTarget, "tend.view.tsx"), `"mt-8"`)
    symlinkSync(linkedTarget, join(stationsDirectory, "linked-station"))

    const files = await scanStyleCandidates([stationsDirectory], () => true)

    expect(files.map((file) => file.relativePath)).toEqual([
      "linked-station/tend.view.tsx",
      "plain-station/tend.view.tsx",
    ])
    expect(files[0]?.path).toBe(
      join(stationsDirectory, "linked-station", "tend.view.tsx"),
    )
  })

  test("scans a symlinked candidate file", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const targetRoot = mkdtempSync(join(tmpdir(), "tend-style-target-"))
    const target = join(targetRoot, "candidate.tsx")
    writeFileSync(target, `"mt-8"`)
    symlinkSync(target, join(root, "linked.tsx"))

    const files = await scanStyleCandidates([root], () => true)

    expect(files.map((file) => file.relativePath)).toEqual(["linked.tsx"])
  })

  test("skips dangling symlinks", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    writeFileSync(join(root, "candidate.tsx"), `"mt-8"`)
    symlinkSync(join(root, "missing.tsx"), join(root, "dangling.tsx"))

    const files = await scanStyleCandidates([root], () => true)

    expect(files.map((file) => file.relativePath)).toEqual(["candidate.tsx"])
  })

  test("terminates a symlink cycle without collecting files twice", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const directory = join(root, "station")
    mkdirSync(directory)
    writeFileSync(join(directory, "tend.view.tsx"), `"mt-8"`)
    symlinkSync(".", join(directory, "self"))

    const files = await scanStyleCandidates([root], () => true)

    expect(files.map((file) => file.relativePath)).toEqual([
      "station/tend.view.tsx",
    ])
  })

  test("generates used utilities from the view and shared components against Tend tokens", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()

    const bundle = await buildStationViewModule(viewPath)

    expect(bundle).toContain(".mt-7")
    expect(bundle).toContain(".bg-paper")
    expect(bundle).toContain("var(--color-paper)")
    expect(bundle).toContain(".type-stamp")
    expect(bundle).toContain("letter-spacing: 0.13em")
    expect(bundle).toContain("text-transform: uppercase")
    expect(bundle).not.toContain(".mt-96")
  })

  test("a bracketed token carrying a brace never reaches the sheet: the rules after it stand (the Worker desk's @container rules)", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    writeFileSync(
      join(stationDirectory, "tend.view.test.tsx"),
      `const claims = [aClaim("x", { originSessionId: b.id, sessionId: a.id }), aClaim("y", { originSessionId: a.id, sessionId: b.id })]`,
    )
    writeFileSync(
      join(stationDirectory, "tend.view.tsx"),
      `export default () => <section className="@container flex flex-col @min-[1000px]:flex-row [color:red] [--bad:'ok';color:red] [--bad-brace:'ok'{] [--bad-function:other(x;y)] [--bad-url:url(x);color:red]">Demo</section>`,
    )

    const { css } = await buildStationViewStyles(stationDirectory, new Set())

    expect(css).not.toContain("aClaim")
    expect(css).not.toContain("--bad")
    expect(css).toContain("@container (width >= 1000px)")
    expect(css).toContain("flex-direction: row")
    expect(css).toContain("color: red")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("a class written INSIDE an array literal, a generic or an index expression reaches the sheet: ordinary code no longer swallows the classes under it", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    writeFileSync(
      viewPath,
      [
        `type Region = { key: string; node: unknown }`,
        `const regions: readonly Region[] = [`,
        `  { key: "files", node: <div className="@container/files flex flex-col @min-[480px]/files:flex-row">tree</div> },`,
        `  { key: "board", node: <div className="@min-[760px]/files:w-[220px] @max-[1000px]/desk:max-h-[30dvh]">board</div> },`,
        `]`,
        `const first = regions[0]!.key`,
        `export default () => <section className="@container/desk flex">{first}</section>`,
      ].join("\n"),
    )

    const { css } = await buildStationViewStyles(stationDirectory, new Set())

    expect(css).toContain("container-name: desk")
    expect(css).toContain("container-name: files")
    expect(css).toContain("flex-direction: row")
    expect(css).toContain("220px")
    expect(css).toContain("30dvh")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("a bracketed token whose property part is no CSS name never reaches the sheet: a quote before its first colon compiled to a declaration cut mid-string", async () => {
    const { stationDirectory } = writeStyleFixture()
    writeFileSync(
      join(stationDirectory, "undo.test.ts"),
      `const recut = { blocks: [moved(WIRE, "14:00", "14:30"), moved(LOOP, "15:00", "17:00")] }`,
    )

    const { css } = await buildStationViewStyles(stationDirectory, new Set())

    expect(css).not.toContain("moved(")
    expect(css).toContain("margin-top")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("quoted punctuation remains valid content in arbitrary utilities", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    const classes = String.raw`before:content-[';'] after:content-['{'] [--closing:'}'] [--double:";{}"] [--quote:'\';'] [--escaped:\{]`
    writeFileSync(viewPath, "const classes = String.raw`" + classes + "`; export default () => <section className={classes}>Demo</section>")

    const { css } = await buildStationViewStyles(stationDirectory, new Set())

    expect(css).toContain("--tw-content: ';'")
    expect(css).toContain("--tw-content: '{'")
    expect(css).toContain("--closing: '}'")
    expect(css).toContain('--double: ";{}"')
    expect(css).toContain(String.raw`--quote: '\';'`)
    expect(css).toContain(String.raw`--escaped: \{`)
    expect(viewSheetFault(css)).toBeNull()
  })

  test("a semicolon in an unquoted data URL remains part of its utility", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    writeFileSync(viewPath, `export default () => <section className="bg-[url(data:image/png;base64,iVBORw0KGgo=)]">Demo</section>`)

    const { css } = await buildStationViewStyles(stationDirectory, new Set())

    expect(css).toContain("background-image: url(data:image/png;base64,iVBORw0KGgo=)")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("the sheet reader refuses unbalanced braces (a sheet Chromium would cut short)", () => {
    expect(viewSheetFault("@layer utilities {\n  .a {\n    x: {;\n  }\n}")).toMatch(/unbalanced/)
  })

  test("reuses a stylesheet when the scanned content fingerprint is unchanged", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    writeFileSync(
      viewPath,
      `export default () => <section className="mt-11">Cached</section>`,
    )
    let compileCalls = 0
    const countingCompile: typeof compile = (...arguments_) => {
      compileCalls += 1
      return compile(...arguments_)
    }

    const sheets = openViewSheets({ directory: undefined, mainThread: UNWATCHED, compileStyles: countingCompile })
    const first = await buildStationViewStyles(stationDirectory, new Set(), sheets)
    const second = await buildStationViewStyles(stationDirectory, new Set(), sheets)

    expect(second).toEqual(first)
    expect(compileCalls).toBe(1)
  })

  test("changes the fingerprint and utilities when scanned source changes", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    const first = await buildStationViewStyles(stationDirectory, new Set())

    writeFileSync(
      viewPath,
      `export default () => <section className="mt-8">Changed</section>`,
    )
    const second = await buildStationViewStyles(stationDirectory, new Set())

    expect(second.hash).not.toBe(first.hash)
    expect(second.css).toContain(".mt-8")
    expect(second.css).not.toContain(".mt-7")
  })

  test("includes and invalidates styles from a symlinked station directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-view-styles-"))
    const stationsDirectory = join(root, "stations")
    const linkedTarget = join(root, "elsewhere", "linked-station")
    const stationDirectory = join(stationsDirectory, "linked-station")
    mkdirSync(linkedTarget, { recursive: true })
    mkdirSync(stationsDirectory, { recursive: true })
    symlinkSync(linkedTarget, stationDirectory)
    const viewPath = join(linkedTarget, "tend.view.tsx")
    writeFileSync(
      viewPath,
      `export default () => <section className="mt-12">Linked</section>`,
    )

    const first = await buildStationViewStyles(stationDirectory, new Set())

    writeFileSync(
      viewPath,
      `export default () => <section className="mt-13">Changed</section>`,
    )
    const second = await buildStationViewStyles(stationDirectory, new Set())

    expect(first.css).toContain(".mt-12")
    expect(second.hash).not.toBe(first.hash)
    expect(second.css).toContain(".mt-13")
    expect(second.css).not.toContain(".mt-12")
  })

  test("adopts each fingerprint once through its global symbol guard", () => {
    const firstHash = "first-style-hash"
    const secondHash = "second-style-hash"
    const firstKey = Symbol.for(`tend.view.styles.${firstHash}`)
    const secondKey = Symbol.for(`tend.view.styles.${secondHash}`)
    const originalDocument = Reflect.get(globalThis, "document")
    const originalStyleSheet = Reflect.get(globalThis, "CSSStyleSheet")
    const hadDocument = Reflect.has(globalThis, "document")
    const hadStyleSheet = Reflect.has(globalThis, "CSSStyleSheet")
    const recordingDocument: { adoptedStyleSheets: Array<{ css: string }> } = {
      adoptedStyleSheets: [],
    }
    class RecordingStyleSheet {
      css = ""
      replaceSync(css: string) {
        this.css = css
      }
    }
    Reflect.set(globalThis, "document", recordingDocument)
    Reflect.set(globalThis, "CSSStyleSheet", RecordingStyleSheet)
    Reflect.deleteProperty(globalThis, firstKey)
    Reflect.deleteProperty(globalThis, secondKey)

    try {
      Function(stationViewStylesSnippet(".first {}", firstHash))()
      Function(stationViewStylesSnippet(".first {}", firstHash))()
      Function(stationViewStylesSnippet(".second {}", secondHash))()

      expect(
        recordingDocument.adoptedStyleSheets.map((sheet) => sheet.css),
      ).toEqual([".first {}", ".second {}"])
      expect(Reflect.get(globalThis, firstKey)).toBe(true)
      expect(Reflect.get(globalThis, secondKey)).toBe(true)
    } finally {
      Reflect.deleteProperty(globalThis, firstKey)
      Reflect.deleteProperty(globalThis, secondKey)
      if (hadDocument) Reflect.set(globalThis, "document", originalDocument)
      else Reflect.deleteProperty(globalThis, "document")
      if (hadStyleSheet) {
        Reflect.set(globalThis, "CSSStyleSheet", originalStyleSheet)
      } else {
        Reflect.deleteProperty(globalThis, "CSSStyleSheet")
      }
    }
  })

  test("applies the socket size limit after embedding the stylesheet", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    const filler = "x".repeat(MAXIMUM_STATION_VIEW_BYTES - 400)
    writeFileSync(
      viewPath,
      [
        `const classes = "mt-7 bg-paper type-stamp"`,
        `export default ${JSON.stringify(filler)}`,
      ].join("\n"),
    )
    const javascriptOnly = await Bun.build({
      entrypoints: [viewPath],
      format: "esm",
      packages: "bundle",
      splitting: false,
      sourcemap: "none",
      target: "browser",
    })
    const javascriptBytes = new TextEncoder().encode(
      await javascriptOnly.outputs[0]!.text(),
    ).byteLength

    expect(javascriptBytes).toBeLessThan(MAXIMUM_STATION_VIEW_BYTES)
    await expect(buildStationViewModule(viewPath)).rejects.toThrow(
      new RegExp(
        `station view is \\d+ bytes built, and at most ${MAXIMUM_STATION_VIEW_BYTES} cross the daemon socket`,
      ),
    )
  })
})

describe("a rule that mentions :root without addressing it survives the token strip (ledger 241)", () => {
  test("the touch variant's :is(:root[data-phone] *, :root[data-tablet] *) stays; the dark token block goes", () => {
    const css = [
      ".touch\\:h-11:is(:root[data-phone] *, :root[data-tablet] *){height:44px}",
      ':root[data-appearance="dark"]{--color-paper:#111}',
      ":root, :host{--color-paper:#fff}",
      ".a :root{color:red}",
    ].join("")
    expect(withoutRootTokens(css)).toBe(".touch\\:h-11:is(:root[data-phone] *, :root[data-tablet] *){height:44px}.a :root{color:red}")
  })
})

describe("the view-sheet contract (ledger 241): a view's sheet cannot beat the shell's width variants", () => {
  const MARK = /\[data-(phone|tablet)\]/
  const VARIANT_WEIGHT: Specificity = [0, 3, 0]

  test("the width variants weigh (0,3,0) through :is(); a view's own rules stay at or under (0,2,0); nothing is !important", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-view-contract-"))
    const stationDirectory = join(root, "stations", "demo")
    mkdirSync(stationDirectory, { recursive: true })
    writeFileSync(
      join(stationDirectory, "tend.view.tsx"),
      `export default () => (
  <section className="hidden phone:inline tablet:flex touch:h-11 hover:bg-hover group-hover:flex data-[open]:hidden aria-[current=page]:bg-selected [&_.xterm]:h-full @max-[320px]:hidden focus-visible:ring-2 disabled:opacity-40 [.board-scroll--focus_&]:hidden">
    Demo
  </section>
)
`,
    )
    const { css } = await buildStationViewStyles(stationDirectory, new Set())
    const rules = rulesOf(css)
    expect(rules.length).toBeGreaterThan(5)
    expect(rules.filter((rule) => rule.layer === null)).toEqual([])
    expect(new Set(rules.map((rule) => rule.layer))).toEqual(new Set(["utilities", "properties"]))
    const selectors = rules.map((rule) => rule.selector)
    const variants = selectors.filter((selector) => MARK.test(selector))
    expect(variants.length).toBeGreaterThanOrEqual(3)
    for (const selector of variants) {
      expect(selector).toContain(":is(")
      expect(selector).not.toContain(":where(")
      expect(specificityOf(selector)).toEqual(VARIANT_WEIGHT)
    }
    const heaviest = selectors
      .filter((selector) => !MARK.test(selector))
      .map((selector) => [selector, specificityOf(selector)] as const)
      .filter(([, weight]) => compareSpecificity(weight, VARIANT_WEIGHT) >= 0)
    expect(heaviest).toEqual([])
    expect(css).not.toContain("!important")
  })

  test("the specificity reader weighs what the cascade weighs", () => {
    expect(specificityOf(".hidden")).toEqual([0, 1, 0])
    expect(specificityOf(".phone\\:inline:is(:root[data-phone] *)")).toEqual([0, 3, 0])
    expect(specificityOf(".x:where(:root[data-phone] *)")).toEqual([0, 1, 0])
    expect(specificityOf(".hover\\:bg-hover:hover")).toEqual([0, 2, 0])
    expect(specificityOf(".group-hover\\:flex:is(:where(.group):hover *)")).toEqual([0, 2, 0])
    expect(specificityOf(".a::before, #b")).toEqual([1, 0, 0])
    expect(specificityOf(".board-scroll--focus .x")).toEqual([0, 2, 0])
    expect(selectorsOf("@layer utilities{.a{color:red}@media (min-width:1px){.b:hover{x:y}}}@keyframes k{from{a:b}}/* .c{} */ .d{}")).toEqual([".a", ".b:hover", ".d"])
    expect(rulesOf("@layer utilities{.a{color:red}@media (min-width:1px){.b:hover{x:y}}}.d{}").map((rule) => rule.layer)).toEqual(["utilities", "utilities", null])
  })
})

describe("the compiler keeps the contract (ledger 273): a faulty sheet never ships", () => {
  const viewWith = (className: string) => {
    const root = mkdtempSync(join(tmpdir(), "tend-view-fault-"))
    const stationDirectory = join(root, "stations", "demo")
    mkdirSync(stationDirectory, { recursive: true })
    writeFileSync(join(stationDirectory, "tend.view.tsx"), `export default () => <section className="${className}">Demo</section>`)
    return stationDirectory
  }

  test("`!hidden` (an !important utility) is refused with the reason and the file it was read out of", async () => {
    const failure = await buildFailure(buildStationViewStyles(viewWith("!hidden"), new Set()))
    expect(failure).toMatch(/^the view's sheet carries !important/)
    expect(failure).toContain("from `!hidden` in demo/tend.view.tsx")
  })

  test("a rule at or above (0,3,0) without the width mark is refused", async () => {
    await expect(buildStationViewStyles(viewWith("[&.a.b.c]:flex"), new Set())).rejects.toThrow(/at or above the shell's width variants/)
  })

  test("an escaped quote in a class name does not defeat the token strip: the :root block leaves, the rule stays", async () => {
    const { css } = await buildStationViewStyles(viewWith('[&_[data-x=\\"a\\"]]:hidden mt-7'), new Set())
    expect(css).not.toMatch(/(^|[\s,{])(:root|:host)\b(?![^{]*\*)/)
    expect(viewSheetFault(css)).toBeNull()
    expect(css).toContain("data-x")
    expect(css).toContain(".mt-7")
  })

  test("the reader names an unlayered rule and a token block", () => {
    expect(viewSheetFault("@layer utilities{.a{color:red}}.b{color:blue}")).toMatch(/unlayered rule `\.b`/)
    expect(viewSheetFault("@layer utilities{.a{color:red}:root{--x:1}}")).toMatch(/token block/)
    expect(viewSheetFault("@layer utilities{.a{color:red}.x:is(:root[data-phone] *){display:none}}")).toBeNull()
  })
})

describe("a station's sheet is that station's own (ledger 288)", () => {
  const writeStationsRoot = () => {
    const root = mkdtempSync(join(tmpdir(), "tend-view-scope-"))
    const stationsRoot = join(root, "stations")
    for (const directory of ["alpha", "beta", "lib"]) {
      mkdirSync(join(stationsRoot, directory), { recursive: true })
    }
    mkdirSync(join(root, "ui"), { recursive: true })
    writeFileSync(join(stationsRoot, "lib", "rows.ts"), `export const row = "mt-9"`)
    writeFileSync(
      join(root, "ui", "status.tsx"),
      `export const Status = () => <p className="bg-paper">Ready</p>`,
    )
    return {
      alpha: join(stationsRoot, "alpha"),
      beta: join(stationsRoot, "beta"),
    }
  }

  test("it carries its own classes, the shared lib/ and the authored ui/ — never another station's", async () => {
    const { alpha, beta } = writeStationsRoot()
    writeFileSync(
      join(alpha, "tend.view.tsx"),
      `export default () => <section className="mt-7">Alpha</section>`,
    )
    writeFileSync(
      join(beta, "tend.view.tsx"),
      `export default () => <section className="mt-8">Beta</section>`,
    )

    const { css } = await buildStationViewStyles(alpha, new Set())

    expect(css).toContain(".mt-7")
    expect(css).toContain(".mt-9")
    expect(css).toContain(".bg-paper")
    expect(css).not.toContain(".mt-8")
  })

  test("a dead class in one station fails that station's build alone, naming the file; its neighbour builds clean", async () => {
    const { alpha, beta } = writeStationsRoot()
    writeFileSync(
      join(alpha, "tend.view.tsx"),
      String.raw`export default () => <section className="[&_.group-hover\\:flex]:flex">Alpha</section>`,
    )
    writeFileSync(
      join(beta, "tend.view.tsx"),
      `export default () => <section className="mt-8">Beta</section>`,
    )

    const failure = await buildFailure(
      buildStationViewModule(join(alpha, "tend.view.tsx")),
    )
    const neighbour = await buildStationViewModule(join(beta, "tend.view.tsx"))

    expect(failure).toContain("alpha/tend.view.tsx")
    expect(neighbour).toContain(".mt-8")
  })

  test("each station keeps its own sheet: a neighbour's build does not evict it", async () => {
    const { alpha, beta } = writeStationsRoot()
    writeFileSync(
      join(alpha, "tend.view.tsx"),
      `export default () => <section className="mt-14">Alpha</section>`,
    )
    writeFileSync(
      join(beta, "tend.view.tsx"),
      `export default () => <section className="mt-15">Beta</section>`,
    )
    let compileCalls = 0
    const countingCompile: typeof compile = (...arguments_) => {
      compileCalls += 1
      return compile(...arguments_)
    }

    const sheets = openViewSheets({ directory: undefined, mainThread: UNWATCHED, compileStyles: countingCompile })
    await buildStationViewStyles(alpha, new Set(), sheets)
    await buildStationViewStyles(beta, new Set(), sheets)
    await buildStationViewStyles(alpha, new Set(), sheets)

    expect(compileCalls).toBe(2)
  })
})

describe("no station source carries a class escaped twice (ledger 287)", () => {
  const repositoryRoot = resolve(import.meta.dir, "..", "..", "..", "..")

  test("every .tsx under examples/stations and packages/kit/src is free of a doubly-escaped class", async () => {
    const sources: StyleCandidateFile[] = []
    for (const pattern of [
      "examples/stations/**/*.tsx",
      "packages/kit/src/**/*.tsx",
    ]) {
      for await (const relativePath of new Bun.Glob(pattern).scan({
        cwd: repositoryRoot,
      })) {
        const path = join(repositoryRoot, relativePath)
        sources.push({
          content: await Bun.file(path).text(),
          extension: "tsx",
          path,
          relativePath,
        })
      }
    }
    expect(sources.length).toBeGreaterThan(20)

    const escapedTwice = [...tailwindCandidatesFrom(sources)]
      .filter(([candidate]) => /[A-Za-z0-9\]_-]\\\\:/.test(candidate))
      .map(([candidate, file]) => `${file.relativePath}: ${candidate}`)

    expect(escapedTwice).toEqual([])
  })

  test("the compiler refuses such a class, naming the class and the file", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    writeFileSync(
      viewPath,
      String.raw`export default () => <section className="[&_.group-hover\\:flex]:flex">Demo</section>`,
    )

    const failure = await buildFailure(buildStationViewStyles(stationDirectory, new Set()))

    expect(failure).toContain("a class name ending in a backslash before `:`")
    expect(failure).toContain(
      "from `[&_.group-hover\\\\:flex]:flex` in demo/tend.view.tsx",
    )
  })
})

removeTemporaryDirectoriesAfterAll(() => {
  for (const directory of createdTemporaryDirectories.splice(0)) removeTemporaryDirectory(directory, { recursive: true, force: true })
})

const referenceCarriesDeclarationDelimiter = (token: string): boolean => {
  let quote: string | null = null
  let inUrl = false
  for (let index = 0; index < token.length; index += 1) {
    const character = token[index]
    if (character === "\\") {
      index += 1
    } else if (quote !== null) {
      if (character === quote) quote = null
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (character === "(" && /(?:^|[^\w-])url$/i.test(token.slice(0, index))) {
      inUrl = true
    } else if (character === ")") {
      inUrl = false
    } else if (character === "{" || character === "}" || (character === ";" && !inUrl)) {
      return true
    }
  }
  return false
}

const referenceCandidatesFrom = (files: readonly StyleCandidateFile[]): ReadonlyMap<string, StyleCandidateFile> => {
  const candidates = new Map<string, StyleCandidateFile>()
  for (const file of files) {
    let token = ""
    let brackets = 0
    const flush = () => {
      if (token.length > 0 && !referenceCarriesDeclarationDelimiter(token) && !/^\[[^:\]]*["'][^:\]]*:/.test(token) && !candidates.has(token)) {
        candidates.set(token, file)
      }
      token = ""
    }
    for (const character of file.content) {
      if (character === "\n") {
        flush()
        brackets = 0
        continue
      }
      if (character === "[") brackets += 1
      if (character === "]" && brackets > 0) brackets -= 1
      if (brackets === 0 && (character === '"' || character === "'" || character === "`" || /\s/.test(character))) flush()
      else token += character
    }
    flush()
  }
  return new Map([...candidates].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)))
}

const repositoryRootOfTests = resolve(import.meta.dir, "..", "..", "..", "..")

const repositorySources = async (pattern: string): Promise<StyleCandidateFile[]> => {
  const sources: StyleCandidateFile[] = []
  for await (const relativePath of new Bun.Glob(pattern).scan({ cwd: repositoryRootOfTests })) {
    const path = join(repositoryRootOfTests, relativePath)
    sources.push({ content: await Bun.file(path).text(), extension: "tsx", path, relativePath })
  }
  return sources.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1))
}

describe("the candidate scan is linear in its input (R-624)", () => {
  test("carriesDeclarationDelimiter answers as before on url, quote, escape and brace cases", () => {
    const cases = [
      "[--bad:'ok';color:red]", "[--bad-brace:'ok'{]", "[--bad-function:other(x;y)]", "[--bad-url:url(x);color:red]",
      "bg-[url(data:image/png;base64,iVBORw0KGgo=)]", "bg-[URL(a;b)]", "bg-[-url(a;b)]", "bg-[myurl(a;b)]", "bg-[_url(a;b)]",
      "url(a;b)", "rl(a;b)", "[x:url(a);b]", "[x:url(a;b)]", "[x:url\\(a;b)]", "[x:\\url(a;b)]", "[a:'{']", "[a:\\{]",
      "[a:url('x;y');z]", "[a:url(\"x\";y)]", "[a:.url(x;y)]", "[a:url(url(x;y)]", "mt-7", "", ";", "{", "u(;", "[--a:Url(b;c)]",
    ]
    expect(cases.map(carriesDeclarationDelimiter)).toEqual(cases.map(referenceCarriesDeclarationDelimiter))
  })

  test("carriesDeclarationDelimiter matches the old answer on every token of the station sources", async () => {
    const sources = await repositorySources("examples/stations/**/*.tsx")
    const tokens = new Set(sources.flatMap((source) => source.content.split(/[\s"'`]+/)))
    const differing = [...tokens].filter((token) => carriesDeclarationDelimiter(token) !== referenceCarriesDeclarationDelimiter(token))
    expect(tokens.size).toBeGreaterThan(1_000)
    expect(differing).toEqual([])
  })

  test("a 20,000-character token full of '(' costs about ten times a 2,000-character one, not a hundred", () => {
    const tokenOf = (length: number): string => "[x:" + "url(a(".repeat(Math.ceil(length / 6)).slice(0, length - 4) + "]"
    const timed = (token: string): number => {
      const startedAt = performance.now()
      for (let round = 0; round < 5; round += 1) carriesDeclarationDelimiter(token)
      return performance.now() - startedAt
    }
    timed(tokenOf(2_000))
    const short = timed(tokenOf(2_000))
    const long = timed(tokenOf(20_000))
    expect(long).toBeLessThan(Math.max(short, 0.5) * 30)
  })

  test("tailwindCandidatesFrom gives the old candidates, from the same files, for the station and kit sources", async () => {
    const sources = [
      ...await repositorySources("examples/stations/**/*.tsx"),
      ...await repositorySources("packages/kit/src/**/*.tsx"),
    ]
    const now = [...tailwindCandidatesFrom(sources)].map(([candidate, file]) => [candidate, file.relativePath])
    const before = [...referenceCandidatesFrom(sources)].map(([candidate, file]) => [candidate, file.relativePath])
    expect(now).toEqual(before)
  })
})

describe("a built sheet outlives a restart (R-624)", () => {
  const countingCompile = () => {
    const counter = { calls: 0 }
    const compileStyles: typeof compile = (...arguments_) => {
      counter.calls += 1
      return compile(...arguments_)
    }
    return { counter, compileStyles }
  }

  test("a second start-up with unchanged files reads the sheet from disk without compiling it", async () => {
    const { stationDirectory } = writeStyleFixture()
    const directory = mkdtempSync(join(tmpdir(), "tend-view-sheets-"))
    const firstRun = countingCompile()
    const first = await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: firstRun.compileStyles }))
    const secondRun = countingCompile()
    const second = await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: secondRun.compileStyles }))

    expect(firstRun.counter.calls).toBe(1)
    expect(secondRun.counter.calls).toBe(0)
    expect(second).toEqual(first)
    expect(second.css).toContain(".mt-7")
  })

  test("a changed file rebuilds the sheet after a restart", async () => {
    const { stationDirectory, viewPath } = writeStyleFixture()
    const directory = mkdtempSync(join(tmpdir(), "tend-view-sheets-"))
    const first = await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: compile }))
    writeFileSync(viewPath, `export default () => <section className="mt-8">Changed</section>`)
    const restarted = countingCompile()
    const second = await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: restarted.compileStyles }))

    expect(restarted.counter.calls).toBe(1)
    expect(second.hash).not.toBe(first.hash)
    expect(second.css).toContain(".mt-8")
    expect(second.css).not.toContain(".mt-7")
  })

  test("a damaged stored sheet is rebuilt, not served", async () => {
    const { stationDirectory } = writeStyleFixture()
    const directory = mkdtempSync(join(tmpdir(), "tend-view-sheets-"))
    await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: compile }))
    for (const name of readdirSync(directory)) writeFileSync(join(directory, name), "{not json")
    const restarted = countingCompile()
    const sheet = await buildStationViewStyles(stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: restarted.compileStyles }))

    expect(restarted.counter.calls).toBe(1)
    expect(sheet.css).toContain(".mt-7")
  })

  test("pruning keeps the sheets this run used and drops the rest", async () => {
    const kept = writeStyleFixture()
    const dropped = writeStyleFixture()
    writeFileSync(dropped.viewPath, `export default () => <section className="mt-9">Gone</section>`)
    const stateDirectory = mkdtempSync(join(tmpdir(), "tend-view-state-"))
    const firstRun = openStationViewSheets(stateDirectory, UNWATCHED)
    await buildStationViewStyles(kept.stationDirectory, new Set(), firstRun)
    await buildStationViewStyles(dropped.stationDirectory, new Set(), firstRun)
    const directory = join(stateDirectory, "view-sheets")
    expect(readdirSync(directory)).toHaveLength(2)

    const secondRun = openStationViewSheets(stateDirectory, UNWATCHED)
    await buildStationViewStyles(kept.stationDirectory, new Set(), secondRun)
    await secondRun.prune()

    expect(readdirSync(directory)).toHaveLength(1)
    const thirdRun = countingCompile()
    await buildStationViewStyles(kept.stationDirectory, new Set(), openViewSheets({ directory, mainThread: UNWATCHED, compileStyles: thirdRun.compileStyles }))
    expect(thirdRun.counter.calls).toBe(0)
  })
})

describe("a devbox-shaped start-up rebuilds its view sheets without a long block (R-624)", () => {
  test("every station of the brian setup, with its whole lib, builds with no block over 200 ms and yields between steps", async () => {
    const stationsRoot = join(repositoryRootOfTests, "examples", "stations", "brian", "stations")
    const stations = readdirSync(stationsRoot).filter((name) => existsSync(join(stationsRoot, name, "tend.view.tsx")))
    expect(stations.length).toBeGreaterThan(5)
    const holds: Array<{ readonly operation: string }> = []
    const clock = { now: () => performance.now(), setTimeout: () => 0, clearTimeout: () => {} }
    let turns = 0
    const watched = watchMainThread({
      clock,
      warn: () => {},
      sampler: NOT_SAMPLED,
      heapBytes: () => 0,
      nextTurn: () => new Promise((resolve) => { turns += 1; setImmediate(resolve) }),
      cpuMs: () => 0,
    })
    const mainThread: MainThreadWatch = {
      ...watched,
      sliced: (operation, step) => { holds.push({ operation }); return watched.sliced(operation, step) },
    }
    const sheets = openViewSheets({ directory: undefined, mainThread, compileStyles: compile })
    const sources = await Promise.all(stations.map((name) => scanStyleCandidates([
      { base: stationsRoot, directory: join(stationsRoot, name) },
      { base: stationsRoot, directory: join(stationsRoot, "..", "lib") },
    ], () => true)))

    let longestGap = 0
    let last = performance.now()
    const probe = setInterval(() => {
      const now = performance.now()
      longestGap = Math.max(longestGap, now - last)
      last = now
    }, 5)
    try {
      await sheets.build(sources[0]!, join(stationsRoot, stations[0]!))
      last = performance.now()
      longestGap = 0
      for (const [index, name] of stations.entries()) await sheets.build(sources[index]!, join(stationsRoot, `${name}-again`))
    } finally {
      clearInterval(probe)
      watched.stop()
    }

    const overBudget = [...watched.overBudget()].filter(([operation]) => operation.startsWith("the view sheet"))
    expect(holds.map(({ operation }) => operation)).toContain(`the view sheet of "${stations[0]!}-again"`)
    expect(turns).toBeGreaterThan(stations.length)
    expect(overBudget.flatMap(([, ms]) => ms).filter((ms) => ms > 200)).toEqual([])
    expect(longestGap).toBeLessThan(200)
  }, 60_000)
})
