import { describe, expect, test } from "bun:test"

import { ASK_FOLLOW_WINDOW_MS, createAskFollowThrough } from "./ask-follow-through"

describe("following a secret ask's address", () => {
  test("opens once, only on the renderer that answered the session lately", () => {
    let clock = 1_000
    const follow = createAskFollowThrough(() => clock)
    const ask = { requestId: "r2", open: "https://accounts.google.com/o/oauth2/auth?x=1" }
    /* Nobody answered here: another device pressed Allow. */
    expect(follow.addressToFollow("s1", ask)).toBeUndefined()
    follow.noteAnswered("s1")
    /* Another session's answer is not this session's. */
    expect(follow.addressToFollow("s2", ask)).toBeUndefined()
    expect(follow.addressToFollow("s1", ask)).toBe(ask.open)
    /* Once: the row and the desk both show the ask on this renderer. */
    expect(follow.addressToFollow("s1", ask)).toBeUndefined()
    /* The answer was spent: a retry's fresh address waits for the next. */
    expect(follow.addressToFollow("s1", { requestId: "r3", open: "https://x.test/b" })).toBeUndefined()
    follow.noteAnswered("s1")
    expect(follow.addressToFollow("s1", { requestId: "r3", open: "https://x.test/b" })).toBe("https://x.test/b")
  })

  test("an answer goes stale after the window, and an ask without an address is nothing to follow", () => {
    let clock = 0
    const follow = createAskFollowThrough(() => clock)
    follow.noteAnswered("s1")
    clock = ASK_FOLLOW_WINDOW_MS + 1
    expect(follow.addressToFollow("s1", { requestId: "r1", open: "https://x.test/a" })).toBeUndefined()
    follow.noteAnswered("s1")
    expect(follow.addressToFollow("s1", { requestId: "r1" })).toBeUndefined()
    expect(follow.addressToFollow("s1", null)).toBeUndefined()
    expect(follow.addressToFollow("s1", { requestId: "r1", open: "https://x.test/a" })).toBe("https://x.test/a")
  })
})
