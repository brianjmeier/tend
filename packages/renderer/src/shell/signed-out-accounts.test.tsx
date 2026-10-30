import { afterEach, expect, test } from "bun:test"

import type { AgentPolicyListing } from "../../../protocol/src/agents-wire"
import { testClock } from "../../../protocol/src/test-clock"
import { act, cleanup, render } from "../../test-support/render"
import { SIGNED_OUT_READ_MS, useSignedOutAccount } from "./signed-out-accounts"

afterEach(cleanup)

const listingWith = (exhausted: { window: string; until: string | null } | undefined): AgentPolicyListing => ({
  hosts: [{ machine: "local", accounts: [{ program: "claude-code", name: "work", state: "unknown", ...(exhausted === undefined ? {} : { exhausted }) }] }],
  unreachable: [],
} as unknown as AgentPolicyListing)

test("an account marked signed out is heard at once and on the next read; a spent limit is not a sign-out", async () => {
  const clock = testClock({ startsAt: 0 })
  let listing = listingWith(undefined)
  const seen: boolean[] = []
  const read = async () => listing
  function Probe() {
    seen.push(useSignedOutAccount(read, "k", true, clock.timers))
    return null
  }
  render(<Probe />)
  await act(async () => { await Promise.resolve() })
  expect(seen.at(-1)).toBe(false)

  listing = listingWith({ window: "five_hour", until: null })
  await act(async () => { await clock.advance(SIGNED_OUT_READ_MS) })
  expect(seen.at(-1)).toBe(false)

  listing = listingWith({ window: "signed_out", until: null })
  await act(async () => { await clock.advance(SIGNED_OUT_READ_MS) })
  expect(seen.at(-1)).toBe(true)
})
