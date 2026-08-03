import { describe, expect, test } from "bun:test"
import * as LucideReact from "lucide-react"
import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime"
import * as ReactJsxRuntime from "react/jsx-runtime"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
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

  test("lucide-react promises exactly the icons tend/ui imports", () => {
    expect(CONTEXT_VIEW_MODULES["lucide-react"]).toEqual([
      "Archive",
      "Check",
      "Pencil",
      "Play",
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
