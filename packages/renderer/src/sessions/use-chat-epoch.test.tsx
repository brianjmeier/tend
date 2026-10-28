import "../../test-support/test-dom"
import { expect, test } from "bun:test"
import type { TendChatPort, TendChatStreamLine } from "../../../protocol/src/client"
import { createChatController } from "../chat/chat-session"
import { testClock } from "../../../protocol/src/test-clock"
import { paletteOf } from "./use-chat"

const port = () => {
  let emit!: (line: TendChatStreamLine) => void
  const chat: TendChatPort = {
    subscribe: (_id, handlers) => { emit = handlers.onLine; return () => {} },
    transcript: async () => ({}), draft: async () => {}, prompt: async () => ({ turn: "started" }),
    fork: async () => { throw new Error("Fork is unavailable in this fixture.") }, abort: async () => {}, withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {}, respond: async () => {}, configure: async () => {},
    programs: async () => ({ currentProgram: "", programs: [] }),
  }
  return { chat, emit: (line: TendChatStreamLine) => emit(line) }
}

const described = (commands: unknown[]) => ({
  settings: [], commands: [], chips: [],
  detail: { commands: { commands } },
})

test("a revived process does not claim its predecessor's registered guidance", () => {
  const w = port()
  const controller = createChatController(w.chat, "sess-1", { schedule: run => run(), timers: testClock({ startsAt: 0 }), mintId: () => "invocation" })
  try {
    w.emit({ kind: "hello", epoch: 1 })
    w.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", items: [], program: described([
      { name: "skill:old-preferences", source: "skill", sourceInfo: { path: "/state/conversations/sess-1.launch-files/hash-tend-pairing.md" } },
    ]) } })
    expect(paletteOf(controller.getModel().program).guidance?.line).toContain("old-preferences")
    w.emit({ kind: "hello", epoch: 2 })
    expect(paletteOf(controller.getModel().program).guidance).toBeNull()
    expect(JSON.stringify(controller.getModel().program)).not.toContain("old-preferences")
    w.emit({ kind: "snapshot", state: { epoch: 2, revision: 1, status: "idle", items: [], program: described([]) } })
    expect(paletteOf(controller.getModel().program).guidance?.line).toContain("No skill guidance is registered")
  } finally { controller.stop() }
})

test("a replacement controller carries only what its own stream described", () => {
  const first = port()
  const one = createChatController(first.chat, "sess-1", { schedule: run => run(), timers: testClock({ startsAt: 0 }), mintId: () => "invocation" })
  const replacement = createChatController(port().chat, "sess-2", { schedule: run => run(), timers: testClock({ startsAt: 0 }), mintId: () => "invocation" })
  try {
    first.emit({ kind: "hello", epoch: 1 })
    first.emit({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", items: [], program: described([]) } })
    expect(paletteOf(one.getModel().program).guidance?.line).toContain("No skill guidance is registered")
    expect(paletteOf(replacement.getModel().program).guidance).toBeNull()
  } finally { one.stop(); replacement.stop() }
})
