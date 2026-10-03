import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import { createFakeTendClient } from "../../../protocol/src/client"
import { testClock } from "../../../protocol/src/test-clock"
import { installPhoneConnection, PHONE_HEARTBEAT_MS } from "./phone-connection"

const settle = () => new Promise<void>(resolve => setImmediate(resolve))
const visiblePage = () => Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState })

test("a visible, restored, or online phone reopens immediately and heartbeats on its supplied clock", async () => {
  const clock = testClock({ startsAt: 0 })
  let retries = 0
  let beats = 0
  const page = visiblePage()
  const browser = new EventTarget()
  const stop = installPhoneConnection({
    client: createFakeTendClient({ status: "connecting" }, { retry: async () => { retries += 1 } }),
    heartbeat: async () => { beats += 1 },
    page, browser, timers: clock.timers,
  })
  await clock.advance(PHONE_HEARTBEAT_MS - 1)
  expect(beats).toBe(0)
  await clock.advance(1)
  expect(beats).toBe(1)
  browser.dispatchEvent(new Event("online"))
  browser.dispatchEvent(new Event("pageshow"))
  page.dispatchEvent(new Event("visibilitychange"))
  await settle()
  expect(retries).toBe(3)
  expect(beats).toBe(4)
  stop()
  await clock.advance(PHONE_HEARTBEAT_MS)
  browser.dispatchEvent(new Event("online"))
  await settle()
  expect(retries).toBe(3)
  expect(beats).toBe(4)
  expect(clock.armed()).toBe(0)
})

test("pairing and build-skew failures remain terminal on resume", async () => {
  for (const code of ["device-unpaired", "daemon-build-skew"] as const) {
    const clock = testClock({ startsAt: 0 })
    let retries = 0
    const page = visiblePage()
    const browser = new EventTarget()
    const stop = installPhoneConnection({
      client: createFakeTendClient({ status: "unavailable", issue: { code, message: code } }, { retry: async () => { retries += 1 } }),
      heartbeat: async () => {},
      page, browser, timers: clock.timers,
    })
    browser.dispatchEvent(new Event("online"))
    await settle()
    expect(retries).toBe(0)
    stop()
    expect(clock.armed()).toBe(0)
  }
})
