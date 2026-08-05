import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import context, { plainLoginShell } from "./tend.context"

describe("the Shells context", () => {
  test("offers one command that opens one plain login shell", async () => {
    const spawned: unknown[] = []
    const tend = {
      sessions: {
        spawn: async (input: unknown) => {
          spawned.push(input)
          return { id: "shell-1" }
        },
      },
    } as unknown as Tend

    expect(context.id).toBe("shells")
    expect(context.title).toBe("Shells")
    expect(Object.keys(context.commands ?? {})).toEqual(["open-shell"])
    expect(context.commands?.["open-shell"]?.description).toBe(
      "Open a plain shell session.",
    )

    const result = await context.commands?.["open-shell"]?.run(
      tend,
      undefined as never,
      { id: "shells", title: "Shells", sessions: [] },
    )

    expect(spawned).toEqual([
      { displayName: "Shell", launch: plainLoginShell },
    ])
    expect(result).toEqual({ id: "shell-1" })
  })
})
