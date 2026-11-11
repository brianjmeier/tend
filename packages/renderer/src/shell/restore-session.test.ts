import { describe, expect, test } from "bun:test"

import { restoreAndOpen } from "./restore-session"

describe("restoring an archived session", () => {
  test("restores it, then opens it", async () => {
    const steps: string[] = []
    await restoreAndOpen({ restore: async (id) => { steps.push(`restore ${id}`) } }, "s1", (id) => steps.push(`open ${id}`))
    expect(steps).toEqual(["restore s1", "open s1"])
  })

  test("a refused restore opens nothing", async () => {
    const opened: string[] = []
    const restoring = restoreAndOpen({ restore: async () => { throw new Error("The station is gone.") } }, "s1", (id) => opened.push(id))
    await expect(restoring).rejects.toThrow("The station is gone.")
    expect(opened).toEqual([])
  })
})
