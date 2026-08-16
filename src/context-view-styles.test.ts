import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compile } from "tailwindcss"

import { MAXIMUM_CONTEXT_VIEW_BYTES } from "./context-view-surface"
import { buildContextViewModule } from "./context-view"
import {
  buildContextViewStyles,
  contextViewStylesSnippet,
  scanStyleCandidates,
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
    const filler = "x".repeat(MAXIMUM_CONTEXT_VIEW_BYTES - 850)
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
