import { expect, test } from "bun:test"

import { accountRow, signInStatus } from "./accounts"
import { decodedOr } from "./decode"

test("a spent account from an older daemon, sent with no word on guessing, reads as a known end", () => {
  expect(decodedOr(accountRow, { kind: "own", spent: { window: "five_hour", until: "2026-01-05T10:00:00.000Z", reason: null } }, { kind: "own", spent: null })).toEqual({
    kind: "own",
    spent: { window: "five_hour", until: "2026-01-05T10:00:00.000Z", end: "known", reason: null },
  })
})

test("a failed sign-in from an older daemon, sent without its printed lines, reads with none", () => {
  const otherwise = { kind: "waiting" } as const
  expect([decodedOr(signInStatus, { kind: "failed", why: "That code was not accepted." }, otherwise), decodedOr(signInStatus, { kind: "failed", why: "That code was not accepted.", said: ["Bad Request"] }, otherwise)]).toEqual([
    { kind: "failed", why: "That code was not accepted.", said: [] },
    { kind: "failed", why: "That code was not accepted.", said: ["Bad Request"] },
  ])
})
