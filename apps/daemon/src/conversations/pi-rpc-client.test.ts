import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  PiRpcRefusal,
  spawnPiRpc,
  type PiEvent,
  type PiRpcClient,
} from "./pi-rpc-client"

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const scratch = mkdtempSync(join(tmpdir(), "tend-pi-rpc-"))
let sessionCounter = 0
const sessionPath = (): string =>
  join(scratch, `session-${(sessionCounter += 1)}.jsonl`)

const clients: PiRpcClient[] = []
const spawnFake = async (
  session: string,
  extra: string[] = [],
): Promise<PiRpcClient> => {
  const client = await spawnPiRpc({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", session, ...extra],
  })
  clients.push(client)
  return client
}

/** Collects events from now on and answers the first one a predicate
 *  accepts — with a deadline, because a hung test poisons the whole run. */
const eventCollector = (client: PiRpcClient) => {
  const seen: PiEvent[] = []
  const waiters: {
    predicate: (event: PiEvent) => boolean
    resolve: (event: PiEvent) => void
  }[] = []
  client.events((event) => {
    seen.push(event)
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index]!.predicate(event)) {
        const [waiter] = waiters.splice(index, 1)
        waiter!.resolve(event)
      }
    }
  })
  return {
    seen,
    next: (predicate: (event: PiEvent) => boolean, timeoutMs = 5_000) => {
      const already = seen.find(predicate)
      if (already !== undefined) return Promise.resolve(already)
      return new Promise<PiEvent>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("the awaited event never arrived")),
          timeoutMs,
        )
        waiters.push({
          predicate,
          resolve: (event) => {
            clearTimeout(timer)
            resolve(event)
          },
        })
      })
    },
  }
}

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.kill()
    await client.exited
  }
})

describe("spawnPiRpc against fake-pi", () => {
  test("abort leaves a queued follow-up for the next normal turn", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "sleep" })
    await client.request({ type: "prompt", message: "queued answer", streamingBehavior: "followUp" })
    await client.request({ type: "abort" })

    // The response follows all synchronous abort events in the RPC stream.
    const stopped = await client.request({ type: "get_messages" })
    expect(JSON.stringify(stopped.data)).toContain("(aborted)")
    expect(JSON.stringify(stopped.data)).not.toContain("queued answer")
    expect(events.seen.filter(event => event.type === "agent_start")).toHaveLength(1)

    await client.request({ type: "prompt", message: "resume normally" })
    const resumed = await client.request({ type: "get_messages" })
    expect(JSON.stringify(resumed.data)).toContain("You said: resume normally")
    expect(JSON.stringify(resumed.data)).toContain("You said: queued answer")
  })

  test("direct follow_up while idle queues until an ordinary prompt runs", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "follow_up", message: "queued while idle" })
    const idle = await client.request({ type: "get_messages" })
    expect(idle.data).toEqual({ messages: [] })
    expect(events.seen.some(event => event.type === "agent_start")).toBe(false)

    await client.request({ type: "prompt", message: "start normally" })
    const completed = await client.request({ type: "get_messages" })
    expect(JSON.stringify(completed.data)).toContain("You said: queued while idle")
  })

  test("one prompt end-to-end: ack, streamed events, settle, transcript", async () => {
    const session = sessionPath()
    const client = await spawnFake(session)
    const events = eventCollector(client)

    const ack = await client.request({ type: "prompt", message: "hello there" })
    expect(ack.success).toBe(true)

    await events.next((event) => event.type === "agent_settled")
    const kinds = events.seen.map((event) => event.type)
    expect(kinds).toContain("agent_start")
    expect(kinds).toContain("message_update")
    expect(kinds.indexOf("agent_end")).toBeLessThan(
      kinds.indexOf("agent_settled"),
    )

    const messages = await client.request({ type: "get_messages" })
    expect(messages.success).toBe(true)
    const list = (messages.data as { messages: { role: string }[] }).messages
    expect(list.map((message) => message.role)).toEqual(["user", "assistant"])
    expect(JSON.stringify(list)).toContain("You said: hello there")
  })

  test("the scripted edit streams cumulative partials and lands details.diff", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)

    await client.request({ type: "prompt", message: "make an edit" })
    const end = await events.next(
      (event) => event.type === "tool_execution_end",
    )

    const result = end.result as { details?: { diff?: string } }
    expect(result.details?.diff).toContain("+recordSpawn(token)")
    const partials = events.seen
      .filter((event) => event.type === "tool_execution_update")
      .map(
        (event) =>
          (event.partialResult as { content: [{ text: string }] }).content[0]
            .text,
      )
    /* CUMULATIVE — each partial replaces the last, so the last one is the
       longest, not the concatenation. */
    expect(partials).toEqual(["editing…", "editing… still"])
  })

  test("a confirm blocks the turn until the answer is relayed", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)

    await client.request({ type: "prompt", message: "ask me first" })
    const ask = await events.next(
      (event) => event.type === "extension_ui_request",
    )
    expect(ask.method).toBe("confirm")
    expect(
      events.seen.some((event) => event.type === "agent_settled"),
    ).toBe(false)

    client.notify({
      type: "extension_ui_response",
      id: ask.id as string,
      confirmed: true,
    })
    await events.next((event) => event.type === "agent_settled")

    const messages = await client.request({ type: "get_messages" })
    expect(JSON.stringify(messages.data)).toContain("You said yes.")
  })

  test("get_entries answers a durable cursor that goes quiet at the leaf", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "hello" })
    await events.next((event) => event.type === "agent_settled")

    const whole = await client.request({ type: "get_entries" })
    const { entries, leafId } = whole.data as {
      entries: unknown[]
      leafId: string
    }
    expect(entries.length).toBeGreaterThan(0)

    const after = await client.request({ type: "get_entries", since: leafId })
    expect((after.data as { entries: unknown[] }).entries).toEqual([])
  })

  test("the session file is the durable record: a new child resumes it whole", async () => {
    const session = sessionPath()
    const first = await spawnFake(session)
    const events = eventCollector(first)
    await first.request({ type: "prompt", message: "remember this" })
    await events.next((event) => event.type === "agent_settled")
    first.kill()
    await first.exited

    const second = await spawnFake(session)
    const messages = await second.request({ type: "get_messages" })
    expect(JSON.stringify(messages.data)).toContain("You said: remember this")
  })

  test("a throwing listener does not tear the stream for anyone else", async () => {
    const client = await spawnFake(sessionPath())
    client.events(() => {
      throw new Error("a listener's own bug")
    })
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "hello" })
    await events.next((event) => event.type === "agent_settled")
    const state = await client.request({ type: "get_state" })
    expect(state.success).toBe(true)
  })

  test("events before the first subscriber replay to it whole, in order", async () => {
    const client = await spawnFake(sessionPath())
    await client.request({ type: "prompt", message: "hello" })
    /* The tape plays with no one listening. */
    await new Promise((resolve) => setTimeout(resolve, 300))
    const events = eventCollector(client)
    await events.next((event) => event.type === "agent_settled", 2_000)
    const kinds = events.seen.map((event) => event.type)
    expect(kinds.indexOf("agent_start")).toBeGreaterThanOrEqual(0)
    expect(kinds.indexOf("agent_start")).toBeLessThan(
      kinds.indexOf("agent_settled"),
    )
  })

  test("an old pi is refused speakably at the probe, not discovered later", async () => {
    const attempt = spawnPiRpc({
      executable: "bun",
      args: [FAKE_PI, "--session", sessionPath(), "--old"],
    })
    await expect(attempt).rejects.toThrow(PiRpcRefusal)
    const again = spawnPiRpc({
      executable: "bun",
      args: [FAKE_PI, "--session", sessionPath(), "--old"],
    })
    await expect(again).rejects.toThrow(/0\.84/)
  })

  test("a program that cannot start refuses with the system's sentence", async () => {
    await expect(
      spawnPiRpc({
        executable: "/nonexistent/definitely-not-pi",
        args: [],
      }),
    ).rejects.toThrow(PiRpcRefusal)
  })

  test("death settles everything: exited resolves, pending requests answer false", async () => {
    const client = await spawnFake(sessionPath())
    /* "sleep" never settles, so this request's turn is still open when the
       child dies. The request itself was acked; the NEXT one hangs. */
    await client.request({ type: "prompt", message: "sleep" })
    const pending = client.request({ type: "get_messages" }, { timeoutMs: 30_000 })
    /* Give the write a beat, then kill mid-flight. */
    client.kill()
    const exit = await client.exited
    expect(exit.code).not.toBe(0)

    const answer = await pending
    /* Either pi answered before dying or the death answered for it —
       both are honest; a hang is the only wrong outcome. */
    expect(typeof answer.success).toBe("boolean")

    const afterDeath = await client.request({ type: "get_state" })
    expect(afterDeath.success).toBe(false)
    expect(afterDeath.error).toMatch(/exited/)
  })
})

describe("spawnPiRpc against the real pi", () => {
  /* No tokens are spent: the probe and get_commands never call a model.
     Skipped where pi is not installed (CI, fresh boxes). `--model-profile
     sub` because pi refuses to boot rpc mode with an unauthenticated
     default profile, and sub (openai-codex OAuth) is the one that is
     authenticated wherever this repo's owner runs tests. */
  const piPath = Bun.which("pi")
  test.skipIf(piPath === null)(
    "the probe passes and the command palette answers",
    async () => {
      const client = await spawnPiRpc({
        executable: piPath!,
        args: ["--mode", "rpc", "--session", sessionPath(), "--model-profile", "sub"],
      })
      clients.push(client)
      const commands = await client.request({ type: "get_commands" })
      expect(commands.success).toBe(true)
    },
    20_000,
  )
})
