import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../../daemon/src/sessions/session-files"
import { testIds } from "../../daemon/src/test-support/ids"
import { withStationAdded } from "../../daemon/src/test-support/documents"
const TEST_IDS = testIds(0)
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  defaultSocketPath,
  EXIT_OK,
  EXIT_REFUSED,
  EXIT_UNREACHABLE,
  EXIT_USAGE,
  parseArguments,
  runTendCli,
  type CliIo,
  EXIT_STILL_RUNNING,
} from "./cli"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"
import { decodeStationRefusal, stationLoadWaitsOnOwner } from "../../../packages/protocol/src/station-refusals"
import { refusalOf } from "./tend-api"
import {
  encodeStreamObject,
  encodeStreamObjectFailure,
  platformGzip,
  STREAM_BOARD_MAX_BYTES,
  StreamObjectError,
} from "../../../packages/protocol/src/stream-objects"
import { createDaemonRuntime } from "../../daemon/src/runtime/daemon-runtime"
import { createSessionHost } from "../../daemon/src/sessions/session-host"
import { openSessionGrantStore } from "../../daemon/src/sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../../daemon/src/sessions/grant-journal"
import { openStateWriter } from "../../daemon/src/state/state-writer"
import { startDaemonServer } from "../../daemon/src/transport/daemon-server"
import { buildProcedures } from "../../daemon/src/transport/procedures"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { downgradeChoiceFor } from "../../daemon/src/machines/remote-downgrade-choice"
import { nodeRollbackFiles, runTendRollback, type RollbackIo } from "./rollback"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../../daemon/src/test-support/launch-environment"

type Call = { path: string; method: string; body: unknown }

const CATALOGUE = {
  tools: [
    { name: "draw", description: "Draw to a station's region.", input: { type: "object" } },
    { name: "sessions.spawn", description: "Spawn a session.", input: { type: "object" } },
    { name: "sessions.send", description: "Mail a session.", input: { type: "object" } },
    { name: "sessions.prompt", description: "Speak into a conversation.", input: { type: "object" } },
    { name: "sessions.transcript", description: "A conversation's items.", input: { type: "object" } },
    { name: "sessions.await", description: "Park until mail or a state.", input: { type: "object" } },
    { name: "actions.workers.delegate", description: "Delegate a Worker.", input: { type: "object" } },
  ],
}

const envelope = (sequence: number, body: Record<string, unknown>) =>
  JSON.stringify({
    protocolVersion: 1,
    daemonInstanceId: "daemon-1",
    streamId: "stream-1",
    sequence,
    ...body,
  })

const SNAPSHOT = {
  revision: 3,
  stations: [
    {
      id: "workers",
      title: "Workers",
      updatedRevision: 3,
      draw: null,
      view: null,
      frame: null,
      sessions: [
        {
          id: "sess-1",
          callsign: "called-sess-1",
          identityRevision: 0,
          displayName: "Retry race regression test",
          alive: true,
          machine: "brian@dev-brian",
          terminal: "zellij",
          mail: { revision: 0, count: 0 },
          card: { station: null, agent: null }, asks: [],
          conversation: {
            program: "devbox-pi",
            status: "idle",
            revision: 12,
            epoch: 1,
            pendingRequests: 0,
            model: "litellm/openai/us/gpt-5.6-sol",
            boards: {
              plan: {
                revision: 1,
                shapes: [{ id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "parser" }],
              },
            },
          },
        },
        {
          id: "sess-2",
          callsign: "called-sess-2",
          identityRevision: 0,
          displayName: "a shell",
          alive: false,
          machine: "local",
          terminal: "zellij",
          mail: { revision: 0, count: 0 },
          card: { station: null, agent: null }, asks: [],
        },
      ],
    },
  ],
}

const manualTimers = () => {
  const pending = new Set<() => void>()
  let armed = Promise.withResolvers<void>()
  return {
    startTimer: (_ms: number, onDue: () => void) => {
      pending.add(onDue)
      armed.resolve()
      return () => { pending.delete(onDue) }
    },
    armed: () => armed.promise,
    runOut: () => {
      for (const onDue of [...pending]) { pending.delete(onDue); onDue() }
      armed = Promise.withResolvers<void>()
    },
    pendingCount: () => pending.size,
  }
}

const CLI_NOW = 1_000_000_000_000

const world = (answers: Record<string, unknown> = {}) => {
  const calls: Call[] = []
  const out: string[] = []
  const err: string[] = []
  let nextInvocation = 0
  const timers = manualTimers()
  const io: CliIo = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    env: { TEND_SOCKET: "/tmp/test-tend.sock" },
    startTimer: timers.startTimer,
    invocationId: () => `inv-${++nextInvocation}`,
    now: () => CLI_NOW,
    fetch: async (input, init) => {
      const url = new URL(String(input))
      const body =
        typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined
      calls.push({ path: url.pathname, method: init.method ?? "GET", body })
      expect(init.unix).toBe("/tmp/test-tend.sock")
      if (url.pathname === "/v1/health") {
        return Response.json({ status: "ready", buildId: TEND_BUILD_ID })
      }
      if (url.pathname === "/v1/board/stream") {
        const lines = [
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, { type: "snapshot", snapshot: SNAPSHOT }),
        ]
        return new Response(`${lines.join("\n")}\n`, {
          headers: { "content-type": "application/x-ndjson" },
        })
      }
      const name = url.pathname.slice("/v1/rpc/".length)
      if (name === "tools") return Response.json(CATALOGUE)
      const answer = answers[name]
      if (answer instanceof Response) return answer
      if (name in answers) return Response.json(answer)
      return Response.json(
        { error: { message: `The procedure "${name}" does not exist.` } },
        { status: 400 },
      )
    },
  }
  return {
    io,
    calls,
    timers,
    stdout: () => out.join(""),
    stderr: () => err.join(""),
    rpcCalls: () => calls.filter((call) => call.path.startsWith("/v1/rpc/")),
  }
}

describe("arguments", () => {
  test("flags, k=v pairs (JSON when they parse), and a -- that ends parsing", () => {
    const parsed = parseArguments([
      "call",
      "sessions.send",
      "--socket",
      "/s.sock",
      "id=sess-1",
      "count=3",
      "flag=true",
      "text=hello world",
      "--",
      "--not-a-flag",
    ])
    expect(parsed.positional).toEqual(["call", "sessions.send", "--not-a-flag"])
    expect(parsed.flags.get("socket")).toBe("/s.sock")
    expect(parsed.pairs).toEqual({ id: "sess-1", count: 3, flag: true, text: "hello world" })
  })

  test("--context, the option's name before the station rename, still names the station", () => {
    expect(parseArguments(["sessions", "--context", "workers"]).flags.get("station")).toBe("workers")
    expect(parseArguments(["comments", "--context=prs"]).flags.get("station")).toBe("prs")
    expect(() => parseArguments(["sessions", "--contex", "workers"])).toThrow("Unknown option --contex.")
  })

  test("the socket defaults to the app's data directory on macOS and the provisioned root elsewhere", () => {
    expect(defaultSocketPath({ env: {}, platform: "darwin" })).toEndWith(
      "/Library/Application Support/dev.michiadas.tend/tend.sock",
    )
    expect(defaultSocketPath({ env: {}, platform: "linux", uid: 501 })).toBe(
      "/tmp/tend-daemon-501/tend.sock",
    )
    expect(defaultSocketPath({ env: { TEND_SOCKET: "/x.sock" }, platform: "linux" })).toBe("/x.sock")
  })
})

describe("the credential and the replay key", () => {
  test("a session token rides as the daemon's own bearer header; none means the user", async () => {
    const seen: Array<string | undefined> = []
    const it = world({ "sessions.send": {} })
    const io: CliIo = {
      ...it.io,
      fetch: async (input, init) => {
        seen.push((init.headers as Record<string, string> | undefined)?.authorization)
        return it.io.fetch!(input, init)
      },
    }
    expect(await runTendCli(["health"], io)).toBe(EXIT_OK)
    expect(
      await runTendCli(["send", "sess-1", "hi", "--delivery", "queue", "--when", "now"], {
        ...io,
        env: { ...io.env, TEND_SESSION_TOKEN: "a".repeat(32) },
      }),
    ).toBe(EXIT_OK)
    expect(await runTendCli(["health", "--token", "b".repeat(32)], io)).toBe(EXIT_OK)
    expect(seen[0]).toBeUndefined()
    expect(seen.slice(1, 3).every((value) => value === `Bearer ${"a".repeat(32)}`)).toBe(true)
    expect(seen.at(-1)).toBe(`Bearer ${"b".repeat(32)}`)
    expect(await runTendCli(["health", "--token", "nope"], it.io)).toBe(EXIT_USAGE)
  })

  test("send takes one-by-one as its delivery and refuses one it does not name", async () => {
    const it = world({ "sessions.send": {} })
    expect(await runTendCli(["send", "sess-1", "next", "--delivery", "one-by-one", "--when", "now", "--invocation-id", "call-7"], it.io)).toBe(EXIT_OK)
    expect(it.rpcCalls().at(-1)?.body).toEqual({ id: "sess-1", body: "next", delivery: "one-by-one", when: "now", requestId: "call-7", invocationId: "call-7" })
    expect(await runTendCli(["send", "sess-1", "next", "--delivery", "later", "--when", "now"], it.io)).toBe(EXIT_USAGE)
  })

  test("--invocation-id replaces the minted key, --deadline reaches a parked read", async () => {
    const it = world({ "sessions.send": {}, "sessions.await": { woke: true } })
    expect(
      await runTendCli(["send", "sess-1", "hi", "--delivery", "steer", "--when", "running", "--invocation-id", "call-42"], it.io),
    ).toBe(EXIT_OK)
    expect(it.rpcCalls().at(-1)?.body).toEqual({ id: "sess-1", body: "hi", delivery: "steer", when: "running", requestId: "call-42", invocationId: "call-42" })
    expect(
      await runTendCli(["call", "sessions.await", "id=sess-1", "--deadline", "60000"], it.io),
    ).toBe(EXIT_OK)
    expect(it.rpcCalls().at(-1)?.body).toEqual({ id: "sess-1" })
    expect(await runTendCli(["call", "sessions.await", "--deadline", "soon"], it.io)).toBe(EXIT_USAGE)
  })
})

describe("the commands", () => {
  test("health and the catalogue are plain reads", async () => {
    const it = world()
    expect(await runTendCli(["health"], it.io)).toBe(EXIT_OK)
    expect(JSON.parse(it.stdout())).toMatchObject({ status: "ready" })

    const tools = world()
    expect(await runTendCli(["tools"], tools.io)).toBe(EXIT_OK)
    expect(JSON.parse(tools.stdout())).toEqual(CATALOGUE.tools)
    expect(tools.rpcCalls()[0]?.body).toEqual({})

    const one = world()
    expect(await runTendCli(["tools", "sessions.send"], one.io)).toBe(EXIT_OK)
    expect(JSON.parse(one.stdout())).toEqual(CATALOGUE.tools[2])
  })

  test("gateway asks the phone gateway's status, unstamped", async () => {
    const status = { enabled: true, listening: true, devices: [] }
    const it = world({ "gateway.status": status })
    expect(await runTendCli(["gateway"], it.io)).toBe(EXIT_OK)
    expect(JSON.parse(it.stdout())).toEqual(status)
    expect(it.rpcCalls()).toEqual([
      { path: "/v1/rpc/gateway.status", method: "POST", body: {} },
    ])
  })

  test("update status prints the update line the daemon holds, unstamped", async () => {
    const it = world({ "updates.status": { line: "alpha.86 waits: 1 conversation, dev-brian deploying" } })
    expect(await runTendCli(["update", "status"], it.io)).toBe(EXIT_OK)
    expect(it.stdout()).toBe("alpha.86 waits: 1 conversation, dev-brian deploying\n")
    expect(it.rpcCalls()).toEqual([{ path: "/v1/rpc/updates.status", method: "POST", body: {} }])
    expect(await runTendCli(["update"], world().io)).toBe(EXIT_USAGE)
  })

  test("update install and update switch ask the Tend app through the daemon and print its update state or the refusal", async () => {
    const waiting = { phase: "waiting", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139", waiting: { conversations: 2, remote: 0, deploy: null } }
    const it = world({ "updates.install": waiting, "updates.switch": { phase: "installing", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139" } })
    expect(await runTendCli(["update", "install"], it.io)).toBe(EXIT_OK)
    expect(JSON.parse(it.stdout())).toEqual(waiting)
    expect(await runTendCli(["update", "switch", "0.0.1-alpha.139+3e6c060fd3e0"], it.io)).toBe(EXIT_OK)
    expect(it.rpcCalls()).toEqual([
      { path: "/v1/rpc/updates.install", method: "POST", body: { invocationId: "inv-1" } },
      { path: "/v1/rpc/updates.switch", method: "POST", body: { build: "0.0.1-alpha.139+3e6c060fd3e0", invocationId: "inv-2" } },
    ])
    const refused = world({ "updates.install": Response.json({ error: { message: "Install from the Mac app; this daemon has no app attached." } }, { status: 400 }) })
    expect(await runTendCli(["update", "install"], refused.io)).toBe(EXIT_REFUSED)
    expect(refused.stderr()).toBe("tend: Install from the Mac app; this daemon has no app attached.\n")
    expect(await runTendCli(["update", "remove"], world().io)).toBe(EXIT_USAGE)
  })

  test("a verb is stamped with a minted invocationId; a read is not; an action always is", async () => {
    const it = world({
      "sessions.send": {},
      "sessions.transcript": { items: [] },
      "actions.workers.delegate": { sessionId: "sess-9" },
    })
    expect(await runTendCli(["send", "sess-1", "look", "at", "the", "diff", "--delivery", "queue", "--when", "now"], it.io)).toBe(EXIT_OK)
    expect(await runTendCli(["call", "sessions.transcript", "id=sess-1"], it.io)).toBe(EXIT_OK)
    expect(
      await runTendCli(
        ["action", "workers", "delegate", "--input", '{"role":"frontline"}', "goal=Fix it"],
        it.io,
      ),
    ).toBe(EXIT_OK)

    expect(it.rpcCalls().map((call) => call.body)).toEqual([
      { id: "sess-1", body: "look at the diff", delivery: "queue", when: "now", requestId: "inv-1", invocationId: "inv-2" },
      { id: "sess-1" },
      { role: "frontline", goal: "Fix it", invocationId: "inv-3" },
    ])
    expect(it.rpcCalls().filter((call) => call.path.endsWith("/tools"))).toHaveLength(0)
  })

  test("an agent answers the person's comments by id: comments is a read, reply and resolve are stamped verbs", async () => {
    const listed = { owner: { session: "sess-1" }, boards: { plan: { revision: 4, comments: [] } } }
    const it = world({ "board.comments.list": listed, "board.comments.reply": null, "board.comments.resolve": null })
    const io: CliIo = { ...it.io, env: { ...it.io.env, TEND_SESSION_TOKEN: "0123456789abcdef0123456789abcdef" } }
    expect(await runTendCli(["comments", "plan", "--state", "all"], io)).toBe(EXIT_OK)
    expect(JSON.parse(it.stdout())).toEqual(listed)
    expect(await runTendCli(["reply", "plan", "bc-1", "Shortened", "the", "heading."], io)).toBe(EXIT_OK)
    expect(await runTendCli(["resolve", "plan", "bc-1", "--session", "sess-owner"], io)).toBe(EXIT_OK)
    expect(await runTendCli(["comments", "--station", "workspace"], io)).toBe(EXIT_OK)
    expect(it.rpcCalls().map(({ path, body }) => ({ path, body }))).toEqual([
      { path: "/v1/rpc/board.comments.list", body: { board: "plan", state: "all" } },
      { path: "/v1/rpc/board.comments.reply", body: { board: "plan", comment: "bc-1", body: "Shortened the heading.", invocationId: "inv-1" } },
      { path: "/v1/rpc/board.comments.resolve", body: { session: "sess-owner", board: "plan", comment: "bc-1", invocationId: "inv-2" } },
      { path: "/v1/rpc/board.comments.list", body: { station: "workspace" } },
    ])
    expect(await runTendCli(["reply", "plan", "bc-1"], io)).toBe(EXIT_USAGE)
  })

  test("spawn composes a conversation from its flags", async () => {
    const it = world({ "sessions.spawn": { id: "sess-3" } })
    expect(
      await runTendCli(
        [
          "spawn",
          "workers",
          "Ledger fences",
          "--prompt",
          "Fence the ledger writes",
          "--model",
          "litellm/openai/us/gpt-5.6-luna",
          "--thinking",
          "high",
        ],
        it.io,
      ),
    ).toBe(EXIT_OK)
    expect(it.rpcCalls().at(-1)?.body).toEqual({
      stationId: "workers",
      displayName: "Ledger fences",
      conversation: {
        keepAlive: false,
        prompt: "Fence the ledger writes",
        model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" },
        thinkingLevel: "high",
      },
      invocationId: "inv-1",
    })
    expect(JSON.parse(it.stdout())).toEqual({ id: "sess-3" })
  })

  test("prompt speaks the typed words, which the composer recalls as typed", async () => {
    const it = world({ "sessions.prompt": {} })
    expect(await runTendCli(["prompt", "sess-1", "--delivery", "queue", "look", "at", "the", "diff"], it.io)).toBe(EXIT_OK)
    expect(await runTendCli(["prompt", "sess-1", "also", "the", "tests", "--delivery", "steer"], it.io)).toBe(EXIT_OK)
    expect(await runTendCli(["prompt", "sess-1", "no", "delivery"], it.io)).toBe(EXIT_USAGE)
    expect(it.rpcCalls().map((call) => call.body)).toEqual([
      { id: "sess-1", message: "look at the diff", delivery: "queue", recall: "look at the diff", invocationId: "inv-1" },
      { id: "sess-1", message: "also the tests", delivery: "steer", recall: "also the tests", invocationId: "inv-2" },
    ])
  })

  test("board and sessions read one snapshot and hang up", async () => {
    const board = world()
    expect(await runTendCli(["board"], board.io)).toBe(EXIT_OK)
    const printed = JSON.parse(board.stdout())
    expect(printed.revision).toBe(3)
    expect(printed.stations[0].sessions[0].conversation.boards.plan.shapes[0].text).toBe("parser")

    const sessions = world()
    expect(await runTendCli(["sessions", "--station", "workers"], sessions.io)).toBe(EXIT_OK)
    expect(JSON.parse(sessions.stdout())).toEqual([
      {
        id: "sess-1",
        station: "workers",
        displayName: "Retry race regression test",
        alive: true,
        machine: "brian@dev-brian",
        run: "conversation",
        status: "idle",
        revision: 12,
        model: "litellm/openai/us/gpt-5.6-sol",
        boards: {
          plan: {
            revision: 1,
            shapes: [{ id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "parser" }],
          },
        },
      },
      {
        id: "sess-2",
        station: "workers",
        displayName: "a shell",
        alive: false,
        machine: "local",
        run: "terminal",
      },
    ])
  })

  test("a coded refusal prints the daemon's sentence with its code", async () => {
    const base = world()
    const sentence = 'The session "sess-1" was renamed; its identity is at revision 3, not 2.'
    const io: CliIo = {
      ...base.io,
      fetch: async (input, init) => new URL(String(input)).pathname === "/v1/rpc/sessions.rename"
        ? Response.json({ error: { code: "identity-revision-moved", message: sentence, moved: { sessionId: "sess-1", expected: 2, current: { identityRevision: 3, displayName: "Renamed", subtitle: null, refs: [] } } } }, { status: 400 })
        : base.io.fetch!(input, init),
    }
    expect(await runTendCli(["call", "sessions.rename", "--input", JSON.stringify({ id: "sess-1", displayName: "x", expectedIdentityRevision: 2 })], io)).toBe(EXIT_REFUSED)
    expect(base.stderr()).toStartWith('tend: The session "sess-1"')
    expect(base.stderr()).toEndWith(" (code: identity-revision-moved)\n")
  })

  test("a refusal is the daemon's own sentence, exit 1; no daemon is exit 2; nonsense is usage", async () => {
    const refused = world()
    expect(await runTendCli(["call", "sessions.nope"], refused.io)).toBe(EXIT_REFUSED)
    expect(refused.stderr()).toBe('tend: The procedure "sessions.nope" does not exist.\n')

    const down: CliIo = {
      ...world().io,
      fetch: async () => {
        throw new Error("ECONNREFUSED /private/socket")
      },
    }
    const errors: string[] = []
    expect(
      await runTendCli(["health"], { ...down, stderr: (text) => errors.push(text) }),
    ).toBe(EXIT_UNREACHABLE)
    expect(errors.join("")).toBe("tend: no daemon at /tmp/test-tend.sock — is Tend running?\n")

    const usage = world()
    expect(await runTendCli(["send"], usage.io)).toBe(EXIT_USAGE)
    expect(usage.stderr()).toStartWith("tend: tend send <session> --delivery queue|one-by-one|steer --when now|running [--request-id <key>] <body…>")
    const undelivered = world()
    expect(await runTendCli(["send", "sess-1", "whenever"], undelivered.io)).toBe(EXIT_USAGE)
    expect(undelivered.stderr()).toContain("delivery is required: queue, one-by-one or steer.")
    expect(undelivered.rpcCalls()).toEqual([])
    const untimed = world()
    expect(await runTendCli(["send", "sess-1", "whenever", "--delivery", "queue"], untimed.io)).toBe(EXIT_USAGE)
    expect(untimed.stderr()).toContain("when is required: now or running.")
    expect(untimed.rpcCalls()).toEqual([])
    expect(await runTendCli(["--bogus"], world().io)).toBe(EXIT_USAGE)
    expect(await runTendCli([], usage.io)).toBe(EXIT_USAGE)
    expect(await runTendCli(["help"], usage.io)).toBe(EXIT_OK)
  })
})

describe("a forwarded call that times out (R-328)", () => {
  const sentence = "brian_theoai_ai@dev-brian didn't answer sessions.send within 5 s; it may have been done — retry with the same requestId"
  const timedOut = (status: number) => new Response(JSON.stringify({ error: {
    code: "machine-unavailable", message: sentence,
    machine: { id: "brian_theoai_ai@dev-brian", reason: "deadline", waited: { procedure: "sessions.send", ms: 5_000 } },
  } }), { status, headers: { "content-type": "application/json" } })

  test("names the machine that didn't answer and the procedure, never 'no daemon'", async () => {
    for (const status of [500, 400]) {
      const it = world({ "sessions.send": timedOut(status) })
      expect(await runTendCli(["send", "sess-1", "resume", "--delivery", "queue", "--when", "now"], it.io)).toBe(EXIT_REFUSED)
      expect(it.stderr()).toBe(`tend: ${sentence}\n`)
    }
  })

  test("a machine that is unreachable says so by name", async () => {
    const it = world({ "sessions.send": new Response(JSON.stringify({ error: {
      code: "machine-unavailable", message: 'The machine "brian_theoai_ai@dev-brian" is unreachable.', machine: { id: "brian_theoai_ai@dev-brian", reason: "transport" },
    } }), { status: 500, headers: { "content-type": "application/json" } }) })
    expect(await runTendCli(["send", "sess-1", "resume", "--delivery", "queue", "--when", "now"], it.io)).toBe(EXIT_REFUSED)
    expect(it.stderr()).toBe('tend: The machine "brian_theoai_ai@dev-brian" is unreachable.\n')
  })
})

describe("stray arguments (R-119)", () => {
  test("a lone JSON object after call or action is the input; k=v still is", async () => {
    const it = world({ x: {}, "actions.s.n": {} })
    expect(await runTendCli(["call", "x", '{"a":1}'], it.io)).toBe(EXIT_OK)
    expect(await runTendCli(["call", "x", "a=1"], it.io)).toBe(EXIT_OK)
    expect(await runTendCli(["action", "s", "n", '{"a":1}'], it.io)).toBe(EXIT_OK)
    expect(it.rpcCalls().map(({ path, body }) => ({ path, body }))).toEqual([
      { path: "/v1/rpc/x", body: { a: 1, invocationId: "inv-1" } },
      { path: "/v1/rpc/x", body: { a: 1, invocationId: "inv-2" } },
      { path: "/v1/rpc/actions.s.n", body: { a: 1, invocationId: "inv-3" } },
    ])
  })

  test("JSON beside --input is refused, naming the extra argument", async () => {
    const it = world({ x: {} })
    expect(await runTendCli(["call", "x", '{"a":1}', "--input", '{"b":2}'], it.io)).toBe(EXIT_USAGE)
    expect(it.stderr()).toStartWith(
      `tend: tend call takes <name> [--input <json>] [k=v…]; '{"a":1}' is extra. Pass input with --input '<json>' or k=v.\n`,
    )
    expect(it.rpcCalls()).toEqual([])
  })

  test("a bare word or non-object JSON after call is refused with the --input and k=v hint", async () => {
    for (const stray of ["foo", "[1]", "3"]) {
      const it = world({ x: {} })
      expect(await runTendCli(["call", "x", stray], it.io)).toBe(EXIT_USAGE)
      expect(it.stderr()).toContain(`'${stray}' is extra. Pass input with --input '<json>' or k=v.`)
      expect(it.rpcCalls()).toEqual([])
    }
    const action = world({ "actions.s.n": {} })
    expect(await runTendCli(["action", "s", "n", "foo", "bar"], action.io)).toBe(EXIT_USAGE)
    expect(action.stderr()).toContain("'foo' is extra.")
  })

  test("a command with fixed positionals given one too many is refused", async () => {
    const board = world()
    expect(await runTendCli(["board", "plan"], board.io)).toBe(EXIT_USAGE)
    expect(board.stderr()).toStartWith("tend: tend board takes no arguments; 'plan' is extra.\n")
    const resolve = world({ "board.comments.resolve": null })
    expect(await runTendCli(["resolve", "plan", "bc-1", "now"], resolve.io)).toBe(EXIT_USAGE)
    expect(resolve.stderr()).toStartWith("tend: tend resolve takes <board> <comment>; 'now' is extra.\n")
    expect(resolve.rpcCalls()).toEqual([])
    expect(await runTendCli(["tools", "a", "b"], world().io)).toBe(EXIT_USAGE)
    expect(await runTendCli(["update", "status", "now"], world().io)).toBe(EXIT_USAGE)
  })
})

describe("patience (ledger 189)", () => {
  test("a call the daemon is still working on past the deadline says so — never 'no daemon'", async () => {
    const err: string[] = []
    const timers = manualTimers()
    const io: CliIo = {
      stdout: () => {},
      stderr: (text) => err.push(text),
      env: { TEND_SOCKET: "/tmp/test-tend.sock" },
      startTimer: timers.startTimer,
      invocationId: () => "inv-slow",
      now: () => CLI_NOW,
      fetch: async (input) => {
        const url = new URL(String(input))
        if (url.pathname === "/v1/health") return Response.json({ status: "ready", buildId: TEND_BUILD_ID })
        if (url.pathname.endsWith("/tools")) return Response.json(CATALOGUE)
        return new Promise<Response>(() => {})
      },
    }
    const running = runTendCli(["call", "sessions.archive", "id=sess-1", "--deadline", "30"], io)
    await timers.armed()
    timers.runOut()
    const status = await running
    expect(status).toBe(EXIT_STILL_RUNNING)
    expect(err.join("")).toContain("still running")
    expect(err.join("")).toContain("inv-slow")
    expect(err.join("")).not.toContain("no daemon")
  })

  test("past its patience a call says how to wait for the same answer: the same command with its invocation id, never 'read the board'", async () => {
    const err: string[] = []
    const timers = manualTimers()
    const asked: unknown[] = []
    const io: CliIo = {
      stdout: () => {},
      stderr: (text) => err.push(text),
      env: { TEND_SOCKET: "/tmp/test-tend.sock" },
      startTimer: timers.startTimer,
      invocationId: () => "inv-slow",
      now: () => CLI_NOW,
      fetch: async (input, init) => {
        const url = new URL(String(input))
        if (url.pathname === "/v1/health") return Response.json({ status: "ready", buildId: TEND_BUILD_ID })
        if (url.pathname.endsWith("/tools")) return Response.json(CATALOGUE)
        asked.push(JSON.parse(String(init?.body ?? "{}")))
        return new Promise<Response>(() => {})
      },
    }
    const first = runTendCli(["call", "sessions.archive", "id=sess-1"], io)
    await timers.armed()
    timers.runOut()
    expect(await first).toBe(EXIT_STILL_RUNNING)
    expect(err.join("")).toBe("tend: still running — the daemon is working on sessions.archive after 60s and keeps going; run the same command with --invocation-id inv-slow to wait for its answer (add --deadline <ms> to wait longer)\n")

    const again = runTendCli(["call", "sessions.archive", "id=sess-1", "--invocation-id", "inv-slow"], { ...io, invocationId: () => "inv-other" })
    await timers.armed()
    timers.runOut()
    expect(await again).toBe(EXIT_STILL_RUNNING)
    expect(asked.map((body) => (body as { invocationId?: unknown }).invocationId)).toEqual(["inv-slow", "inv-slow"])
  })
})

describe("the board snapshot off a live stream", () => {
  const utf8 = new TextEncoder()
  const greeting = [
    envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
    envelope(1, { type: "status", status: "ready" }),
  ].map((line) => utf8.encode(`${line}\n`))
  const LARGE = {
    ...SNAPSHOT,
    stations: [
      {
        ...SNAPSHOT.stations[0]!,
        sessions: Array.from({ length: 600 }, (_, index) => ({
          ...SNAPSHOT.stations[0]!.sessions[1]!,
          id: `sess-${index}`,
          callsign: `called-${`sess-${index}`}`,
          identityRevision: 0,
          displayName: `session ${index} ${"x".repeat(200)}`,
        })),
      },
    ],
  }
  const liveStream = (frames: Uint8Array[]) => {
    const queued = [...greeting, ...frames]
    const drained = Promise.withResolvers<void>()
    let hungUp: AbortSignal | undefined
    const io = (timers: ReturnType<typeof manualTimers>, out: string[], err: string[]): CliIo => ({
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      env: { TEND_SOCKET: "/tmp/test-tend.sock" },
      startTimer: timers.startTimer,
      invocationId: () => "inv-live",
      now: () => CLI_NOW,
      fetch: async (input, init) => {
        if (new URL(String(input)).pathname === "/v1/health") {
          return Response.json({ status: "ready", buildId: TEND_BUILD_ID })
        }
        hungUp = init.signal ?? undefined
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              const next = queued.shift()
              if (next !== undefined) { controller.enqueue(next); return }
              drained.resolve()
              return new Promise<void>(() => {})
            },
          }),
          { headers: { "content-type": "application/x-ndjson" } },
        )
      },
    })
    return { io, drained: drained.promise, hungUp: () => hungUp?.aborted === true }
  }
  const encoded = async (value: unknown) => {
    const frames: Uint8Array[] = []
    for await (const frame of encodeStreamObject(value, { transferId: () => "fixture-transfer", maxObjectBytes: STREAM_BOARD_MAX_BYTES, gzip: platformGzip })) {
      frames.push(frame)
    }
    return frames
  }

  test("a snapshot sent as a multi-block gzip transfer prints whole, and the stream is hung up", async () => {
    const frames = await encoded(JSON.parse(envelope(2, { type: "snapshot", snapshot: LARGE })))
    expect(frames.length).toBeGreaterThan(3)
    const stream = liveStream(frames)
    const out: string[] = []
    const err: string[] = []
    const timers = manualTimers()

    expect(await runTendCli(["board"], stream.io(timers, out, err))).toBe(EXIT_OK)

    expect(JSON.parse(out.join(""))).toEqual(LARGE)
    expect(err.join("")).toBe("")
    expect(stream.hungUp()).toBe(true)
    expect(timers.pendingCount()).toBe(0)
  })

  test("a stream that never sends a snapshot ends at the deadline with a sentence, not a hang", async () => {
    const stream = liveStream([])
    const out: string[] = []
    const err: string[] = []
    const timers = manualTimers()

    const running = runTendCli(["sessions", "--deadline", "5000"], stream.io(timers, out, err))
    await stream.drained
    timers.runOut()

    expect(await running).toBe(EXIT_STILL_RUNNING)
    expect(err.join("")).toBe("tend: still running — the daemon is working on the board snapshot after 5s; call it again\n")
    expect(out.join("")).toBe("")
    expect(stream.hungUp()).toBe(true)
  })

  test("a transfer the daemon refuses mid-stream is exit 1 with its reason", async () => {
    const stream = liveStream([
      encodeStreamObjectFailure(new StreamObjectError("resource-limit", "Stream object exceeded its decoded byte limit.")),
    ])
    const out: string[] = []
    const err: string[] = []

    expect(await runTendCli(["board"], stream.io(manualTimers(), out, err))).toBe(EXIT_REFUSED)

    expect(err.join("")).toBe("tend: The board stream refused its snapshot: Stream object exceeded its decoded byte limit.\n")
    expect(stream.hungUp()).toBe(true)
  })
})

describe("diagnose", () => {
  const roots: string[] = []
  afterEach(() => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))))
  const stateDirectory = async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-cli-diagnose-"))
    roots.push(root)
    return root
  }
  const TRACES = { records: [{ v: 1, kind: "rpc" }, { v: 1, kind: "rpc" }], bytes: 40, capacity: 2048, byteLimit: 1, dropped: {} }
  const withSocket = (it: ReturnType<typeof world>, socketPath: string, reachable = true): CliIo => ({
    ...it.io,
    env: { TEND_SOCKET: socketPath },
    fetch: (input, init) => {
      if (!reachable) return Promise.reject(new Error("ECONNREFUSED"))
      return it.io.fetch!(input, { ...init, unix: "/tmp/test-tend.sock" })
    },
  })

  test("prints the log's tail from disk and exports it with the daemon's trace capture", async () => {
    const root = await stateDirectory()
    await writeFile(join(root, "daemon.log"), "one\ntwo\nthree\nfour\n")
    const it = world({ "diagnostics.read": { buildId: TEND_BUILD_ID, pid: 7, logPath: join(root, "daemon.log"), traces: TRACES } })
    const exportPath = join(root, "bundle.json")

    const status = await runTendCli(["diagnose", "--lines", "2", "--export", exportPath], withSocket(it, join(root, "tend.sock")))

    expect(status).toBe(EXIT_OK)
    expect(it.stdout()).toBe("three\nfour\n")
    expect(it.stderr()).toBe(`tend: wrote ${exportPath} (2 trace records)\n`)
    expect(it.rpcCalls().map((call) => call.path)).toEqual(["/v1/rpc/diagnostics.read"])
    const bundle = JSON.parse(await readFile(exportPath, "utf8")) as Record<string, unknown>
    expect(bundle).toMatchObject({ exportedAt: new Date(CLI_NOW).toISOString(), logPath: join(root, "daemon.log"), logTail: ["three", "four"], daemon: { traces: TRACES } })
  })

  test("a dead daemon still yields the log, and says the traces were not exported", async () => {
    const root = await stateDirectory()
    await writeFile(join(root, "daemon.log"), "error the writer failed\n")
    const it = world()

    const status = await runTendCli(["diagnose"], withSocket(it, join(root, "tend.sock"), false))

    expect(status).toBe(EXIT_OK)
    expect(it.stdout()).toBe("error the writer failed\n")
    expect(it.stderr()).toBe(`tend: no daemon at ${join(root, "tend.sock")}; the trace capture was not exported.\n`)
  })

  test("no log and no daemon is exit 2 with both reasons; a bad --lines is usage", async () => {
    const root = await stateDirectory()
    const it = world()
    expect(await runTendCli(["diagnose"], withSocket(it, join(root, "tend.sock"), false))).toBe(EXIT_UNREACHABLE)
    expect(it.stderr()).toBe(`tend: no daemon.log at ${join(root, "daemon.log")}; no daemon at ${join(root, "tend.sock")}.\n`)
    expect(await runTendCli(["diagnose", "--lines", "0"], withSocket(world(), join(root, "tend.sock")))).toBe(EXIT_USAGE)
  })
})

describe("the person's drafts, from a session's shell", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef"
  let runtime: ReturnType<typeof createDaemonRuntime>
  const open: Array<() => Promise<void>> = []
  beforeEach(() => { runtime = createDaemonRuntime() })
  afterEach(async () => {
    for (const close of open.splice(0).reverse()) await close()
    await runtime.dispose()
  })

  test("with a session token, board, sessions, comments and reply never show — or reach — a draft; without one the person sees it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-cli-comments-"))
    const socketPath = join(directory, "tend.sock")
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    open.push(() => writer.close())
    await writer.write((document) => withStationAdded(document, {
      id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [],
      sessions: [{
        id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Plan", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
        token: TOKEN, launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/state/sess-plan.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } },
      }],
    }))
    const grantStore = await openSessionGrantStore({ id: testIds(0), path: join(directory, "session-grants.json") })
    const grantJournal = await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") })
    const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath, grantStore, grantJournal })
    open.push(() => sessions.stop())
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-plan", for: "session",
      resources: ["@tool"], operations: ["board.comments.list", "board.comments.reply"], epoch: "comment-access" })
    sessions.wireConversations({ deliverMail: async () => {} } as never)
    const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
      randomId: TEST_IDS,
      clock: testClock({ startsAt: 0 }),
      scope: runtime.scope("services"),
      socketPath,
      writer,
      procedures: buildProcedures({
        sessions,
        sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
        agentToolInputs: sessions.toolSurfaceOf,
        drawStation: async () => {},
        actionTools: () => [],
        releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
        reloadStation: async () => ({ fingerprint: "unused", revision: 0 }),
      }),
      resolveAgent: (token) => sessions.resolveAgent(token),
    })
    open.push(() => server.stop())
    let invocations = 0
    const shell = (argv: string[], token?: string) => {
      const out: string[] = []
      const err: string[] = []
      const io: CliIo = {
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        env: { TEND_SOCKET: socketPath, ...(token === undefined ? {} : { TEND_SESSION_TOKEN: token }) },
        startTimer: manualTimers().startTimer,
        invocationId: () => `inv-${++invocations}`,
        now: () => CLI_NOW,
      }
      return runTendCli(argv, io).then((status) => ({ status, out: out.join(""), err: err.join("") }))
    }
    const call = async (name: string, input: object) =>
      shell(["call", name, "--input", JSON.stringify(input)])
    await call("board.patch", { session: "sess-plan", board: "review", create: true, ops: [{ op: "add", shape: { id: "note", kind: "rect", x: 0, y: 0, w: 100, h: 40 } }] })
    await call("board.comments.draft", { session: "sess-plan", board: "review", id: "bc-sent", target: { shape: "note", at: { x: 5, y: 5 } }, body: "sent words" })
    await call("board.comments.send", { session: "sess-plan", board: "review", to: "sess-plan" })
    const drafted = await call("board.comments.draft", { session: "sess-plan", board: "review", id: "bc-unsent", target: { shape: "note", at: { x: 9, y: 9 } }, body: "UNSENT WORDS" })
    const draftId = (JSON.parse(drafted.out) as { comment: string }).comment

    expect((await shell(["board"])).out).toContain("UNSENT WORDS")
    for (const argv of [["board"], ["sessions"], ["comments", "--state", "all"], ["comments", "review"]]) {
      const answer = await shell(argv, TOKEN)
      expect(answer.status).toBe(EXIT_OK)
      expect(answer.out).not.toContain("UNSENT WORDS")
      expect(answer.out).not.toContain(draftId)
    }
    expect((await shell(["board"], TOKEN)).out).toContain("sent words")
    const reached = await shell(["reply", "review", draftId, "hello"], TOKEN)
    expect(reached.status).toBe(EXIT_REFUSED)
    expect(reached.err).toBe(`tend: The board "review" holds no comment "${draftId}".\n`)
    const drafting = await shell(["call", "board.comments.draft", "--input", JSON.stringify({ board: "review", comment: draftId, body: "x" })], TOKEN)
    expect(drafting.status).toBe(EXIT_REFUSED)
  })
})

test("the tend command's module graph never loads the effect barrel", async () => {
  const importers: string[] = [], reached = new Set<string>()
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "cli-entry.ts")],
    target: "bun",
    packages: "external",
    plugins: [{
      name: "effect-barrel-importers",
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          reached.add(args.importer)
          if (args.path === "effect") importers.push(args.importer)
          return undefined
        })
      },
    }],
  })
  expect(built.success).toBe(true)
  expect(reached.size).toBeGreaterThan(1)
  expect(importers).toEqual([])
})

describe("rollback", () => {
  const FROM = "0.0.1-alpha.90"
  const TARGET = "0.0.1-alpha.89"
  const INSTALLED_AT = Date.UTC(2026, 9, 8, 14, 30)
  const document = (buildId: string, revision: number) =>
    `${JSON.stringify({ schemaVersion: 19, buildId, revision, stations: [] }, null, 2)}\n`

  const infoPlist = (version: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n\t<key>CFBundleShortVersionString</key>\n\t<string>${version}</string>\n</dict>\n</plist>\n`

  const rollbackFixture = async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-rollback-"))
    const stateDirectory = join(root, "state")
    const applicationPath = join(root, "Applications", "Tend.app")
    const launchAgentPath = join(root, "LaunchAgents", "dev.michiadas.tend.daemon.plist")
    await mkdir(join(stateDirectory, "installs", "previous", "Tend.app"), { recursive: true })
    await writeFile(join(stateDirectory, "installs", "previous", "Tend.app", "build"), TARGET)
    await mkdir(join(stateDirectory, "installs", "previous", "Tend.app", "Contents"))
    await writeFile(join(stateDirectory, "installs", "previous", "Tend.app", "Contents", "Info.plist"), infoPlist(TARGET))
    await mkdir(applicationPath, { recursive: true })
    await writeFile(join(applicationPath, "build"), FROM)
    const files: Record<string, string> = {
      "state-document.json": document(FROM, 50),
      "state-document.json.1": document(FROM, 49),
      "state-document.json.2": document(FROM, 48),
      "state-document.json.3": document(FROM, 47),
      [`state-document.json.before-${TARGET}`]: document(TARGET, 40),
      "remote-station-ownership-v1.json": `${JSON.stringify({
        version: 1,
        stations: ["brian@dev.internal", "brian@older.internal"].map((machineId, index) => ({
          stationId: `station-${index}`,
          machineId,
          host: machineId.split("@")[1],
          sourceDirectory: "/srv/stations",
          sourceName: `station-${index}`,
          fingerprint: "f",
          title: `Station ${index}`,
          terminalId: "t",
          confirmed: true,
        })),
      })}\n`,
    }
    for (const [name, contents] of Object.entries(files)) {
      await writeFile(join(stateDirectory, name), contents, { mode: 0o600 })
    }
    await utimes(join(stateDirectory, `state-document.json.before-${TARGET}`), INSTALLED_AT / 1000, INSTALLED_AT / 1000)
    await downgradeChoiceFor(stateDirectory, "brian@dev.internal").noteRemoteBuild("0.0.1-alpha.91")
    await downgradeChoiceFor(stateDirectory, "brian@older.internal").noteRemoteBuild(TARGET)

    const calls: string[][] = []
    const seen: Record<string, { document: string; application: string; choice: string | undefined }> = {}
    let printsWhileHeld = 2
    let booted = false
    const out: string[] = []
    const err: string[] = []
    const io: RollbackIo = {
      platform: "darwin",
      uid: 501,
      stateDirectory,
      applicationPath,
      launchAgentPath,
      cutoverFloor: "0.1.0",
      files: nodeRollbackFiles,
      sleep: async () => {},
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      run: async (argv) => {
        calls.push([...argv])
        seen[argv.slice(0, 2).join(" ")] = {
          document: await readFile(join(stateDirectory, "state-document.json"), "utf8"),
          application: await readFile(join(applicationPath, "build"), "utf8"),
          choice: await downgradeChoiceFor(stateDirectory, "brian@dev.internal").read(),
        }
        if (argv[1] === "bootout") booted = true
        if (argv[1] === "print") {
          if (!booted || printsWhileHeld === 0) return { exitCode: 113, stdout: "" }
          printsWhileHeld -= 1
          return { exitCode: 0, stdout: "state = SIGTERMed\n" }
        }
        return { exitCode: 0, stdout: "" }
      },
    }
    return { root, stateDirectory, applicationPath, launchAgentPath, io, calls, seen, out, err }
  }

  const listing = async (directory: string) => (await readdir(directory)).sort()

  test("without --yes it says what will be lost and changes nothing", async () => {
    const fixture = await rollbackFixture()
    const before = await listing(fixture.stateDirectory)

    const status = await runTendRollback([], fixture.io)

    expect(status).toBe(EXIT_REFUSED)
    expect(fixture.calls).toEqual([])
    expect(await listing(fixture.stateDirectory)).toEqual(before)
    expect(fixture.out.join("")).toBe(
      `tend rollback returns this Mac to Tend ${TARGET} from ${FROM}.\n` +
        `  The state document goes back from revision 50 to revision 40, written by Tend ${TARGET}.\n` +
        `  Conversations and changes since 2026-10-08T14:30:00.000Z will be lost.\n` +
        `  brian@dev.internal goes back from Tend 0.0.1-alpha.91 to ${TARGET} when this Mac next reaches it.\n` +
        `Run tend rollback --yes to go ahead.\n`,
    )
  })

  test("with --yes it stops the daemon, restores the kept document, puts the previous app back, chooses each newer remote's downgrade and relaunches", async () => {
    const fixture = await rollbackFixture()

    const status = await runTendRollback(["--yes"], fixture.io)

    expect(fixture.err).toEqual([])
    expect(status).toBe(EXIT_OK)
    expect(fixture.calls).toEqual([
      ["osascript", "-e", 'if application id "dev.michiadas.tend" is running then tell application id "dev.michiadas.tend" to quit'],
      ["launchctl", "bootout", "gui/501/dev.michiadas.tend.daemon"],
      ["launchctl", "print", "gui/501/dev.michiadas.tend.daemon"],
      ["launchctl", "print", "gui/501/dev.michiadas.tend.daemon"],
      ["launchctl", "print", "gui/501/dev.michiadas.tend.daemon"],
      ["launchctl", "bootstrap", "gui/501", fixture.launchAgentPath],
      ["open", fixture.applicationPath],
    ])
    expect(fixture.seen["launchctl bootout"]).toEqual({ document: document(FROM, 50), application: FROM, choice: undefined })
    expect(fixture.seen["launchctl bootstrap"]).toEqual({ document: document(TARGET, 40), application: TARGET, choice: "0.0.1-alpha.91" })
    expect(await downgradeChoiceFor(fixture.stateDirectory, "brian@older.internal").read()).toBeUndefined()
    expect(await listing(fixture.stateDirectory)).toEqual([
      "installs",
      "machines",
      "remote-station-ownership-v1.json",
      "state-document.json",
      `state-document.json.rolled-back-${FROM}`,
      `state-document.json.rolled-back-${FROM}.1`,
      `state-document.json.rolled-back-${FROM}.2`,
      `state-document.json.rolled-back-${FROM}.3`,
    ])
    expect(await readFile(join(fixture.stateDirectory, `state-document.json.rolled-back-${FROM}`), "utf8")).toBe(document(FROM, 50))
    expect(await readFile(join(fixture.stateDirectory, `state-document.json.rolled-back-${FROM}.3`), "utf8")).toBe(document(FROM, 47))
    expect(await listing(join(fixture.stateDirectory, "installs", "previous"))).toEqual([])
    expect(await readFile(join(fixture.stateDirectory, "installs", "rolled-back", `Tend-${FROM}.app`, "build"), "utf8")).toBe(FROM)
  })

  test("a daemon launchd still holds stops the rollback before anything moves", async () => {
    const fixture = await rollbackFixture()
    const io: RollbackIo = {
      ...fixture.io,
      run: async (argv) => {
        fixture.calls.push([...argv])
        return argv[1] === "print" ? { exitCode: 0, stdout: "state = running\n" } : { exitCode: 0, stdout: "" }
      },
    }
    const before = await listing(fixture.stateDirectory)

    expect(await runTendRollback(["--yes"], io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      "tend: launchd still holds dev.michiadas.tend.daemon after 30 s; nothing was moved. Run tend rollback --yes again.\n",
    )
    expect(fixture.calls.some((call) => call[1] === "bootstrap" || call[0] === "open")).toBe(false)
    expect(await listing(fixture.stateDirectory)).toEqual(before)
    expect(await readFile(join(fixture.applicationPath, "build"), "utf8")).toBe(FROM)
  })

  test("with no kept document and no newer remote there is nothing to roll back to", async () => {
    const fixture = await rollbackFixture()
    await rm(join(fixture.stateDirectory, `state-document.json.before-${TARGET}`))
    await downgradeChoiceFor(fixture.stateDirectory, "brian@dev.internal").noteRemoteBuild(FROM)

    expect(await runTendRollback(["--yes"], fixture.io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      `tend: ${fixture.stateDirectory} keeps no state document from an earlier build; there is nothing to roll back to.\n`,
    )
    expect(fixture.calls).toEqual([])
  })

  test("once the Mac is back, a second rollback chooses each still-newer remote's downgrade again and touches nothing else", async () => {
    const fixture = await rollbackFixture()
    expect(await runTendRollback(["--yes"], fixture.io)).toBe(EXIT_OK)
    await downgradeChoiceFor(fixture.stateDirectory, "brian@dev.internal").consume()
    await writeFile(join(fixture.stateDirectory, "state-document.json"), document(TARGET, 41))
    const before = await listing(fixture.stateDirectory)
    fixture.calls.length = 0
    fixture.out.length = 0

    const status = await runTendRollback(["--yes"], fixture.io)

    expect(fixture.err).toEqual([])
    expect(status).toBe(EXIT_OK)
    expect(fixture.calls).toEqual([])
    expect(fixture.out.join("")).toBe(
      `tend rollback leaves this Mac on Tend ${TARGET} and returns its remotes to it.\n` +
        `  brian@dev.internal goes back from Tend 0.0.1-alpha.91 to ${TARGET} when this Mac next reaches it.\n` +
        `Chose the downgrade of brian@dev.internal from Tend 0.0.1-alpha.91.\n`,
    )
    expect(await downgradeChoiceFor(fixture.stateDirectory, "brian@dev.internal").read()).toBe("0.0.1-alpha.91")
    expect(await listing(fixture.stateDirectory)).toEqual(before)
    expect(await readFile(join(fixture.stateDirectory, "state-document.json"), "utf8")).toBe(document(TARGET, 41))
    expect(await readFile(join(fixture.applicationPath, "build"), "utf8")).toBe(TARGET)
  })

  test("a rollback from a build rolled back from before sets the newer document aside under the next free name", async () => {
    const fixture = await rollbackFixture()
    const earlier = `state-document.json.rolled-back-${FROM}`
    await writeFile(join(fixture.stateDirectory, earlier), document(FROM, 30))
    await mkdir(join(fixture.stateDirectory, "installs", "rolled-back", `Tend-${FROM}.app`), { recursive: true })

    expect(await runTendRollback(["--yes"], fixture.io)).toBe(EXIT_OK)

    expect(await readFile(join(fixture.stateDirectory, earlier), "utf8")).toBe(document(FROM, 30))
    expect(await readFile(join(fixture.stateDirectory, `${earlier}.~2~`), "utf8")).toBe(document(FROM, 50))
    expect(await readFile(join(fixture.stateDirectory, `${earlier}.~2~.3`), "utf8")).toBe(document(FROM, 47))
    expect(await readFile(join(fixture.stateDirectory, "state-document.json"), "utf8")).toBe(document(TARGET, 40))
    expect(await readFile(join(fixture.stateDirectory, "installs", "rolled-back", `Tend-${FROM}.~2~.app`, "build"), "utf8")).toBe(FROM)
  })

  test("a previous Tend of another build is refused before anything moves", async () => {
    const fixture = await rollbackFixture()
    const previous = join(fixture.stateDirectory, "installs", "previous", "Tend.app")
    await writeFile(join(previous, "Contents", "Info.plist"), infoPlist("0.0.1-alpha.88"))

    expect(await runTendRollback(["--yes"], fixture.io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      `tend: ${previous} is Tend 0.0.1-alpha.88, not ${TARGET}, which kept the state document.\n`,
    )
    expect(fixture.calls).toEqual([])
  })

  test("a rollback target older than the cutover is refused before anything moves", async () => {
    const fixture = await rollbackFixture()
    const io: RollbackIo = { ...fixture.io, cutoverFloor: FROM }
    const before = await listing(fixture.stateDirectory)
    const beforeSlot = join(fixture.stateDirectory, `state-document.json.before-${TARGET}`)

    expect(await runTendRollback(["--yes"], io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      `tend: Tend ${TARGET} predates ${FROM}, which moved phones to the new relay; Tend cannot roll back past it.\n`,
    )
    expect(fixture.calls).toEqual([])
    expect(await readFile(join(fixture.stateDirectory, "state-document.json"), "utf8")).toBe(document(FROM, 50))
    expect(await readFile(beforeSlot, "utf8")).toBe(document(TARGET, 40))
    expect(await readFile(join(fixture.stateDirectory, "installs", "previous", "Tend.app", "build"), "utf8")).toBe(TARGET)
    expect(await downgradeChoiceFor(fixture.stateDirectory, "brian@dev.internal").read()).toBeUndefined()
    expect(await downgradeChoiceFor(fixture.stateDirectory, "brian@older.internal").read()).toBeUndefined()
    expect(await listing(fixture.stateDirectory)).toEqual(before)
  })

  test("the remotes-only plan never downgrades a remote below the cutover", async () => {
    const fixture = await rollbackFixture()
    await rm(join(fixture.stateDirectory, `state-document.json.before-${TARGET}`))
    await writeFile(join(fixture.stateDirectory, "state-document.json"), document(TARGET, 40))
    const io: RollbackIo = { ...fixture.io, cutoverFloor: FROM }
    const before = await listing(fixture.stateDirectory)

    expect(await runTendRollback(["--yes"], io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      `tend: Tend ${TARGET} predates ${FROM}, which moved phones to the new relay; Tend cannot roll back past it.\n`,
    )
    expect(fixture.calls).toEqual([])
    expect(await downgradeChoiceFor(fixture.stateDirectory, "brian@dev.internal").read()).toBeUndefined()
    expect(await listing(fixture.stateDirectory)).toEqual(before)
  })

  test("an app move that fails after the daemon is booted out leaves Tend and its document in place, says so, and still relaunches it", async () => {
    const fixture = await rollbackFixture()
    const previous = join(fixture.stateDirectory, "installs", "previous", "Tend.app")
    const io: RollbackIo = {
      ...fixture.io,
      files: {
        ...nodeRollbackFiles,
        move: async (from, to) => {
          if (from === previous) throw new Error(`EACCES: permission denied, rename '${from}' -> '${to}'`)
          await nodeRollbackFiles.move(from, to)
        },
      },
    }
    const before = await listing(fixture.stateDirectory)

    expect(await runTendRollback(["--yes"], io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe(
      `tend: tend rollback stopped part way: EACCES: permission denied, rename '${previous}' -> '${fixture.applicationPath}'. Only the steps printed above were done; Tend starts again as it stands.\n`,
    )
    expect(fixture.out.join("")).not.toContain("Restored")
    expect(fixture.out.join("")).not.toContain("Returned Tend")
    expect(await readFile(join(fixture.applicationPath, "build"), "utf8")).toBe(FROM)
    expect(await readFile(join(fixture.stateDirectory, "state-document.json"), "utf8")).toBe(document(FROM, 50))
    expect((await listing(fixture.stateDirectory)).filter((name) => name !== "installs")).toEqual(before.filter((name) => name !== "installs"))
    expect(fixture.calls.slice(-2)).toEqual([
      ["launchctl", "bootstrap", "gui/501", fixture.launchAgentPath],
      ["open", fixture.applicationPath],
    ])
  })

  test("a document move that fails after the app is returned puts the newer app back, prints each document move it made, and still relaunches", async () => {
    const fixture = await rollbackFixture()
    const io: RollbackIo = {
      ...fixture.io,
      files: {
        ...nodeRollbackFiles,
        keepAlso: async (path, alias) => { throw new Error(`EACCES: permission denied, link '${path}' -> '${alias}'`) },
      },
    }

    expect(await runTendRollback(["--yes"], io)).toBe(EXIT_REFUSED)

    const aside = `state-document.json.rolled-back-${FROM}`
    expect(fixture.out.join("")).toContain(
      `Returned Tend ${TARGET} to ${fixture.applicationPath}; Tend ${FROM} is at ${join(fixture.stateDirectory, "installs", "rolled-back", `Tend-${FROM}.app`)}.\n` +
        `Moved state-document.json.1 aside as ${aside}.1.\n` +
        `Moved state-document.json.2 aside as ${aside}.2.\n` +
        `Moved state-document.json.3 aside as ${aside}.3.\n` +
        `Put Tend ${FROM} back at ${fixture.applicationPath}.\n`,
    )
    expect(fixture.out.join("")).not.toContain("Restored")
    expect(fixture.err.join("")).toContain("tend: tend rollback stopped part way: EACCES: permission denied, link")
    expect(await readFile(join(fixture.applicationPath, "build"), "utf8")).toBe(FROM)
    expect(await readFile(join(fixture.stateDirectory, "installs", "previous", "Tend.app", "build"), "utf8")).toBe(TARGET)
    expect(await readFile(join(fixture.stateDirectory, "state-document.json"), "utf8")).toBe(document(FROM, 50))
    expect(fixture.calls.slice(-2)).toEqual([
      ["launchctl", "bootstrap", "gui/501", fixture.launchAgentPath],
      ["open", fixture.applicationPath],
    ])
  })

  test("a remote station ownership ledger the daemon would refuse stops the rollback before anything moves", async () => {
    const fixture = await rollbackFixture()
    const ledger = join(fixture.stateDirectory, "remote-station-ownership-v1.json")
    const valid = JSON.parse(await readFile(ledger, "utf8"))
    await writeFile(ledger, JSON.stringify({ ...valid, stations: [...valid.stations, valid.stations[0]] }))

    expect(await runTendRollback(["--yes"], fixture.io)).toBe(EXIT_REFUSED)

    expect(fixture.err.join("")).toBe("tend: The remote station ownership ledger is invalid.\n")
    expect(fixture.calls).toEqual([])
  })

  test("off the Mac it refuses", async () => {
    const fixture = await rollbackFixture()

    expect(await runTendRollback(["--yes"], { ...fixture.io, platform: "linux" })).toBe(EXIT_USAGE)
    expect(fixture.err.join("")).toBe("tend: tend rollback runs on the Mac; it rolls each remote back from there.\n")
  })
})

test("a station load waiting on the configuration owner is its own refusal with its code, never \"no daemon\" (R-536)", () => {
  const pending = decodeStationRefusal("station-load-pending", stationLoadWaitsOnOwner("replace-26aa153b"))
  expect(refusalOf(pending, "/tmp/test-tend.sock")).toEqual({
    sentence: stationLoadWaitsOnOwner("replace-26aa153b"),
    isUnreachable: false,
    code: "station-load-pending",
  })
  expect(refusalOf(pending, "/tmp/test-tend.sock").sentence).toContain("the Tend app that owns your configuration")
})
