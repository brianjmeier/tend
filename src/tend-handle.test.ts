import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { ContextRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"
import { makeTendHandle } from "./tend-handle"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const openSeededWriter = async (): Promise<StateWriter> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-handle-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [bareContext("pr-babysitters")],
  }))
  return writer
}

describe("tend.draw", () => {
  test("a draw lands in the context's region slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ stacks: [["PR #15"]] })
    expect(writer.current().contexts[0].draw).toEqual({ stacks: [["PR #15"]] })
    await writer.close()
  })

  test("last write wins on the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw({ pass: 2 })
    expect(writer.current().contexts[0].draw).toEqual({ pass: 2 })
    await writer.close()
  })

  test("drawing null clears the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw(null)
    expect(writer.current().contexts[0].draw).toBeNull()
    await writer.close()
  })

  test("the document keeps its own copy — the author's object stays the author's", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    const mine = { count: 1 }
    await tend.draw(mine)
    mine.count = 2
    expect(writer.current().contexts[0].draw).toEqual({ count: 1 })
    // And the author's own object was not frozen by the writer.
    expect(Object.isFrozen(mine)).toBe(false)
    await writer.close()
  })

  test("a value JSON cannot carry is refused, naming the path", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await expect(
      tend.draw({ sessions: [{ onClick: () => {} }] }),
    ).rejects.toThrow(/sessions\[0\]\.onClick/)
    await writer.close()
  })

  test("a cycle is refused speakably, not with a stack overflow", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    await expect(tend.draw(cycle)).rejects.toThrow(/JSON/)
    await writer.close()
  })

  test("drawing to a context that is not on the canvas is a speakable error", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "gone", writer })
    await expect(tend.draw({ any: "thing" })).rejects.toThrow(/gone/)
    await writer.close()
  })

  test("a draw queued before revocation still checks its lease at commit", async () => {
    const writer = await openSeededWriter()
    let revoked = false
    const tend = makeTendHandle({
      contextId: "pr-babysitters",
      writer,
      revoked: () => revoked,
    })

    const drawing = tend.draw({ stale: true })
    revoked = true

    await expect(drawing).rejects.toThrow(/retired activation/)
    expect(writer.current().contexts[0].draw).toBeNull()
    await writer.close()
  })
})

describe("session verbs before sessions land", () => {
  test("each answers honestly that it is not built", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await expect(
      tend.sessions.spawn({ displayName: "PR #15", launch: { executable: "sh" } }),
    ).rejects.toThrow(/not built/)
    await expect(tend.sessions.kill("s")).rejects.toThrow(/not built/)
    await expect(tend.sessions.revive("s")).rejects.toThrow(/not built/)
    await expect(tend.sessions.move("s", "c")).rejects.toThrow(/not built/)
    await expect(tend.sessions.draw("s", {})).rejects.toThrow(/not built/)
    await writer.close()
  })
})
