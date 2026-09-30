/**
 * The wire contract, pinned: a procedure targeting one session names it
 * `id`, never `sessionId`, while collection procedures carry an empty body.
 * Both renderers' clients are exercised procedure by procedure so the two
 * doors cannot drift apart on request shape.
 */

import { describe, expect, test } from "bun:test"

import "../../test-support/test-dom"

import type { TendSessionVerbsPort } from "../../../protocol/src/client"
import { createPageTendClient } from "../client/page-client"
import { createTauriTendClient } from "../../../../apps/desktop/src/tauri-client"

/* The calls every session procedure must make, with each body's exact keys. */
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
    keys: ["id", "stationId"],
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
    name: "delete",
    path: "/v1/rpc/sessions.delete",
    keys: ["id"],
    invoke: (sessions) => sessions.delete("sess-1"),
  },
  {
    name: "deleteArchived",
    path: "/v1/rpc/sessions.deleteArchived",
    keys: [],
    invoke: (sessions) => sessions.deleteArchived(),
  },
  {
    name: "rename",
    path: "/v1/rpc/sessions.rename",
    keys: ["id", "displayName", "subtitle", "refs"],
    invoke: (sessions) => sessions.rename("sess-1", { displayName: "wheel focus ring", subtitle: null, refs: [{ kind: "pr", id: "41" }] }),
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

const WIRE_ANSWER = { messages: [], nextRevision: 0, deleted: 0, skipped: 0 }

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
      await createPageTendClient().patchBoard(input)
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

describe("the wire bodies both clients send", () => {
  test("the client archive decoder preserves optional string subtitles and refuses null", async () => {
    const answers: unknown[] = [
      { sessions: [{ stationId: "work", id: "one", displayName: "One", subtitle: "Second line" }, { stationId: "work", id: "two", displayName: "Two" }], unreachable: [] },
      { sessions: [{ stationId: "work", id: "bad", displayName: "Bad", subtitle: null }], unreachable: [] },
    ]
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify(answers.shift()), { status: 200 })) as never
    try {
      const client = createPageTendClient()
      await expect(client.sessions.archived()).resolves.toEqual([
        { stationId: "work", id: "one", displayName: "One", subtitle: "Second line" },
        { stationId: "work", id: "two", displayName: "Two" },
      ])
      await expect(client.sessions.archived()).rejects.toThrow("malformed archived-sessions list")
    } finally {
      globalThis.fetch = standingFetch
    }
  })

  test("the client archive decoder keeps a session's refs and refuses a ref it cannot read", async () => {
    const onPr = { kind: "pr", id: "41", url: "https://github.com/o/r/pull/41", target: { station: "prs", desk: "41" } }
    const answers: unknown[] = [
      { sessions: [{ stationId: "work", id: "one", displayName: "One", refs: [onPr] }, { stationId: "work", id: "two", displayName: "Two" }], unreachable: [] },
      { sessions: [{ stationId: "work", id: "bad", displayName: "Bad", refs: [{ kind: "pr" }] }], unreachable: [] },
    ]
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify(answers.shift()), { status: 200 })) as never
    try {
      const client = createPageTendClient()
      await expect(client.sessions.archived()).resolves.toEqual([
        { stationId: "work", id: "one", displayName: "One", refs: [onPr] },
        { stationId: "work", id: "two", displayName: "Two" },
      ])
      await expect(client.sessions.archived()).rejects.toThrow("malformed archived-sessions list")
    } finally {
      globalThis.fetch = standingFetch
    }
  })

  test("both clients send rename's refs exactly: omitted, a list, and null", async () => {
    const onPr = { kind: "pr", id: "41", target: { station: "prs", desk: "41" } }
    const expected = [
      { id: "sess-1", displayName: "Keep" },
      { id: "sess-1", displayName: "On it", refs: [onPr] },
      { id: "sess-1", displayName: "Off it", refs: null },
    ]
    const pageBodies: unknown[] = []
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async (_target: RequestInfo | URL, init?: RequestInit) => {
      pageBodies.push(JSON.parse(String(init?.body ?? "{}")))
      return new Response("{}", { status: 200 })
    }) as never
    try {
      const page = createPageTendClient()
      await page.sessions.rename("sess-1", { displayName: "Keep" })
      await page.sessions.rename("sess-1", { displayName: "On it", refs: [onPr] })
      await page.sessions.rename("sess-1", { displayName: "Off it", refs: null })
    } finally {
      globalThis.fetch = standingFetch
    }
    const nativeBodies: unknown[] = []
    const native = createTauriTendClient(async (_command, args) => {
      const request = (args as { request: { body?: number[] } }).request
      nativeBodies.push(JSON.parse(new TextDecoder().decode(new Uint8Array(request.body ?? []))))
      return { status: 200, contentType: "application/json", body: Array.from(new TextEncoder().encode("{}")) }
    })
    await native.sessions.rename("sess-1", { displayName: "Keep" })
    await native.sessions.rename("sess-1", { displayName: "On it", refs: [onPr] })
    await native.sessions.rename("sess-1", { displayName: "Off it", refs: null })
    expect(pageBodies).toEqual(expected)
    expect(nativeBodies).toEqual(expected)
  })

  test("both clients preserve rename subtitle omission, string and null exactly", async () => {
    const expected = [
      { id: "sess-1", displayName: "Preserve" },
      { id: "sess-1", displayName: "Set", subtitle: "Second line" },
      { id: "sess-1", displayName: "Clear", subtitle: null },
    ]
    const pageBodies: unknown[] = []
    const standingFetch = globalThis.fetch
    globalThis.fetch = (async (_target: RequestInfo | URL, init?: RequestInit) => {
      pageBodies.push(JSON.parse(String(init?.body ?? "{}")))
      return new Response("{}", { status: 200 })
    }) as never
    try {
      const page = createPageTendClient()
      await page.sessions.rename("sess-1", { displayName: "Preserve" })
      await page.sessions.rename("sess-1", { displayName: "Set", subtitle: "Second line" })
      await page.sessions.rename("sess-1", { displayName: "Clear", subtitle: null })
    } finally {
      globalThis.fetch = standingFetch
    }
    const nativeBodies: unknown[] = []
    const native = createTauriTendClient(async (_command, args) => {
      const request = (args as { request: { body?: number[] } }).request
      nativeBodies.push(JSON.parse(new TextDecoder().decode(new Uint8Array(request.body ?? []))))
      return { status: 200, contentType: "application/json", body: Array.from(new TextEncoder().encode("{}")) }
    })
    await native.sessions.rename("sess-1", { displayName: "Preserve" })
    await native.sessions.rename("sess-1", { displayName: "Set", subtitle: "Second line" })
    await native.sessions.rename("sess-1", { displayName: "Clear", subtitle: null })
    expect(pageBodies).toEqual(expected)
    expect(nativeBodies).toEqual(expected)
  })

  test("the live harness's client sends every session procedure's exact body", async () => {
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
      return new Response(JSON.stringify(WIRE_ANSWER), { status: 200 })
    }) as never
    try {
      const client = createPageTendClient()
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

  test("the shell's client sends every session procedure's exact body", async () => {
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
        body: Array.from(new TextEncoder().encode(JSON.stringify(WIRE_ANSWER))),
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
