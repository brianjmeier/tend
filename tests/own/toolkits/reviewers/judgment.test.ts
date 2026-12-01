import { describe, expect, test } from "bun:test"

import reviewers from "./index"
import { POST_OR_HOLD } from "./judgment"

const sentences = (text: string): readonly string[] => text.replace(/\s+/g, " ").trim().split(/(?<=[.:])\s(?=[A-Z])/)

describe("the Reviewer's judgment skill", () => {
  test("is the text that passed the weak-model trial, word for word", () => {
    const all = sentences(POST_OR_HOLD)
    expect([POST_OR_HOLD.split(/\s+/).filter((word) => word !== "").length, all[0], all.at(-1)]).toEqual([251, "You decide this yourself.", "Review as closely as the brief says, and post as usual."])
  })

  test("is carried by the Reviewer the toolkit hands, as post-or-hold", () => {
    expect(reviewers.parts["reviewer"]?.skills.map((skill) => String(skill.name))).toEqual(["post-or-hold"])
  })
})
