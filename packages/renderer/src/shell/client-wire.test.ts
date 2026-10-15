import { testClock } from "../../../protocol/src/test-clock"

import { describe, expect, test } from "bun:test"

import "../../test-support/test-dom"

import type { TendSessionVerbsPort } from "../../../protocol/src/client"
import { createPageTendClient } from "../client/page-client"
import type { FetchLike } from "./pairing"
import { manualTimers } from "./manual-timers.test-support"
import { createTauriTendClient } from "../../../../apps/desktop/src/tauri-client"
import { sameBuild } from "../../../protocol/src/build-version"

const verbCalls: readonly {
  readonly name: string
  readonly path: string
  readonly keys: readonly string[]
  readonly invoke: (sessions: TendSessionVerbsPort) => Promise<unknown>
}[] = [
  {
    name: "revive",
    path: "/v1/rpc/sessions.revive",
    keys: ["id", "then", "invocationId"],
    invoke: (sessions) => sessions.revive("sess-1", "words"),
  },
  {
    name: "move",
    path: "/v1/rpc/sessions.move",
    keys: ["id", "stationId", "invocationId"],
    invoke: (sessions) => sessions.move("sess-1", "workers"),
  },
  {
    name: "archive",
    path: "/v1/rpc/sessions.archive",
    keys: ["id", "invocationId"],
    invoke: (sessions) => sessions.archive("sess-1"),
  },
  {
    name: "restore",
    path: "/v1/rpc/sessions.restore",
    keys: ["id", "invocationId"],
    invoke: (sessions) => sessions.restore("sess-1"),
  },
  {
    name: "delete",
    path: "/v1/rpc/sessions.delete",
    keys: ["id", "invocationId"],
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
    keys: ["id", "displayName", "subtitle", "refs", "expectedIdentityRevision", "invocationId"],
    invoke: (sessions) => sessions.rename("sess-1", { displayName: "wheel focus ring", subtitle: null, refs: [{ kind: "pr", id: "41" }], expectedIdentityRevision: 0 }),
  },
  {
    name: "send",
    path: "/v1/rpc/sessions.send",
    keys: ["id", "body", "delivery", "when", "invocationId", "requestId"],
    invoke: (sessions) => sessions.send("sess-1", "ship it", "queue"),
  },
  {
    name: "messages",
    path: "/v1/rpc/sessions.messages",
    keys: ["id", "afterRevision"],
    invoke: (sessions) => sessions.messages("sess-1", 0),
  },
]

const pageClient = (fetch: FetchLike) => {
  const clock = manualTimers({ startsAt: 0 })
  return createPageTendClient({ buildRule: sameBuild, isolatedViews: null, fetch, timers: clock.timers, now: clock.now, leaseId: () => "lease" })
}

const wireAnswerFor = (path: string): object =>
  path.endsWith("/sessions.deleteArchived")
    ? { deleted: 0, alreadyDeleting: 0, refused: [] }
    : { messages: [], nextRevision: 0 }

describe("board.patch rides both clients whole", () => {
  const input = {
    session: "sess-plan",
    board: "plan",
    ops: [{ op: "select" as const, ids: ["a"] }],
  }

  test("the live harness's client posts the input as given", async () => {
    const requests: { path: string; body: unknown }[] = []
    const fetch: FetchLike = async (target: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ path: String(target), body: JSON.parse(String(init?.body ?? "{}")) as unknown })
      return new Response("{}", { status: 200 })
    }
    await pageClient(fetch).patchBoard(input)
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
    }, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => "inv" })
    await client.patchBoard(input)
    expect(requests).toEqual([{ path: "/v1/rpc/board.patch", body: input }])
  })
})

describe("the wire bodies both clients send", () => {
  test("the client archive decoder preserves optional string subtitles and refuses null", async () => {
    const answers: unknown[] = [
      { sessions: [{ stationId: "work", id: "one", callsign: "called-one", displayName: "One", subtitle: "Second line" }, { stationId: "work", id: "two", callsign: "called-two", displayName: "Two" }], unreachable: [] },
      { sessions: [{ stationId: "work", id: "bad", callsign: "called-bad", displayName: "Bad", subtitle: null }], unreachable: [] },
    ]
    const fetch: FetchLike = async () => new Response(JSON.stringify(answers.shift()), { status: 200 })
    const client = pageClient(fetch)
    await expect(client.sessions.archived()).resolves.toEqual([
      { stationId: "work", id: "one", callsign: "called-one", displayName: "One", subtitle: "Second line" },
      { stationId: "work", id: "two", callsign: "called-two", displayName: "Two" },
    ])
    await expect(client.sessions.archived()).rejects.toThrow("malformed archived-sessions list")
  })

  test("the client archive decoder keeps a session's refs and refuses a ref it cannot read", async () => {
    const onPr = { kind: "pr", id: "41", url: "https://github.com/o/r/pull/41", target: { station: "prs", desk: "41" } }
    const answers: unknown[] = [
      { sessions: [{ stationId: "work", id: "one", callsign: "called-one", displayName: "One", refs: [onPr] }, { stationId: "work", id: "two", callsign: "called-two", displayName: "Two" }], unreachable: [] },
      { sessions: [{ stationId: "work", id: "bad", callsign: "called-bad", displayName: "Bad", refs: [{ kind: "pr" }] }], unreachable: [] },
    ]
    const fetch: FetchLike = async () => new Response(JSON.stringify(answers.shift()), { status: 200 })
    const client = pageClient(fetch)
    await expect(client.sessions.archived()).resolves.toEqual([
      { stationId: "work", id: "one", callsign: "called-one", displayName: "One", refs: [onPr] },
      { stationId: "work", id: "two", callsign: "called-two", displayName: "Two" },
    ])
    await expect(client.sessions.archived()).rejects.toThrow("malformed archived-sessions list")
  })

  test("both clients send rename's refs exactly: omitted, a list, and null", async () => {
    const onPr = { kind: "pr", id: "41", target: { station: "prs", desk: "41" } }
    const expected = [
      { id: "sess-1", displayName: "Keep", expectedIdentityRevision: 4 },
      { id: "sess-1", displayName: "On it", refs: [onPr], expectedIdentityRevision: 4 },
      { id: "sess-1", displayName: "Off it", refs: null, expectedIdentityRevision: 4 },
    ]
    const pageBodies: unknown[] = []
    const fetch: FetchLike = async (_target: RequestInfo | URL, init?: RequestInit) => {
      pageBodies.push(JSON.parse(String(init?.body ?? "{}")))
      return new Response("{}", { status: 200 })
    }
    const page = pageClient(fetch)
    await page.sessions.rename("sess-1", { displayName: "Keep", expectedIdentityRevision: 4 })
    await page.sessions.rename("sess-1", { displayName: "On it", refs: [onPr], expectedIdentityRevision: 4 })
    await page.sessions.rename("sess-1", { displayName: "Off it", refs: null, expectedIdentityRevision: 4 })
    const nativeBodies: unknown[] = []
    const native = createTauriTendClient(async (_command, args) => {
      const request = (args as { request: { body?: number[] } }).request
      nativeBodies.push(JSON.parse(new TextDecoder().decode(new Uint8Array(request.body ?? []))))
      return { status: 200, contentType: "application/json", body: Array.from(new TextEncoder().encode("{}")) }
    }, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => "inv" })
    await native.sessions.rename("sess-1", { displayName: "Keep", expectedIdentityRevision: 4 })
    await native.sessions.rename("sess-1", { displayName: "On it", refs: [onPr], expectedIdentityRevision: 4 })
    await native.sessions.rename("sess-1", { displayName: "Off it", refs: null, expectedIdentityRevision: 4 })
    expect(pageBodies).toEqual(expected.map(body => ({ ...body, invocationId: "lease" })))
    expect(nativeBodies).toEqual(expected.map(body => ({ ...body, invocationId: "inv" })))
  })

  test("both clients preserve rename subtitle omission, string and null exactly", async () => {
    const expected = [
      { id: "sess-1", displayName: "Preserve", expectedIdentityRevision: 4 },
      { id: "sess-1", displayName: "Set", subtitle: "Second line", expectedIdentityRevision: 4 },
      { id: "sess-1", displayName: "Clear", subtitle: null, expectedIdentityRevision: 4 },
    ]
    const pageBodies: unknown[] = []
    const fetch: FetchLike = async (_target: RequestInfo | URL, init?: RequestInit) => {
      pageBodies.push(JSON.parse(String(init?.body ?? "{}")))
      return new Response("{}", { status: 200 })
    }
    const page = pageClient(fetch)
    await page.sessions.rename("sess-1", { displayName: "Preserve", expectedIdentityRevision: 4 })
    await page.sessions.rename("sess-1", { displayName: "Set", subtitle: "Second line", expectedIdentityRevision: 4 })
    await page.sessions.rename("sess-1", { displayName: "Clear", subtitle: null, expectedIdentityRevision: 4 })
    const nativeBodies: unknown[] = []
    const native = createTauriTendClient(async (_command, args) => {
      const request = (args as { request: { body?: number[] } }).request
      nativeBodies.push(JSON.parse(new TextDecoder().decode(new Uint8Array(request.body ?? []))))
      return { status: 200, contentType: "application/json", body: Array.from(new TextEncoder().encode("{}")) }
    }, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => "inv" })
    await native.sessions.rename("sess-1", { displayName: "Preserve", expectedIdentityRevision: 4 })
    await native.sessions.rename("sess-1", { displayName: "Set", subtitle: "Second line", expectedIdentityRevision: 4 })
    await native.sessions.rename("sess-1", { displayName: "Clear", subtitle: null, expectedIdentityRevision: 4 })
    expect(pageBodies).toEqual(expected.map(body => ({ ...body, invocationId: "lease" })))
    expect(nativeBodies).toEqual(expected.map(body => ({ ...body, invocationId: "inv" })))
  })

  test("the live harness's client sends every session procedure's exact body", async () => {
    const requests: { path: string; body: unknown }[] = []
    const fetch: FetchLike = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      requests.push({
        path: String(input),
        body: JSON.parse(String(init?.body ?? "{}")) as unknown,
      })
      return new Response(JSON.stringify(wireAnswerFor(String(input))), { status: 200 })
    }
    const client = pageClient(fetch)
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
      return {
        status: 200,
        contentType: "application/json",
        body: Array.from(new TextEncoder().encode(JSON.stringify(wireAnswerFor(request.path)))),
      }
    }, { timers: testClock({ startsAt: 0 }).timers, mintInvocationId: () => "inv" })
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
