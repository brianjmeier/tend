import { describe, expect, test } from "bun:test"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
import * as tendUi from "./tend-ui"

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
