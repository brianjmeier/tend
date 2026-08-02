import "./test-dom"

import { expect, test } from "bun:test"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
import { publishContextViewRuntime } from "./tend-view-runtime"

test("every specifier a view may import has something at its symbol", () => {
  publishContextViewRuntime()
  for (const [specifier, names] of Object.entries(CONTEXT_VIEW_MODULES)) {
    const runtime = Reflect.get(
      globalThis,
      Symbol.for(`tend.view.${specifier}`),
    ) as Record<string, unknown> | undefined
    expect({ specifier, present: runtime !== undefined }).toEqual({
      specifier,
      present: true,
    })
    const missing = names.filter((name) => runtime?.[name] === undefined)
    expect({ specifier, missing }).toEqual({ specifier, missing: [] })
  }
})

test("`jsxDEV` is a function whichever React build the shell carries", () => {
  publishContextViewRuntime()
  const runtime = Reflect.get(
    globalThis,
    Symbol.for("tend.view.react/jsx-dev-runtime"),
  ) as Record<string, unknown>
  // React's *production* build exports this as `undefined`, and the daemon's
  // bundler picks the dev runtime unless it is bundling in production. Those
  // two are decided in different processes, so this is the one that has to hold
  // whatever they each chose.
  expect(typeof runtime.jsxDEV).toBe("function")

  const jsxDEV = runtime.jsxDEV as (
    type: string,
    props: Record<string, unknown>,
    key?: string,
    isStaticChildren?: boolean,
  ) => { readonly type: unknown; readonly props: unknown }
  const element = jsxDEV("p", { children: "hello" }, undefined, false)
  expect(element.type).toBe("p")
  expect(element.props).toEqual({ children: "hello" })
})
