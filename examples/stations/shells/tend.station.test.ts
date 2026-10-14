import { describe, expect, test } from "bun:test"
import type { Tend } from "tend"

import station, { plainLoginShell } from "./tend.station"

describe("the Shells station", () => {
  test("offers one action that opens one plain login shell", async () => {
    const spawned: unknown[] = []
    const tend = {
      sessions: {
        spawn: async (input: unknown) => {
          spawned.push(input)
          return { id: "shell-1" }
        },
      },
    } as unknown as Tend

    expect(station.id).toBe("shells")
    expect(station.title).toBe("Shells")
    expect(Object.keys(station.actions ?? {})).toEqual(["open-shell"])
    expect(station.actions?.["open-shell"]?.description).toBe(
      "Open a plain shell session.",
    )

    const result = await station.actions?.["open-shell"]?.run(
      tend,
      undefined as never,
      { machine: "local", id: "shells", title: "Shells", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: { kind: "not-requested" } },
    )

    expect(spawned).toEqual([
      { displayName: "Shell", launch: plainLoginShell },
    ])
    expect(result).toEqual({ id: "shell-1" })
  })
})
