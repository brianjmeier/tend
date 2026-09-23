import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook } from "@testing-library/react"
import { resolveAppearance, useResolvedAppearance, type TendAppearancePreference } from "./appearance"

afterEach(cleanup)

test("System resolves the OS preference while explicit choices stay explicit", () => {
  expect(resolveAppearance("system", true)).toBe("dark")
  expect(resolveAppearance("system", false)).toBe("light")
  expect(resolveAppearance("light", true)).toBe("light")
  expect(resolveAppearance("dark", false)).toBe("dark")
})

test("System follows media changes, explicit choices detach, and unmount disposes observation", () => {
  let matches = false
  const listeners = new Set<() => void>()
  const query = {
    get matches() { return matches },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener) },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener) },
  } as unknown as MediaQueryList
  /* The window answers this test's own list, in the hook's own realm; the
     screen's answer is put back after. */
  const realMatchMedia = window.matchMedia
  window.matchMedia = (() => query) as typeof window.matchMedia
  const change = (dark: boolean) => act(() => {
    matches = dark
    for (const listener of listeners) listener()
  })
  try {
    const view = renderHook(({ preference }: { preference: TendAppearancePreference }) => useResolvedAppearance(preference), {
      initialProps: { preference: "system" },
    })
    expect(view.result.current).toBe("light")
    expect(listeners.size).toBe(1)
    change(true)
    expect(view.result.current).toBe("dark")
    view.rerender({ preference: "light" })
    expect(view.result.current).toBe("light")
    expect(listeners.size).toBe(0)
    change(false)
    expect(view.result.current).toBe("light")
    view.rerender({ preference: "dark" })
    expect(view.result.current).toBe("dark")
    change(true)
    expect(view.result.current).toBe("dark")
    change(false)
    expect(view.result.current).toBe("dark")
    view.rerender({ preference: "system" })
    expect(view.result.current).toBe("light")
    expect(listeners.size).toBe(1)
    view.unmount()
    expect(listeners.size).toBe(0)
  } finally {
    cleanup()
    window.matchMedia = realMatchMedia
  }
})
