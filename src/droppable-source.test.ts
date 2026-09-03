/**
 * The copy is the §9 deal held to: the user gets the real source, its
 * imports speak public module names instead of the repo's private layout,
 * and Tend never overwrites what is now theirs.
 */

import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { CONTEXT_VIEW_MODULES } from "./context-view-surface"
import { buildContextViewModule } from "./context-view"
import {
  copyDefaultSource,
  copyDefaultSourceToSharedUi,
  DROPPABLE_SOURCES,
} from "./droppable-source"

const aTargetDirectory = () => mkdtempSync(join(tmpdir(), "tend-droppable-"))

/** Every specifier the copied module imports from. */
const importedSpecifiers = (source: string): string[] =>
  [...source.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g)].map(
    (match) => match[1]!,
  )

describe("copyDefaultSource", () => {
  test("the terminals copy is the real adapters speaking the public surface", () => {
    const directory = aTargetDirectory()

    const { writtenPath } = copyDefaultSource("tend/terminals", directory)

    expect(writtenPath).toBe(join(directory, "terminals.ts"))
    const copy = readFileSync(writtenPath, "utf8")
    expect(copy).toContain("export const zellij")
    expect(copy).toContain("export const tmux")
    expect(importedSpecifiers(copy)).toEqual(["tend"])
    /* The copy is still a whole TypeScript module, not a mangled one. */
    expect(() =>
      new Bun.Transpiler({ loader: "ts" }).transformSync(copy),
    ).not.toThrow()
  })

  test("the tend/ui copy leaves no private relative import behind", () => {
    const directory = aTargetDirectory()

    const { writtenPath } = copyDefaultSource("tend/ui", directory)

    const copy = readFileSync(writtenPath, "utf8")
    expect(copy).toContain("export function SessionCard")
    expect(copy).toContain("export function DefaultContextView")
    const specifiers = new Set(importedSpecifiers(copy))
    expect(specifiers).toEqual(
      new Set(["react", "react-dom", "tend/ui", "tend/kit", "lucide-react"]),
    )
    for (const specifier of specifiers) {
      expect(specifier.startsWith(".")).toBe(false)
      expect(Object.hasOwn(CONTEXT_VIEW_MODULES, specifier)).toBe(true)
    }
    expect(() =>
      new Bun.Transpiler({ loader: "tsx" }).transformSync(copy),
    ).not.toThrow()
  })

  test("the tend/ui copy builds in a bare context with no install step", async () => {
    const contextDirectory = join(
      aTargetDirectory(),
      "contexts",
      "bare-context",
    )
    mkdirSync(contextDirectory, { recursive: true })
    copyDefaultSource("tend/ui", contextDirectory)
    const viewPath = join(contextDirectory, "tend.view.tsx")
    writeFileSync(
      viewPath,
      [
        `import { EmptyState } from "./tend-ui"`,
        `export default function View() {`,
        `  return <EmptyState>Ready.</EmptyState>`,
        `}`,
      ].join("\n"),
    )

    await expect(buildContextViewModule(viewPath)).resolves.toContain(
      "tend.view.lucide-react",
    )
  })

  test("the import drift net sees side-effect imports", () => {
    expect(importedSpecifiers(`import "./styles.css"`)).toEqual([
      "./styles.css",
    ])
  })

  test("a compiled sidecar carries droppable source outside the checkout", async () => {
    const directory = aTargetDirectory()
    const target = join(directory, "copied")
    const entry = join(directory, "copy-runner.ts")
    const executable = join(directory, "copy-runner")
    mkdirSync(target)
    writeFileSync(
      entry,
      [
        `import { copyDefaultSource } from ${JSON.stringify(new URL("./droppable-source.ts", import.meta.url).pathname)}`,
        `copyDefaultSource("tend/ui", ${JSON.stringify(target)})`,
      ].join("\n"),
    )
    const compileTarget =
      process.arch === "arm64" ? "bun-darwin-arm64" : "bun-darwin-x64"
    const built = await Bun.build({
      entrypoints: [entry],
      compile: { target: compileTarget, outfile: executable },
      minify: true,
    })
    expect(built.success).toBe(true)

    const child = Bun.spawn([executable], {
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
    })
    const exitCode = await child.exited
    const stderr = await new Response(child.stderr).text()
    expect(exitCode, stderr).toBe(0)
    expect(readFileSync(join(target, "tend-ui.tsx"), "utf8")).toContain(
      "export function SessionCard",
    )
  })

  test("a name Tend does not ship is refused with the names it does", () => {
    expect(() => copyDefaultSource("tend/secrets", aTargetDirectory())).toThrow(
      'Tend has no droppable source named "tend/secrets". The names are: tend/ui, tend/terminals.',
    )
  })

  test("a copy never overwrites the file the user now owns", () => {
    const directory = aTargetDirectory()
    writeFileSync(join(directory, "terminals.ts"), "// mine now\n")

    expect(() => copyDefaultSource("tend/terminals", directory)).toThrow(
      "already exists. The copy is yours — Tend will not overwrite it.",
    )
    expect(readFileSync(join(directory, "terminals.ts"), "utf8")).toBe(
      "// mine now\n",
    )
  })

  test("a target directory that does not exist is refused, not created", () => {
    expect(() =>
      copyDefaultSource("tend/ui", join(aTargetDirectory(), "not-here")),
    ).toThrow("does not exist — copying writes into a directory you already own.")
  })

  test("a prompted copy lands in the shared ui layer beside the contexts root", () => {
    const root = mkdtempSync(join(tmpdir(), "tend-shared-copy-"))
    const contextsRoot = join(root, "contexts")
    mkdirSync(contextsRoot, { recursive: true })

    const { writtenPath } = copyDefaultSourceToSharedUi("tend/ui", contextsRoot)

    expect(writtenPath).toBe(join(root, "ui", "tend-ui.tsx"))
    expect(readFileSync(writtenPath, "utf8")).toContain("tend/ui")
  })

  test("the catalog names every source it copies from truthfully", () => {
    for (const entry of Object.values(DROPPABLE_SOURCES)) {
      expect(entry.file.startsWith("src/") || entry.file.startsWith("ui/")).toBe(
        true,
      )
    }
  })
})
