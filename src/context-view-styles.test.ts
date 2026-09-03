import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compile } from "tailwindcss"

import { MAXIMUM_CONTEXT_VIEW_BYTES } from "./context-view-surface"
import { buildContextViewModule } from "./context-view"
import {
  buildContextViewStyles,
  contextViewStylesSnippet,
  scanStyleCandidates,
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
  test("every :root / :host rule is dropped, inside a layer too; the utilities stay", () => {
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
    expect(kept).toContain("*{box-sizing:border-box}")
    expect(kept).toContain("@font-face{font-family:Geist;src:url(a.woff2)}")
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
