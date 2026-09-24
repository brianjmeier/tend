import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rmSync as removeTemporaryDirectory } from "node:fs"

const createdTemporaryDirectories: string[] = []
const mkdtempSync = (prefix: string): string => {
  const directory = createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync as createTemporaryDirectory, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as LucideReact from "lucide-react"
import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime"
import * as ReactJsxRuntime from "react/jsx-runtime"
import ts from "typescript"

import { STATION_VIEW_MODULES } from "../../../protocol/src/context-view-surface"
import { buildContextViewModule } from "../../../../apps/daemon/src/contexts/context-view"
import { collectContextTransferSnapshotInProcess } from "../../../../apps/daemon/src/contexts/context-discovery"
import * as tendKit from "../../../kit/src/index"
import { publishContextViewRuntime } from "./tend-view-runtime"

/**
 * The table a view imports against, checked against the module that
 * actually answers: a name `CONTEXT_VIEW_MODULES` promises for `tend/ui`
 * must exist as a value export, and a value export must be in the table —
 * one list read twice, so neither can quietly promise or hide something.
 */
describe("the tend/kit surface", () => {
  test("authored views import the wait, segmented and migration values from the canonical kit", async () => {
    const names = ["Wait", "useWait", "LOADER_SIZES", "Segmented", "RETIRED_TOKENS", "ClockBusy", "Link"]
    const root = mkdtempSync(join(tmpdir(), "tend-kit-catalogue-"))
    const directory = join(root, "contexts", "demo")
    mkdirSync(directory, { recursive: true })
    const viewPath = join(directory, "tend.view.tsx")
    writeFileSync(viewPath, [
      `import { ${names.join(", ")} } from "tend/kit"`,
      `export default function View() { return [${names.join(", ")}] }`,
    ].join("\n"))
    const built = await buildContextViewModule(viewPath)
    publishContextViewRuntime()
    const published = Reflect.get(globalThis, Symbol.for("tend.view.tend/kit")) as Record<string, unknown>
    for (const name of names) {
      expect(built).toContain(`runtime["${name}"]`)
      expect(published[name]).toBeDefined()
      expect(published[name]).toBe((tendKit as Record<string, unknown>)[name])
    }
  })

  test("every promised name is a real export, and every value export is promised", () => {
    const namespace = tendKit as Record<string, unknown>
    for (const name of STATION_VIEW_MODULES["tend/kit"]) {
      expect(namespace[name], `"${name}" is promised but not exported`).toBeDefined()
    }
    const promised = new Set(STATION_VIEW_MODULES["tend/kit"])
    for (const name of Object.keys(tendKit)) {
      expect(promised.has(name), `"${name}" is exported but not promised`).toBe(true)
    }
  })
})

describe("the complete view runtime surface", () => {
  const namespaces: Readonly<Record<string, Record<string, unknown>>> = {
    react: React,
    "react/jsx-runtime": ReactJsxRuntime,
    "react/jsx-dev-runtime": {
      ...ReactJsxDevRuntime,
      jsxDEV:
        (ReactJsxDevRuntime as { readonly jsxDEV?: unknown }).jsxDEV ??
        ReactJsxRuntime.jsx,
    },
    "react-dom": ReactDom,
    "lucide-react": LucideReact,
    "tend/kit": tendKit,
  }

  test("every promised runtime name exists on the namespace that answers it", () => {
    for (const [specifier, names] of Object.entries(STATION_VIEW_MODULES)) {
      const namespace = namespaces[specifier]
      expect(
        namespace,
        `no renderer namespace answers "${specifier}"`,
      ).toBeDefined()
      for (const name of names) {
        expect(
          namespace?.[name],
          `"${specifier}" promises "${name}" but its namespace does not export it`,
        ).toBeDefined()
      }
    }
  })

  /* The value exports the editor's types give a package — TypeScript's
     own reading of its declarations. One program over one synthetic file
     that imports nothing but the two packages: a program rooted at this
     test file would type the whole renderer behind it (seconds per call,
     and the first thing to time out under parallel load), for two names
     it never needs. Read once per package for the file's life. */
  const EDITOR_VALUES_ROOT = join(import.meta.dir, "__editor-values.ts")
  const editorValuePrograms = new Map<string, string[]>()
  const editorValueExports = (specifier: "react" | "react-dom"): string[] => {
    const held = editorValuePrograms.get(specifier)
    if (held !== undefined) return held
    const source = `import * as react from "react"\nimport * as reactDom from "react-dom"\nexport { react, reactDom }\n`
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      skipLibCheck: true,
    }
    const host = ts.createCompilerHost(options)
    const fileExists = host.fileExists.bind(host)
    const readFile = host.readFile.bind(host)
    const getSourceFile = host.getSourceFile.bind(host)
    host.fileExists = (file) => file === EDITOR_VALUES_ROOT || fileExists(file)
    host.readFile = (file) => (file === EDITOR_VALUES_ROOT ? source : readFile(file))
    host.getSourceFile = (file, language, onError, shouldCreate) =>
      file === EDITOR_VALUES_ROOT ? ts.createSourceFile(file, source, language, true) : getSourceFile(file, language, onError, shouldCreate)
    const program = ts.createProgram([EDITOR_VALUES_ROOT], options, host)
    const root = program.getSourceFile(EDITOR_VALUES_ROOT)
    const checker = program.getTypeChecker()
    for (const statement of root?.statements ?? []) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier)
      if (symbol === undefined) throw new Error(`could not read ${statement.moduleSpecifier.text} types`)
      editorValuePrograms.set(
        statement.moduleSpecifier.text,
        checker
          .getExportsOfModule(symbol)
          .filter((candidate) => (candidate.flags & ts.SymbolFlags.Value) !== 0)
          .map((candidate) => candidate.name)
          .sort(),
      )
    }
    const read = editorValuePrograms.get(specifier)
    if (read === undefined) throw new Error(`could not read ${specifier} types`)
    return read
  }

  test.each(["react", "react-dom"] as const)(
    "%s editor values and synthetic exports agree in both directions",
    (specifier) => {
      expect([...STATION_VIEW_MODULES[specifier]].sort()).toEqual(
        editorValueExports(specifier),
      )
    },
  )

  test("every React and ReactDOM value the editor permits builds as an import", async () => {
    const directory = join(
      mkdtempSync(join(tmpdir(), "tend-runtime-imports-")),
      "contexts",
      "demo",
    )
    mkdirSync(directory, { recursive: true })
    const react = editorValueExports("react")
    const reactDom = editorValueExports("react-dom")
    const viewPath = join(directory, "tend.view.tsx")
    writeFileSync(
      viewPath,
      [
        `import { ${react.join(", ")} } from "react"`,
        `import { ${reactDom.join(", ")} } from "react-dom"`,
        `const allowed = [${[...react, ...reactDom].join(", ")}]`,
        `export default function View() { return <p>{allowed.length}</p> }`,
      ].join("\n"),
    )

    await expect(buildContextViewModule(viewPath)).resolves.toContain(
      "tend.view.react-dom",
    )
  })

  test("lucide-react promises exactly the icons the runtime serves", () => {
    expect(STATION_VIEW_MODULES["lucide-react"]).toEqual([
      "Archive",
      "ArrowUpRight",
      "Check",
      "ChevronRight",
      "Leaf",
      "Mail",
      "Pencil",
      "Play",
      "Send",
      "Square",
      "X",
    ])
  })

  test("lucide-react publishes no icon the table does not promise", () => {
    publishContextViewRuntime()
    const published = Reflect.get(
      globalThis,
      Symbol.for("tend.view.lucide-react"),
    ) as Record<string, unknown>
    expect(Object.keys(published).sort()).toEqual(
      [...STATION_VIEW_MODULES["lucide-react"]].sort(),
    )
  })
})

describe("the shared component layer", () => {
  const writeLayout = (withShared = true) => {
    const root = mkdtempSync(join(tmpdir(), "tend-shared-ui-"))
    const contextDirectory = join(root, "contexts", "demo")
    mkdirSync(contextDirectory, { recursive: true })
    if (withShared) {
      mkdirSync(join(root, "ui"), { recursive: true })
      writeFileSync(
        join(root, "ui", "button.tsx"),
        [
          `import { Chip } from "tend/kit"`,
          `export const SHARED_MARKER = "shared-button-source"`,
          `export function Button() { return <Chip>{SHARED_MARKER}</Chip> }`,
        ].join("\n"),
      )
    }
    writeFileSync(
      join(contextDirectory, "tend.view.tsx"),
      [
        `import { Button } from "@ui/button"`,
        `export default function View() { return <Button /> }`,
      ].join("\n"),
    )
    return { root, contextDirectory }
  }

  test("a view bundles the component it imports from the shared layer", async () => {
    const { contextDirectory } = writeLayout()
    const built = await buildContextViewModule(
      join(contextDirectory, "tend.view.tsx"),
    )
    expect(built).toContain("shared-button-source")
  })

  test("a missing shared component refuses with the speakable sentence", async () => {
    const { contextDirectory } = writeLayout(false)
    await expect(
      buildContextViewModule(join(contextDirectory, "tend.view.tsx")),
    ).rejects.toThrow("does not exist in the shared ui directory")
  })

  test("the alias never escapes the shared directory", async () => {
    const { contextDirectory } = writeLayout()
    writeFileSync(
      join(contextDirectory, "tend.view.tsx"),
      [
        `import { Button } from "@ui/../secrets"`,
        `export default function View() { return <Button /> }`,
      ].join("\n"),
    )
    await expect(
      buildContextViewModule(join(contextDirectory, "tend.view.tsx")),
    ).rejects.toThrow("not a shared component path")
  })

  test("a carried .tend-ui copy answers the alias — the promoted-tree layout", async () => {
    const { contextDirectory } = writeLayout(false)
    mkdirSync(join(contextDirectory, ".tend-ui"), { recursive: true })
    writeFileSync(
      join(contextDirectory, ".tend-ui", "button.tsx"),
      [
        `export const SHARED_MARKER = "carried-button-source"`,
        `export function Button() { return <p>{SHARED_MARKER}</p> }`,
      ].join("\n"),
    )
    const built = await buildContextViewModule(
      join(contextDirectory, "tend.view.tsx"),
    )
    expect(built).toContain("carried-button-source")
  })

  test("the fingerprint follows shared bytes, and the transfer carries them", async () => {
    const { root, contextDirectory } = writeLayout()
    writeFileSync(
      join(contextDirectory, "tend.context.ts"),
      [
        `import { defineContext, local } from "tend"`,
        `import { zellij } from "tend/terminals"`,
        `export default defineContext({`,
        `  id: "demo",`,
        `  title: "Demo",`,
        `  machine: local({ terminal: zellij() }),`,
        `})`,
      ].join("\n"),
    )

    const first = await collectContextTransferSnapshotInProcess(contextDirectory)
    expect(first.files.map((file: { path: string }) => file.path)).toContain(
      ".tend-ui/button.tsx",
    )

    writeFileSync(
      join(root, "ui", "button.tsx"),
      [
        `export const SHARED_MARKER = "shared-button-source-v2"`,
        `export function Button() { return <p>{SHARED_MARKER}</p> }`,
      ].join("\n"),
    )
    const second = await collectContextTransferSnapshotInProcess(contextDirectory)
    expect(second.fingerprint.whole).not.toBe(first.fingerprint.whole)
  })
})

removeTemporaryDirectoriesAfterAll(() => {
  for (const directory of createdTemporaryDirectories.splice(0)) removeTemporaryDirectory(directory, { recursive: true, force: true })
})
