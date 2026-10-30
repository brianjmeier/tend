import { afterEach, expect, test } from "bun:test"

import type { AgentPolicyListing } from "../../../protocol/src/agents-wire"
import { act, cleanup, render } from "../../test-support/render"
import { useSignedOutAccount } from "./signed-out-accounts"

afterEach(cleanup)

const listingWith = (exhausted: { window: string; until: string | null } | undefined): AgentPolicyListing => ({
  hosts: [{ machine: "local", accounts: [{ program: "claude-code", name: "work", state: "unknown", ...(exhausted === undefined ? {} : { exhausted }) }] }],
  unreachable: [],
} as unknown as AgentPolicyListing)

test("an account marked signed out is heard at once and whenever the questions change; a spent limit is not a sign-out", async () => {
  let listing = listingWith(undefined)
  const seen: boolean[] = []
  const read = async () => listing
  function Probe({ asks }: { readonly asks: string }) {
    seen.push(useSignedOutAccount(read, asks, true))
    return null
  }
  const view = render(<Probe asks="a" />)
  await act(async () => { await Promise.resolve() })
  expect(seen.at(-1)).toBe(false)

  listing = listingWith({ window: "five_hour", until: null })
  view.rerender(<Probe asks="b" />)
  await act(async () => { await Promise.resolve() })
  expect(seen.at(-1)).toBe(false)

  listing = listingWith({ window: "signed_out", until: null })
  view.rerender(<Probe asks="c" />)
  await act(async () => { await Promise.resolve() })
  expect(seen.at(-1)).toBe(true)
})
