import { describe, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as LucideReact from "lucide-react"
import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime"
import * as ReactJsxRuntime from "react/jsx-runtime"
import ts from "typescript"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
import { buildContextViewModule } from "../../src/context-view"
import * as tendUi from "./tend-ui"
import { publishContextViewRuntime } from "./tend-view-runtime"

/**
 * The table a view imports against, checked against the module that
 * actually answers: a name `CONTEXT_VIEW_MODULES` promises for `tend/ui`
 * must exist as a value export, and a value export must be in the table —
 * one list read twice, so neither can quietly promise or hide something.
 */
describe("the tend/ui surface", () => {
  test("every promised name is a real export", () => {
    const namespace = tendUi as Record<string, unknown>
    for (const name of CONTEXT_VIEW_MODULES["tend/ui"]) {
      expect(namespace[name], `"${name}" is promised but not exported`).toBeDefined()
    }
  })

  test("every value export is promised", () => {
    const promised = new Set(CONTEXT_VIEW_MODULES["tend/ui"])
    for (const name of Object.keys(tendUi)) {
      expect(promised.has(name), `"${name}" is exported but not promised`).toBe(
        true,
      )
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
    "tend/ui": tendUi,
  }

  test("every promised runtime name exists on the namespace that answers it", () => {
    for (const [specifier, names] of Object.entries(CONTEXT_VIEW_MODULES)) {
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

  const editorValueExports = (specifier: "react" | "react-dom"): string[] => {
    const file = new URL(import.meta.url).pathname
    const program = ts.createProgram([file], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      skipLibCheck: true,
    })
    const source = program.getSourceFile(file)
    const declaration = source?.statements.find(
      (statement): statement is ts.ImportDeclaration =>
        ts.isImportDeclaration(statement) &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text === specifier,
    )
    const symbol =
      declaration === undefined
        ? undefined
        : program.getTypeChecker().getSymbolAtLocation(declaration.moduleSpecifier)
    if (symbol === undefined) throw new Error(`could not read ${specifier} types`)
    return program
      .getTypeChecker()
      .getExportsOfModule(symbol)
      .filter((candidate) => (candidate.flags & ts.SymbolFlags.Value) !== 0)
      .map((candidate) => candidate.name)
      .sort()
  }

  test.each(["react", "react-dom"] as const)(
    "%s editor values and synthetic exports agree in both directions",
    (specifier) => {
      expect([...CONTEXT_VIEW_MODULES[specifier]].sort()).toEqual(
        editorValueExports(specifier),
      )
    },
  )

  test("every React and ReactDOM value the editor permits builds as an import", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tend-runtime-imports-"))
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

  test("lucide-react promises exactly the icons tend/ui imports", () => {
    expect(CONTEXT_VIEW_MODULES["lucide-react"]).toEqual([
      "Archive",
      "ArrowUpRight",
      "Check",
      "ChevronDown",
      "ChevronRight",
      "Mail",
      "Pencil",
      "Play",
      "Send",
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
      [...CONTEXT_VIEW_MODULES["lucide-react"]].sort(),
    )
  })
})
