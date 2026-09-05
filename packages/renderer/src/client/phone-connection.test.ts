import "../../test-support/test-dom"

import { expect, test } from "bun:test"

import { createFakeTendClient } from "../../../protocol/src/client"
import { installPhoneConnection, PHONE_HEARTBEAT_MS } from "./phone-connection"

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test("a visible, restored, or online phone reopens immediately and heartbeats on its own clock", async () => {
  let retries = 0
  let beats = 0
  let interval: (() => void) | undefined
  const page = new EventTarget() as Document
  Object.defineProperty(page, "visibilityState", { configurable: true, value: "visible" })
  const browser = new EventTarget() as Window
  const stop = installPhoneConnection({
    client: createFakeTendClient({ status: "connecting", settings: {} as never }, {
      retry: async () => {
        retries += 1
      },
    }),
    heartbeat: async () => {
      beats += 1
    },
    page,
    browser,
    timers: {
      setInterval: (callback, ms) => {
        expect(ms).toBe(PHONE_HEARTBEAT_MS)
        interval = callback
        return callback
      },
      clearInterval: (handle) => {
        if (interval === handle) interval = undefined
      },
    },
  })

  interval?.()
  browser.dispatchEvent(new Event("online"))
  browser.dispatchEvent(new Event("pageshow"))
  page.dispatchEvent(new Event("visibilitychange"))
  await settle()
  expect(retries).toBe(3)
  expect(beats).toBe(4)

  stop()
  expect(interval).toBeUndefined()
  browser.dispatchEvent(new Event("online"))
  expect(retries).toBe(3)
})

test("pairing and build-skew failures remain terminal on resume", async () => {
  for (const code of ["device-unpaired", "daemon-build-skew"] as const) {
    let retries = 0
    const page = new EventTarget() as Document
    Object.defineProperty(page, "visibilityState", { configurable: true, value: "visible" })
    const browser = new EventTarget() as Window
    const stop = installPhoneConnection({
      client: createFakeTendClient(
        { status: "unavailable", issue: { code, message: code }, settings: {} as never },
        { retry: async () => { retries += 1 } },
      ),
      heartbeat: async () => {},
      page,
      browser,
      timers: { setInterval: () => 1, clearInterval: () => {} },
    })
    browser.dispatchEvent(new Event("online"))
    await settle()
    expect(retries).toBe(0)
    stop()
  }
})
