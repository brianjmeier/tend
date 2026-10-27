import { describe, expect, test } from "bun:test"

import { ASK_FOLLOW_WINDOW_MS, createAskFollowThrough } from "./ask-follow-through"

describe("following a secret ask's address", () => {
  test("notifies a mounted sign-in when the answer is acknowledged after its address arrives", () => {
    const follow = createAskFollowThrough(() => 1_000)
    const ask = { requestId: "next", open: "https://accounts.google.com/authorize" }
    const opened: string[] = []
    const unsubscribe = follow.subscribe(() => {
      const href = follow.addressToFollow("session", ask)
      if (href !== undefined) opened.push(href)
    })
    expect(follow.addressToFollow("session", ask)).toBeUndefined()
    follow.noteAnswered("session")
    expect(opened).toEqual([ask.open])
    unsubscribe()
    follow.noteAnswered("session")
    expect(opened).toEqual([ask.open])
  })
  test("opens once, only on the renderer that answered the session lately", () => {
    let clock = 1_000
    const follow = createAskFollowThrough(() => clock)
    const ask = { requestId: "r2", open: "https://accounts.google.com/o/oauth2/auth?x=1" }
    expect(follow.addressToFollow("s1", ask)).toBeUndefined()
    follow.noteAnswered("s1")
    expect(follow.addressToFollow("s2", ask)).toBeUndefined()
    expect(follow.addressToFollow("s1", ask)).toBe(ask.open)
    expect(follow.addressToFollow("s1", ask)).toBeUndefined()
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

  test("an open the opener refuses is not final: the ask stays unfollowed until an opener takes it, then opens exactly once", () => {
    const follow = createAskFollowThrough(() => 1_000)
    const ask = { requestId: "refused", open: "https://accounts.google.com/o/oauth2/auth?z" }
    const tried: string[] = []
    const refuses = (href: string) => { tried.push(href); return false }
    const takes = (href: string) => { tried.push(`taken ${href}`); return true }
    follow.noteAnswered("s1")
    follow.follow("s1", ask, refuses)
    expect(tried).toEqual([ask.open])
    follow.follow("s1", ask, takes)
    follow.follow("s1", ask, takes)
    expect(tried).toEqual([ask.open, `taken ${ask.open}`])
  })
})
