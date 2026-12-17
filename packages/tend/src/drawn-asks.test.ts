import { describe, expect, test } from "bun:test"

import { AskId } from "../../protocol/src/index"
import { bindingOf, type KnownAsk } from "./drawn-asks"

const known = (id: string, open: boolean): KnownAsk => ({ id: AskId.spelled(id), key: "first-dashboard", open })

describe("an Ask drawn again under its key", () => {
  test("keeps the open ask under that key, whether or not the board draws it", () => {
    expect([bindingOf([], known("ask-1", true)), bindingOf([known("ask-0", false)], known("ask-1", true))]).toEqual([
      { kind: "keep", ask: AskId.spelled("ask-1") },
      { kind: "keep", ask: AskId.spelled("ask-1") },
    ])
  })

  test("keeps an answered ask the board already shows, so a redrawn note never asks it again", () => {
    expect(bindingOf([known("ask-0", false)], null)).toEqual({ kind: "keep", ask: AskId.spelled("ask-0") })
  })

  test("is raised as a new ask when no ask under its key is open or shown", () => {
    expect(bindingOf([], null)).toEqual({ kind: "raise" })
  })
})
