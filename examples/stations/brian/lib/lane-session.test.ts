import { describe, expect, test } from "bun:test"

import { continueSession, relaySaid, sessionOfProvided } from "./lane-session"
import type { Session } from "./lanes/memory"

const archived: Session = { id: "sess-a", running: false, heldBy: null, checkout: "/clones/a", startedAt: 1, lastActiveAt: 2, offBoard: true }

describe("sessionOfProvided", () => {
	test("a conversation restored from the archive is on the board again: nothing restores it twice", () => {
		expect(sessionOfProvided({ id: "sess-a", how: "restored" }, archived, 9)).toEqual({ session: { id: "sess-a", running: false, heldBy: null, checkout: "/clones/a", startedAt: 1, lastActiveAt: 2 }, isNew: false })
	})

	test("one the daemon found on the board is on it, whatever the memory said", () => {
		expect(sessionOfProvided({ id: "sess-a", how: "found" }, archived, 9).session.offBoard).toBeUndefined()
	})
})

const recording = () => {
  const calls: unknown[] = []
  return {
    calls,
    sessions: {
      send: async (input: unknown) => { calls.push(["send", input]) },
      relay: async (input: unknown) => { calls.push(["relay", input]) },
      prompt: async (input: unknown) => { calls.push(["prompt", input]) },
      revive: async (id: string, options: { then: "words" }) => { calls.push(["revive", id, options.then]) },
    },
  }
}

describe("continueSession", () => {
  test("a resting session hears the words as queued mail carrying the lane's tags; a running one as a follow-up prompt", async () => {
    const resting = recording()
    await continueSession(resting.sessions, { id: "s-1", running: false }, "Pick it up.", ["brief"], "key-1")
    expect(resting.calls).toEqual([["send", { id: "s-1", body: "Pick it up.", delivery: "queue", requestId: expect.stringMatching(/^key-1-/), tags: ["brief"] }]])

    const running = recording()
    await continueSession(running.sessions, { id: "s-1", running: true }, "Pick it up.", ["brief"], "key-1")
    expect(running.calls).toEqual([["prompt", { id: "s-1", message: "Pick it up.", delivery: "queue", recall: null, requestId: expect.stringMatching(/^key-1-/) }]])
  })

  test("words with no tags go untagged", async () => {
    const resting = recording()
    await continueSession(resting.sessions, { id: "s-1", running: false }, "Still there?", [], "key-2")
    expect(resting.calls).toEqual([["send", { id: "s-1", body: "Still there?", delivery: "queue", requestId: expect.stringMatching(/^key-2-/) }]])
  })
})

describe("relaySaid", () => {
  test("the person's words are his own prompt, kept in his sent history; a resting session is revived to hear them, not to continue", async () => {
    const resting = recording()
    await relaySaid(resting.sessions, { id: "s-1", isAlive: false }, { text: "keep both", by: "user" }, "key-3")
    expect(resting.calls).toEqual([["revive", "s-1", "words"], ["prompt", { id: "s-1", message: "keep both", delivery: "queue", recall: "keep both", requestId: "key-3" }]])

    const alive = recording()
    await relaySaid(alive.sessions, { id: "s-1", isAlive: true }, { text: "keep both", by: "user" }, "key-3")
    expect(alive.calls).toEqual([["prompt", { id: "s-1", message: "keep both", delivery: "queue", recall: "keep both", requestId: "key-3" }]])
  })

  test("an agent's words are mail signed as that agent, never a prompt in the person's voice", async () => {
    const alive = recording()
    await relaySaid(alive.sessions, { id: "s-1", isAlive: true }, { text: "keep both", by: "agent", callsign: "amber-otter" }, "key-4")
    expect(alive.calls).toEqual([["relay", { id: "s-1", body: "keep both", delivery: "queue", requestId: "key-4", said: { kind: "agent", session: "amber-otter" } }]])
  })

  test("words the station wrote are its own mail", async () => {
    const alive = recording()
    await relaySaid(alive.sessions, { id: "s-1", isAlive: true }, { text: "Squash #3902.", by: "station" }, "key-5")
    expect(alive.calls).toEqual([["send", { id: "s-1", body: "Squash #3902.", delivery: "queue", requestId: "key-5" }]])
  })
})

const mailbox = () => {
  const kept = new Map<string, string>()
  const heard: string[] = []
  const admit = (requestId: string, words: string) => {
    const previous = kept.get(requestId)
    if (previous !== undefined && previous !== words) throw new Error("The request changed on retry.")
    if (previous === undefined) heard.push(words)
    kept.set(requestId, words)
  }
  return {
    heard,
    sessions: {
      send: async (input: { body: string; requestId: string }) => { admit(input.requestId, input.body) },
      prompt: async (input: { message: string; requestId?: string }) => { admit(input.requestId ?? crypto.randomUUID(), input.message) },
      revive: async () => {},
    },
  }
}

describe("one logical send", () => {
  for (const running of [false, true]) {
    test(`${running ? "a running" : "a resting"} session hears a retried send once, and the same send with other words as words of its own`, async () => {
      const { heard, sessions } = mailbox()
      await continueSession(sessions, { id: "s-1", running }, "Fix it.", ["brief"], "brief-s-1-10")
      await continueSession(sessions, { id: "s-1", running }, "Fix it.", ["brief"], "brief-s-1-10")
      await continueSession(sessions, { id: "s-1", running }, "Fix it, now at head 2.", ["brief"], "brief-s-1-10")
      expect(heard).toEqual(["Fix it.", "Fix it, now at head 2."])
    })
  }
})
