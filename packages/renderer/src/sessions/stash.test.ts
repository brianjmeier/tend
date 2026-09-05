import { describe, expect, test } from "bun:test"

import { stashRestore, stashToggle } from "./stash"

describe("the draft stash", () => {
  test("⌘S parks the words; ⌘S on an empty composer pops the latest back", () => {
    expect(stashToggle("park me", ["older"])).toEqual({ draft: "", stash: ["older", "park me"] })
    expect(stashToggle("  ", ["older", "newer"])).toEqual({ draft: "newer", stash: ["older"] })
    expect(stashToggle("", [])).toEqual({ draft: "", stash: [] })
  })

  test("restoring a chip over a draft swaps rather than clobbers", () => {
    expect(stashRestore("", ["a", "b"], 0)).toEqual({ draft: "a", stash: ["b"] })
    expect(stashRestore("typing", ["a", "b"], 1)).toEqual({ draft: "b", stash: ["a", "typing"] })
    expect(stashRestore("typing", ["a"], 4)).toEqual({ draft: "typing", stash: ["a"] })
  })
})
