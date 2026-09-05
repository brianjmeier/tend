import { createTauriMainWindowVisibilityPort } from "../../../../apps/desktop/src/adapters/main-window-visibility"
import { describe, expect, test } from "bun:test"

import {
  MAIN_WINDOW_VISIBILITY_EVENT,
} from "./main-window-visibility"

describe("main window visibility adapter", () => {
  test("uses the exact native event and ignores malformed payloads", async () => {
    let eventName: string | undefined
    let receive: ((event: { payload: unknown }) => void) | undefined
    let unlistens = 0
    const port = createTauriMainWindowVisibilityPort({
      listen: async (name, handler) => {
        eventName = name
        receive = handler
        return () => {
          unlistens += 1
        }
      },
      isVisible: async () => false,
    })
    const values: boolean[] = []

    const unsubscribe = await port.subscribe((visible) => {
      values.push(visible)
    })
    receive?.({ payload: null })
    receive?.({ payload: {} })
    receive?.({ payload: { visible: "yes" } })
    receive?.({ payload: { visible: false } })

    expect(eventName).toBe(MAIN_WINDOW_VISIBILITY_EVENT)
    expect(eventName).toBe("tend://main-window-visibility")
    expect(values).toEqual([false])
    expect(await port.getVisible()).toBe(false)
    unsubscribe()
    expect(unlistens).toBe(1)
  })
})
