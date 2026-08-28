/**
 * The wire contract, pinned: every session verb names its session `id`,
 * never `sessionId` — the daemon's procedures know no other key, and a
 * client that speaks another gets a 400 it cannot phrase as anything but
 * silence. Both renderers' clients are exercised verb by verb, so the two
 * doors can never drift apart on what a key is called again.
 */

import { describe, expect, test } from "bun:test"

import "./test-dom"

import type { TendSessionVerbsPort } from "./client"
import { createLiveTendClient } from "./live-client"
import { createTauriTendClient } from "./tauri-client"

/* The calls every verb must make, with the exact keys each body carries. */
const verbCalls: readonly {
  readonly name: string
  readonly path: string
  readonly keys: readonly string[]
  readonly invoke: (sessions: TendSessionVerbsPort) => Promise<unknown>
}[] = [
  {
    name: "kill",
    path: "/v1/rpc/sessions.kill",
    keys: ["id"],
    invoke: (sessions) => sessions.kill("sess-1"),
  },
  {
    name: "revive",
    path: "/v1/rpc/sessions.revive",
    keys: ["id"],
    invoke: (sessions) => sessions.revive("sess-1"),
  },
  {
    name: "move",
    path: "/v1/rpc/sessions.move",
    keys: ["id", "contextId"],
    invoke: (sessions) => sessions.move("sess-1", "workers"),
  },
  {
    name: "archive",
    path: "/v1/rpc/sessions.archive",
    keys: ["id"],
    invoke: (sessions) => sessions.archive("sess-1"),
  },
  {
    name: "restore",
    path: "/v1/rpc/sessions.restore",
    keys: ["id"],
    invoke: (sessions) => sessions.restore("sess-1"),
  },
  {
    name: "rename",
    path: "/v1/rpc/sessions.rename",
    keys: ["id", "displayName"],
    invoke: (sessions) => sessions.rename("sess-1", "wheel focus ring"),
  },
  {
    name: "send",
    path: "/v1/rpc/sessions.send",
    keys: ["id", "body"],
    invoke: (sessions) => sessions.send("sess-1", "ship it"),
  },
  {
    name: "messages",
    path: "/v1/rpc/sessions.messages",
    keys: ["id", "afterRevision"],
    invoke: (sessions) => sessions.messages("sess-1", 0),
  },
]

const MAILBOX_PAGE = { messages: [], nextRevision: 0 }

describe("board.patch rides both clients whole", () => {
  const input = {
    session: "sess-plan",
    board: "plan",
    ops: [{ op: "select" as const, ids: ["a"] }],
  }

  test("the live harness's client posts the input as given", async () => {
    const requests: { path: string; body: unknown }[] = []
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ path: String(target), body: JSON.parse(String(init?.body ?? "{}")) as unknown })
      return new Response("{}", { status: 200 })
    }) as never
    try {
      await createLiveTendClient().patchBoard(input)
    } finally {
      globalThis.fetch = standingFetch
    }
    expect(requests).toEqual([{ path: "/v1/rpc/board.patch", body: input }])
  })

  test("the shell's client sends the input as given", async () => {
    const requests: { path: string; body: unknown }[] = []
    const client = createTauriTendClient(async (_command, args) => {
      const request = (args as { request: { readonly path: string; readonly body?: number[] } }).request
      requests.push({
        path: request.path,
        body: JSON.parse(new TextDecoder().decode(new Uint8Array(request.body ?? []))) as unknown,
      })
      return { status: 200, contentType: "application/json", body: Array.from(new TextEncoder().encode("{}")) }
    })
    await client.patchBoard(input)
    expect(requests).toEqual([{ path: "/v1/rpc/board.patch", body: input }])
  })
})

describe("the wire keys both clients send", () => {
  test("the live harness's client names every session `id`", async () => {
    const requests: { path: string; body: unknown }[] = []
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      requests.push({
        path: String(input),
        body: JSON.parse(String(init?.body ?? "{}")) as unknown,
      })
      return new Response(JSON.stringify(MAILBOX_PAGE), { status: 200 })
    }) as never
    try {
      const client = createLiveTendClient()
      for (const verb of verbCalls) {
        requests.length = 0
        await verb.invoke(client.sessions)
        const request = requests[0]
        expect(request?.path).toBe(verb.path)
        expect(Object.keys(request?.body as object).sort()).toEqual(
          [...verb.keys].sort(),
        )
      }
    } finally {
      globalThis.fetch = standingFetch
    }
  })

  test("the shell's client names every session `id`", async () => {
    const requests: { path: string; body: unknown }[] = []
    const client = createTauriTendClient(async (command, args) => {
      if (command !== "native_daemon_request") {
        throw new Error(
          `the verbs speak only native_daemon_request, not ${command}`,
        )
      }
      const request = (
        args as {
          request: { readonly path: string; readonly body?: number[] }
        }
      ).request
      requests.push({
        path: request.path,
        body: JSON.parse(
          new TextDecoder().decode(new Uint8Array(request.body ?? [])),
        ) as unknown,
      })
      /* The bridge reads bytes back. */
      return {
        status: 200,
        contentType: "application/json",
        body: Array.from(new TextEncoder().encode(JSON.stringify(MAILBOX_PAGE))),
      }
    })
    for (const verb of verbCalls) {
      requests.length = 0
      await verb.invoke(client.sessions)
      const request = requests[0]
      expect(request?.path).toBe(verb.path)
      expect(Object.keys(request?.body as object).sort()).toEqual(
        [...verb.keys].sort(),
      )
    }
  })
})
