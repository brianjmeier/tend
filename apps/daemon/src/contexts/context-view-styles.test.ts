import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compile } from "tailwindcss"

import { MAXIMUM_CONTEXT_VIEW_BYTES } from "../../../../packages/protocol/src/context-view-surface"
import { compareSpecificity, rulesOf, selectorsOf, specificityOf, type Specificity } from "./css-specificity"
import { buildContextViewModule } from "./context-view"
import {
  buildContextViewStyles,
  contextViewStylesSnippet,
  scanStyleCandidates,
  viewSheetFault,
  withoutRootTokens,
} from "./context-view-styles"

const writeStyleFixture = () => {
  const root = mkdtempSync(join(tmpdir(), "tend-view-styles-"))
  const contextDirectory = join(root, "contexts", "demo")
  const sharedUiDirectory = join(root, "ui")
  mkdirSync(contextDirectory, { recursive: true })
  mkdirSync(sharedUiDirectory, { recursive: true })
  writeFileSync(
    join(contextDirectory, "tend.view.tsx"),
    `export default () => <section className="mt-7">Demo</section>`,
  )
  writeFileSync(
    join(sharedUiDirectory, "status.tsx"),
    `export const Status = () => <p className="bg-paper type-stamp">Ready</p>`,
  )
  return {
    contextDirectory,
    viewPath: join(contextDirectory, "tend.view.tsx"),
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
    /* The document's base resets and faces are the app sheet's (slice 6):
       a view sheet carries neither. */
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
    const { contextDirectory } = writeStyleFixture()
    const { css } = await buildContextViewStyles(contextDirectory)
    expect(css).toContain("mt-7")
    expect(css).not.toMatch(/:root|:host/)
  })
})

describe("context-authored view styles", () => {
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

    const files = await scanStyleCandidates([root])

    expect(files.map((file) => file.relativePath)).toEqual([
      ".tend-ui/carried.tsx",
      "z/later.ts",
    ])
  })

  test("scans a symlinked context directory at its logical relative path", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const contextsDirectory = join(root, "contexts")
    const linkedTarget = join(root, "elsewhere", "linked-context")
    mkdirSync(join(contextsDirectory, "plain-context"), { recursive: true })
    mkdirSync(linkedTarget, { recursive: true })
    writeFileSync(
      join(contextsDirectory, "plain-context", "tend.view.tsx"),
      `"mt-7"`,
    )
    writeFileSync(join(linkedTarget, "tend.view.tsx"), `"mt-8"`)
    symlinkSync(linkedTarget, join(contextsDirectory, "linked-context"))

    const files = await scanStyleCandidates([contextsDirectory])

    expect(files.map((file) => file.relativePath)).toEqual([
      "linked-context/tend.view.tsx",
      "plain-context/tend.view.tsx",
    ])
    expect(files[0]?.path).toBe(
      join(contextsDirectory, "linked-context", "tend.view.tsx"),
    )
  })

  test("scans a symlinked candidate file", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const targetRoot = mkdtempSync(join(tmpdir(), "tend-style-target-"))
    const target = join(targetRoot, "candidate.tsx")
    writeFileSync(target, `"mt-8"`)
    symlinkSync(target, join(root, "linked.tsx"))

    const files = await scanStyleCandidates([root])

    expect(files.map((file) => file.relativePath)).toEqual(["linked.tsx"])
  })

  test("skips dangling symlinks", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    writeFileSync(join(root, "candidate.tsx"), `"mt-8"`)
    symlinkSync(join(root, "missing.tsx"), join(root, "dangling.tsx"))

    const files = await scanStyleCandidates([root])

    expect(files.map((file) => file.relativePath)).toEqual(["candidate.tsx"])
  })

  test("terminates a symlink cycle without collecting files twice", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-style-scan-"))
    const directory = join(root, "context")
    mkdirSync(directory)
    writeFileSync(join(directory, "tend.view.tsx"), `"mt-8"`)
    symlinkSync(".", join(directory, "self"))

    const files = await scanStyleCandidates([root])

    expect(files.map((file) => file.relativePath)).toEqual([
      "context/tend.view.tsx",
    ])
  })

  test("generates used utilities from the view and shared components against Tend tokens", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()

    const bundle = await buildContextViewModule(viewPath)

    expect(bundle).toContain(".mt-7")
    expect(bundle).toContain(".bg-paper")
    expect(bundle).toContain("var(--color-paper)")
    expect(bundle).toContain(".type-stamp")
    expect(bundle).toContain("letter-spacing: 0.13em")
    expect(bundle).toContain("text-transform: uppercase")
    expect(bundle).not.toContain(".mt-96")
  })

  test("a bracketed token carrying a brace never reaches the sheet: the rules after it stand (the pairing desk's @container rules)", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()
    /* A test beside the view (delivery-workflow/tend.view.test.tsx:491): the
       scanner read `[aClaim("x", { … }), aClaim("y", { … })]` as one arbitrary
       property whose declaration carries an unbalanced `{`; Chromium then
       swallowed every rule after it in `@layer utilities`, `@container`
       included, and the desk stacked at any width. */
    writeFileSync(
      join(contextDirectory, "tend.view.test.tsx"),
      `const claims = [aClaim("x", { originSessionId: b.id, sessionId: a.id }), aClaim("y", { originSessionId: a.id, sessionId: b.id })]`,
    )
    writeFileSync(
      join(contextDirectory, "tend.view.tsx"),
      `export default () => <section className="@container flex flex-col @min-[1000px]:flex-row [color:red] [--bad:'ok';color:red] [--bad-brace:'ok'{] [--bad-function:other(x;y)] [--bad-url:url(x);color:red]">Demo</section>`,
    )

    const { css } = await buildContextViewStyles(contextDirectory)

    expect(css).not.toContain("aClaim")
    expect(css).not.toContain("--bad")
    expect(css).toContain("@container (width >= 1000px)")
    expect(css).toContain("flex-direction: row")
    expect(css).toContain("color: red")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("quoted punctuation remains valid content in arbitrary utilities", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()
    const classes = String.raw`before:content-[';'] after:content-['{'] [--closing:'}'] [--double:";{}"] [--quote:'\';'] [--escaped:\{]`
    writeFileSync(viewPath, "const classes = String.raw`" + classes + "`; export default () => <section className={classes}>Demo</section>")

    const { css } = await buildContextViewStyles(contextDirectory)

    expect(css).toContain("--tw-content: ';'")
    expect(css).toContain("--tw-content: '{'")
    expect(css).toContain("--closing: '}'")
    expect(css).toContain('--double: ";{}"')
    expect(css).toContain(String.raw`--quote: '\';'`)
    expect(css).toContain(String.raw`--escaped: \{`)
    expect(viewSheetFault(css)).toBeNull()
  })

  test("a semicolon in an unquoted data URL remains part of its utility", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()
    writeFileSync(viewPath, `export default () => <section className="bg-[url(data:image/png;base64,iVBORw0KGgo=)]">Demo</section>`)

    const { css } = await buildContextViewStyles(contextDirectory)

    expect(css).toContain("background-image: url(data:image/png;base64,iVBORw0KGgo=)")
    expect(viewSheetFault(css)).toBeNull()
  })

  test("the sheet reader refuses unbalanced braces (a sheet Chromium would cut short)", () => {
    expect(viewSheetFault("@layer utilities {\n  .a {\n    x: {;\n  }\n}")).toMatch(/unbalanced/)
  })

  test("reuses a stylesheet when the scanned content fingerprint is unchanged", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()
    writeFileSync(
      viewPath,
      `export default () => <section className="mt-11">Cached</section>`,
    )
    let compileCalls = 0
    const countingCompile: typeof compile = (...arguments_) => {
      compileCalls += 1
      return compile(...arguments_)
    }

    const first = await buildContextViewStyles(
      contextDirectory,
      countingCompile,
    )
    const second = await buildContextViewStyles(
      contextDirectory,
      countingCompile,
    )

    expect(second).toEqual(first)
    expect(compileCalls).toBe(1)
  })

  test("changes the fingerprint and utilities when scanned source changes", async () => {
    const { contextDirectory, viewPath } = writeStyleFixture()
    const first = await buildContextViewStyles(contextDirectory)

    writeFileSync(
      viewPath,
      `export default () => <section className="mt-8">Changed</section>`,
    )
    const second = await buildContextViewStyles(contextDirectory)

    expect(second.hash).not.toBe(first.hash)
    expect(second.css).toContain(".mt-8")
    expect(second.css).not.toContain(".mt-7")
  })

  test("includes and invalidates styles from a symlinked context directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-view-styles-"))
    const contextsDirectory = join(root, "contexts")
    const linkedTarget = join(root, "elsewhere", "linked-context")
    const contextDirectory = join(contextsDirectory, "linked-context")
    mkdirSync(linkedTarget, { recursive: true })
    mkdirSync(contextsDirectory, { recursive: true })
    symlinkSync(linkedTarget, contextDirectory)
    const viewPath = join(linkedTarget, "tend.view.tsx")
    writeFileSync(
      viewPath,
      `export default () => <section className="mt-12">Linked</section>`,
    )

    const first = await buildContextViewStyles(contextDirectory)

    writeFileSync(
      viewPath,
      `export default () => <section className="mt-13">Changed</section>`,
    )
    const second = await buildContextViewStyles(contextDirectory)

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
      Function(contextViewStylesSnippet(".first {}", firstHash))()
      Function(contextViewStylesSnippet(".first {}", firstHash))()
      Function(contextViewStylesSnippet(".second {}", secondHash))()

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
    const { contextDirectory, viewPath } = writeStyleFixture()
    /* Just under the limit as bare JavaScript; the embedded sheet — small
       now that a view's sheet carries no token block (ledger 188) — tips
       it over. */
    const filler = "x".repeat(MAXIMUM_CONTEXT_VIEW_BYTES - 400)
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

    expect(javascriptBytes).toBeLessThan(MAXIMUM_CONTEXT_VIEW_BYTES)
    await expect(buildContextViewModule(viewPath)).rejects.toThrow(
      new RegExp(
        `context view is \\d+ bytes built, and at most ${MAXIMUM_CONTEXT_VIEW_BYTES} cross the daemon socket`,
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
    const contextDirectory = join(root, "contexts", "demo")
    mkdirSync(contextDirectory, { recursive: true })
    writeFileSync(
      join(contextDirectory, "tend.view.tsx"),
      `export default () => (
  <section className="hidden phone:inline tablet:flex touch:h-11 hover:bg-hover group-hover:flex data-[open]:hidden aria-[current=page]:bg-selected [&_.xterm]:h-full @max-[320px]:hidden focus-visible:ring-2 disabled:opacity-40 [.board-scroll--focus_&]:hidden">
    Demo
  </section>
)
`,
    )
    const { css } = await buildContextViewStyles(contextDirectory)
    const rules = rulesOf(css)
    /* Every rule sits in the app's own layers — an unlayered rule would beat
       every layered one of the app's whatever its specificity. */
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
    const contextDirectory = join(root, "contexts", "demo")
    mkdirSync(contextDirectory, { recursive: true })
    writeFileSync(join(contextDirectory, "tend.view.tsx"), `export default () => <section className="${className}">Demo</section>`)
    return contextDirectory
  }

  test("`!hidden` (an !important utility) is refused with the reason", async () => {
    await expect(buildContextViewStyles(viewWith("!hidden"))).rejects.toThrow(/^the view's sheet carries !important/)
  })

  test("a rule at or above (0,3,0) without the width mark is refused", async () => {
    await expect(buildContextViewStyles(viewWith("[&.a.b.c]:flex"))).rejects.toThrow(/at or above the shell's width variants/)
  })

  test("an escaped quote in a class name does not defeat the token strip: the :root block leaves, the rule stays", async () => {
    const { css } = await buildContextViewStyles(viewWith('[&_[data-x=\\"a\\"]]:hidden mt-7'))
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
