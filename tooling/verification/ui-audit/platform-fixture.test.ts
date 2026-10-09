import { expect, test } from "bun:test"
import { createPageTendClient } from "../../../packages/renderer/src/client/page-client"
import type { TendClientState } from "../../../packages/protocol/src/client"
import { realTimers } from "../../../packages/protocol/src/timers"
import { adaptAuditPlatform } from "./platform-fixture"
import { sameBuild } from "../../../packages/protocol/src/build-version"

test("the owned platform metadata port keeps snapshot identity until the actual client state changes", () => {
  const original = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, fetch: async () => { throw new Error("No network in this proof") }, timers: realTimers, now: Date.now, leaseId: crypto.randomUUID })
  let state: TendClientState = original.getState()
  const adapted = adaptAuditPlatform({ ...original, getState: () => state }, { stationsDirectory: "/private/tmp/owned-stations", initialSources: { available: [], outcome: { status: "incomplete" } } })
  const first = adapted.getState()
  expect(adapted.getState()).toBe(first)
  state = { ...state, settings: { appearance: "dark", stationsDirectory: "/original" } }
  const second = adapted.getState()
  expect(second).not.toBe(first)
  expect(adapted.getState()).toBe(second)
  expect(second.settings?.stationsDirectory).toBe("/private/tmp/owned-stations")
  expect(second.settings?.appearance).toBe("dark")
})
