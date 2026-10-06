import { describe, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, rmdir, unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { resolve } from "node:path"

import { LAST_REPLY_STATUS_KEY as PROTOCOL_LAST_REPLY_STATUS_KEY } from "../../../../packages/protocol/src/provider-output-rate"
import { REFUSAL_SENTENCE_MAX_CHARS as PROTOCOL_REFUSAL_SENTENCE_MAX_CHARS } from "../../../../packages/protocol/src/refusal-sentence"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { STILL_RUNNING_OPENING as CLI_STILL_RUNNING_OPENING } from "../../../cli/src/cli"
import {
  createTendPiExtension,
  replayActionInvocation,
  TEND_TOOL_NAME,
  tendMcpServerFor,
  type PiCommandDefinition,
  LAST_REPLY_STATUS_KEY,
  REFUSAL_SENTENCE_MAX_CHARS,
  STILL_RUNNING_OPENING,
  type PiExtensionApi,
  type PiMessageEventHandler,
  type PiToolDefinition,
  type TendPiWire,
} from "./pi-extension"

const commandsOf = (tool: PiToolDefinition): string[] =>
  tool.description
    .split("\n")
    .flatMap((line) => {
      const match = /^- ([^:]+):/.exec(line)
      return match === null ? [] : [match[1]!]
    })

const TEND_FROM_CHECKOUT = resolve(import.meta.dir, "../../../cli/bin/tend")

type PiHandlers = {
  session_start?: () => void | Promise<void>
  session_shutdown?: () => void | Promise<void>
  message_start?: PiMessageEventHandler
  message_end?: PiMessageEventHandler
}

type PiCommandRegistration = PiCommandDefinition & { readonly name: string }

const flush = async () => {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

const fakeTimers = () => {
  type Timer = {
    readonly run: () => void
    readonly delayMs: number
    cleared: boolean
    fired: boolean
  }
  const timers: Timer[] = []
  return {
    timers,
    api: {
      setTimeout: (run: () => void, delayMs: number) => {
        const timer: Timer = { run, delayMs, cleared: false, fired: false }
        timers.push(timer)
        return timer
      },
      clearTimeout: (handle: unknown) => {
        const timer = handle as Timer
        timer.cleared = true
      },
    },
    fireNext: (matches: (timer: Timer) => boolean = () => true) => {
      const timer = timers.find((timer) => !timer.cleared && !timer.fired && matches(timer))
      if (timer === undefined) throw new Error("no such timer is pending")
      timer.fired = true
      timer.run()
      return timer.delayMs
    },
    pending: () =>
      timers.filter(({ cleared, fired }) => !cleared && !fired),
  }
}

const fakePi = (
  handlers: PiHandlers,
  registrations: PiToolDefinition[],
  active: string[][],
  commands: PiCommandRegistration[] = [],
): PiExtensionApi => {
  const tools = new Map<string, PiToolDefinition>()
  return {
    registerTool: (tool) => {
      registrations.push(tool)
      tools.set(tool.name, tool)
    },
    getAllTools: () => [
      { name: "read" },
      { name: "bash" },
      ...[...tools].map(([name]) => ({ name })),
    ],
    getActiveTools: () => active.at(-1) ?? ["read", "bash"],
    setActiveTools: (names) => active.push([...names]),
    registerCommand: (name, command) => {
      commands.push({ name, ...command })
    },
    on: ((event: keyof PiHandlers, handler: never) => {
      handlers[event] = handler
    }) as PiExtensionApi["on"],
  }
}

const rejectedMessage = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    return (error as Error).message
  }
  throw new Error("expected the Pi tool call to reject")
}

const withDefaultWireTool = async (
  run: (
    tool: PiToolDefinition,
    controls: {
      reply(status: number, body: string): void
      stopServer(): Promise<void>
      toolReads(): number
      boardChanged(): boolean
    },
  ) => Promise<void>,
) => {
  const directory = await mkdtemp("/tmp/tend-pi-extension-")
  const socketPath = join(directory, "tend.sock")
  let response = { status: 200, body: "{}" }
  let stopped = false
  let toolReads = 0
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined
  const line = (event: Record<string, unknown>) => new TextEncoder().encode(JSON.stringify(event) + "\n")
  const server = Bun.serve({
    unix: socketPath,
    fetch: (request) => {
      const path = new URL(request.url).pathname
      if (path === "/v1/health") {
        return Response.json({ status: "ready" })
      }
      if (path === "/v1/board/changes") {
        return new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => {
              feed = controller
              for (const event of [{ type: "hello" }, { type: "status", status: "ready" }, { type: "changed" }]) controller.enqueue(line(event))
            },
            cancel: () => {
              feed = undefined
            },
          }),
          { headers: { "content-type": "application/x-ndjson" } },
        )
      }
      if (path === "/v1/rpc/tools") {
        toolReads += 1
        return Response.json({
          tools: [
            {
              name: "sessions.kill",
              description: "Kill this session.",
              input: { type: "object", additionalProperties: false },
            },
          ],
        })
      }
      if (path === "/v1/rpc/sessions.kill") {
        return new Response(response.body, {
          status: response.status,
          headers: { "content-type": "application/json" },
        })
      }
      return new Response(null, { status: 404 })
    },
  })
  const handlers: PiHandlers = {}
  const registrations: PiToolDefinition[] = []
  createTendPiExtension({
    timers: testClock({ startsAt: 0 }).timers, now: () => 0,
    environment: {
      PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
      TEND_SOCKET: socketPath,
      TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
    },
    tendExecutable: TEND_FROM_CHECKOUT,
  })(fakePi(handlers, registrations, [["read"]]))

  const stopServer = async () => {
    if (stopped) return
    stopped = true
    await server.stop(true)
  }

  try {
    await handlers.session_start?.()
    expect(registrations).toHaveLength(1)
    await run(registrations[0]!, {
      reply: (status, body) => {
        response = { status, body }
      },
      stopServer,
      toolReads: () => toolReads,
      boardChanged: () => {
        if (feed === undefined) return false
        feed.enqueue(line({ type: "changed" }))
        return true
      },
    })
  } finally {
    await handlers.session_shutdown?.()
    await stopServer()
    await unlink(socketPath).catch(() => undefined)
    await rmdir(directory)
  }
}

const replayClock = () => {
  const clock = testClock({ startsAt: 0 })
  const armed: Array<ReturnType<typeof Promise.withResolvers<number>>> = [Promise.withResolvers<number>()]
  return {
    clock: { ...clock, ...{
      setTimeout: (run: () => void, delayMs: number) => {
        armed[armed.length - 1]!.resolve(delayMs)
        armed.push(Promise.withResolvers<number>())
        return clock.timers.setTimeout(run, delayMs)
      },
      clearTimeout: (handle: unknown) => clock.timers.clearTimeout(handle),
    } },
    nextArmed: (): Promise<number> => armed.at(-1)!.promise,
  }
}

describe("the shipped Pi program adapter", () => {
  test("registers /reload as an in-place Pi resource reload", async () => {
    const handlers: PiHandlers = {}
    const commands: PiCommandRegistration[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => ({
        listTools: async () => ({ tools: [] }),
        invoke: async () => ({}),
        watch: () => () => {},
      }),
    })(fakePi(handlers, [], [["read"]], commands))

    expect(commands.map(({ name }) => name)).toContain("reload")
    let reloads = 0
    await commands.find(({ name }) => name === "reload")!.handler("", {
      reload: async () => {
        reloads += 1
      },
    })
    expect(reloads).toBe(1)
  })

  test("on pi 1.0, registers the launcher's `tend mcp` as the session's codemode MCP server — and none without a credential", async () => {
    const quietWire: TendPiWire = { listTools: async () => ({ tools: [] }), invoke: async () => ({}), watch: () => () => {} }
    const servers: { name: string; config: unknown }[] = []
    const withMcp = (handlers: PiHandlers): PiExtensionApi => ({
      ...fakePi(handlers, [], [["read"]]),
      registerMcpServer: (name, config) => { servers.push({ name, config }) },
    })
    const credentialed: PiHandlers = {}
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210" },
      tendExecutable: "/state/program-adapters-v1/bin/tend",
      connect: () => quietWire,
    })(withMcp(credentialed))
    await credentialed.session_start?.()
    expect(servers).toEqual([{ name: "tend", config: tendMcpServerFor("/state/program-adapters-v1/bin/tend") }])
    expect(tendMcpServerFor("/x/tend")).toMatchObject({ command: "/x/tend", args: ["mcp"], exposure: "codemode" })

    const uncredentialed: PiHandlers = {}
    createTendPiExtension({ timers: testClock({ startsAt: 0 }).timers, now: () => 0, environment: {}, connect: () => quietWire })(withMcp(uncredentialed))
    await expect(uncredentialed.session_start?.()).rejects.toThrow("Tend's agent tools are unavailable.")
    expect(servers).toHaveLength(1)
  })

  test("reads the injected credential, registers the scoped schemas, and calls the exact procedure", async () => {
    const token = "0123456789abcdef0123456789abcdef"
    const calls: unknown[] = []
    let watched: (() => void) | undefined
    const descriptors = [
      {
        name: "sessions.kill",
        description: "Kill this session.",
        input: {
          type: "object",
          properties: {},
          required: [],
          additionalProperties: false,
        },
      },
      {
        name: "actions.workers.work",
        description: "Do the assigned work.",
        input: {
          type: "object",
          properties: { note: { type: "string" } },
          required: ["note"],
          additionalProperties: false,
        },
      },
    ]
    const wire: TendPiWire = {
      listTools: async () => ({ tools: descriptors }),
      invoke: async (name, input, invocationId) => {
        calls.push({ name, input, invocationId })
        return { accepted: true }
      },
      watch: (changed) => {
        watched = changed
        return () => {
          watched = undefined
        }
      },
    }
    const credentials: unknown[] = []
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read", "bash"]]
    const extension = createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: token,
      },
      connect: (credential) => {
        credentials.push(credential)
        return wire
      },
    })

    extension(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    expect(credentials).toEqual([
      { socketPath: "/tmp/tend.sock", token },
    ])
    expect(watched).toBeDefined()
    expect(registrations.map(({ name, label }) => [name, label])).toEqual([
      [TEND_TOOL_NAME, TEND_TOOL_NAME],
    ])
    expect(commandsOf(registrations[0]!)).toEqual(
      descriptors.map(({ name }) => name),
    )
    expect(registrations[0]!.parameters).toMatchObject({
      type: "object",
      required: ["command"],
      additionalProperties: false,
    })
    for (const descriptor of descriptors) {
      expect(registrations[0]!.description).toContain(
        `- ${descriptor.name}: ${descriptor.description} Input schema: ${JSON.stringify(descriptor.input)}`,
      )
    }
    expect(active.at(-1)).toEqual(["read", "bash", TEND_TOOL_NAME])

    const result = await registrations[0]!.execute(
      "pi-call-7",
      { command: "actions.workers.work", input: { note: "ship it" } },
      undefined,
    )
    expect(calls).toEqual([
      {
        name: "actions.workers.work",
        input: { note: "ship it" },
        invocationId: "pi-call-7",
      },
    ])
    expect(result).toEqual({
      content: [{ type: "text", text: JSON.stringify({ accepted: true }) }],
      details: { accepted: true },
    })
    expect(JSON.stringify({ registrations, result })).not.toContain(token)

    await handlers.session_shutdown?.()
    expect(watched).toBeUndefined()
  })

  test("board image reads reach Pi as image content without base64 repeated in text or details", async () => {
    const handlers: PiHandlers = {}, registrations: PiToolDefinition[] = []
    const { boardToImage } = await import("../boards/board-image")
    const image = { board: "plan", revision: 3, ...await boardToImage({ revision: 3, shapes: [] }) }
    let reply: unknown = image
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "0123456789abcdef0123456789abcdef" },
      connect: () => ({
        listTools: async () => ({ tools: [{ name: "board.read", description: "Read a board", input: { type: "object" } }] }),
        invoke: async () => reply,
        watch: () => () => {},
      }),
    })(fakePi(handlers, registrations, [["read"]]))
    await handlers.session_start?.()
    try {
      const result = await registrations[0]!.execute("image-1", { command: "board.read", input: { board: "plan", as: "image" } }, undefined)
      expect(result.content[1]).toEqual({ type: "image", mimeType: "image/png", data: image.data })
      expect(JSON.stringify(result.content[0])).not.toContain(image.data)
      expect(result.details).toEqual({ board: "plan", revision: 3, mimeType: "image/png", width: image.width, height: image.height })
      reply = { board: "plan", svg: "<svg/>" }
      await expect(registrations[0]!.execute("image-2", { command: "board.read", input: { board: "plan", as: "image" } }, undefined)).rejects.toThrow("did not return a PNG")
    } finally { await handlers.session_shutdown?.() }
  })

  test("surfaces an exact speakable daemon refusal from an invoke", async () => {
    await withDefaultWireTool(async (tool, { reply }) => {
      reply(
        400,
        JSON.stringify({
          error: { message: "The worker model route is invalid." },
        }),
      )

      expect(
        await rejectedMessage(
          tool.execute("pi-refusal-1", { command: "sessions.kill" }, undefined),
        ),
      ).toBe("The worker model route is invalid.")
    })
  })

  test("an obsolete self-kill guess teaches the durable archive path", async () => {
    const asked: string[] = []
    const wire: TendPiWire = {
      listTools: async () => ({
        tools: [
          {
            name: "sessions.archive",
            description: "Archive this session and preserve its record.",
            input: { type: "object", additionalProperties: false },
          },
          {
            name: "sessions.send",
            description: "Send mail to another session.",
            input: { type: "object", additionalProperties: false },
          },
        ],
      }),
      invoke: async (name) => {
        asked.push(name)
        throw Object.assign(new Error("not in reach"), {
          name: "TendPiRefusal",
        })
      },
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, [["read"]]))
    await handlers.session_start?.()

    expect(
      await rejectedMessage(
        registrations[0]!.execute(
          "obsolete-self-kill",
          { command: "sessions.kill", input: {} },
          undefined,
        ),
      ),
    ).toBe(
      'No command "sessions.kill" in this session\'s catalogue. To finish without discarding its record, call sessions.archive with {}. To wake another resting session, send it mail with sessions.send { id, body, delivery: "queue" }.',
    )
    expect(asked).toEqual(["sessions.kill"])
  })

  test("keeps malformed daemon refusal bodies opaque", async () => {
    await withDefaultWireTool(async (tool, { reply }) => {
      const malformed = [
        "not JSON",
        JSON.stringify({
          error: { message: "hostile detail", secret: "must not cross" },
        }),
        JSON.stringify({ error: { message: "x".repeat(REFUSAL_SENTENCE_MAX_CHARS + 1) } }),
        JSON.stringify({ error: { message: "invalid\nroute" } }),
      ]

      for (const [index, body] of malformed.entries()) {
        reply(400, body)
        expect(
          await rejectedMessage(
            tool.execute(
              `pi-malformed-${index}`,
              { command: "sessions.kill" },
              undefined,
            ),
          ),
        ).toBe("Tend's agent tools are unavailable.")
      }
      expect(REFUSAL_SENTENCE_MAX_CHARS).toBe(PROTOCOL_REFUSAL_SENTENCE_MAX_CHARS)
    })
  })

  test("keeps server and network failures opaque", async () => {
    await withDefaultWireTool(async (tool, { reply, stopServer }) => {
      reply(
        500,
        JSON.stringify({
          error: { message: "The worker model route is invalid." },
        }),
      )
      expect(
        await rejectedMessage(
          tool.execute("pi-server-failure", { command: "sessions.kill" }, undefined),
        ),
      ).toBe("Tend's agent tools are unavailable.")

      await stopServer()
      expect(
        await rejectedMessage(
          tool.execute("pi-network-failure", { command: "sessions.kill" }, undefined),
        ),
      ).toBe("Tend's agent tools are unavailable.")
    })
  })

  const withStillRunningTend = async (run: (tool: PiToolDefinition, replay: ReturnType<typeof replayClock>) => Promise<void>) => {
    const directory = await mkdtemp("/tmp/tend-pi-still-running-")
    const executable = join(directory, "tend")
    const asked = join(directory, "asked")
    const tools = JSON.stringify([
      { name: "actions.workers.lock", description: "Activate every node.", input: { type: "object" } },
      { name: "sessions.await", description: "Wait for mail.", input: { type: "object" } },
    ])
    await writeFile(
      executable,
      [
        "#!/bin/sh",
        `if [ "$1" = tools ]; then printf '%s' '${tools}'; exit 0; fi`,
        `if [ "$2" = sessions.await ]; then printf '%s\\n' 'tend: ${STILL_RUNNING_OPENING}sessions.await after 60s; call it again' >&2; exit 3; fi`,
        `if [ ! -f '${asked}' ]; then : > '${asked}'; printf '%s\\n' 'tend: ${STILL_RUNNING_OPENING}actions.workers.lock after 60s; read the board for its answer (invocation pi-lock-1)' >&2; exit 3; fi`,
        `printf '%s' '{"activated":["perf-gate"],"running":["perf-gate"]}'`,
        "",
      ].join("\n"),
    )
    await chmod(executable, 0o755)
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const replay = replayClock()
    createTendPiExtension({
      timers: replay.clock, now: replay.clock.now,
      environment: { TEND_SOCKET: join(directory, "tend.sock"), TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210" },
      tendExecutable: executable,
    })(fakePi(handlers, registrations, [["read"]]))
    try {
      await handlers.session_start?.()
      expect(registrations).toHaveLength(1)
      await run(registrations[0]!, replay)
    } finally {
      await handlers.session_shutdown?.()
      await rm(directory, { recursive: true, force: true })
    }
  }

  test("an action the daemon is still working on replays under its invocation id until the answer arrives (CS-11)", async () => {
    await withStillRunningTend(async (tool, replay) => {
      const replayArmed = replay.nextArmed()
      const executing = tool.execute("pi-lock-1", { command: "actions.workers.lock", input: {} }, undefined)
      expect(await replayArmed).toBe(250)
      await replay.clock.advance(250)
      const result = await executing
      expect(result.details).toEqual({ activated: ["perf-gate"], running: ["perf-gate"] })
    })
    expect(STILL_RUNNING_OPENING).toBe(CLI_STILL_RUNNING_OPENING)
  })

  test("a read the daemon is still working on hears the CLI's sentence (CS-11)", async () => {
    await withStillRunningTend(async (tool) => {
      expect(await rejectedMessage(tool.execute("pi-await-1", { command: "sessions.await", input: {} }, undefined))).toBe(
        `${STILL_RUNNING_OPENING}sessions.await after 60s; call it again`,
      )
    })
  })

  const ANSWER_BOUND_BYTES = 512 * 1024

  const answerOfBytes = (bytes: number, tail: string): string => {
    const frame = `{"text":"${tail}"}`
    return `{"text":"${"a".repeat(bytes - Buffer.byteLength(frame))}${tail}"}`
  }

  const withAnsweringTend = async (
    answers: Readonly<Record<string, string>>,
    run: (tool: PiToolDefinition, asked: () => Promise<string[]>) => Promise<void>,
  ) => {
    const directory = await mkdtemp("/tmp/tend-pi-oversized-")
    const executable = join(directory, "tend")
    const asked = join(directory, "asked")
    await writeFile(
      join(directory, "tools.json"),
      JSON.stringify(Object.keys(answers).map((name) => ({ name, description: "Answer.", input: { type: "object" } }))),
    )
    for (const [name, answer] of Object.entries(answers)) await writeFile(join(directory, `${name}.json`), answer)
    await writeFile(
      executable,
      [
        "#!/bin/sh",
        `if [ "$1" = tools ]; then cat '${directory}/tools.json'; exit 0; fi`,
        `printf '%s\\n' "$2 $6" >> '${asked}'`,
        `cat "${directory}/$2.json"`,
        "",
      ].join("\n"),
    )
    await chmod(executable, 0o755)
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: { TEND_SOCKET: join(directory, "tend.sock"), TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210" },
      tendExecutable: executable,
    })(fakePi(handlers, registrations, [["read"]]))
    try {
      await handlers.session_start?.()
      expect(registrations).toHaveLength(1)
      await run(registrations[0]!, async () => (await Bun.file(asked).text()).trim().split("\n"))
    } finally {
      await handlers.session_shutdown?.()
      await rm(directory, { recursive: true, force: true })
    }
  }

  test("an answer up to the byte bound is delivered whole, multi-byte text at its edge included", async () => {
    const below = answerOfBytes(ANSWER_BOUND_BYTES - 1, "")
    const at = answerOfBytes(ANSWER_BOUND_BYTES, "😀")
    expect(Buffer.byteLength(at)).toBe(ANSWER_BOUND_BYTES)
    await withAnsweringTend({ "board.below": below, "board.at": at, "board.small": '{"ok":true}' }, async (tool) => {
      expect((await tool.execute("pi-below", { command: "board.below", input: {} }, undefined)).details).toEqual(JSON.parse(below))
      expect((await tool.execute("pi-at", { command: "board.at", input: {} }, undefined)).details).toEqual(JSON.parse(at))
      expect(await tool.execute("pi-small", { command: "board.small", input: {} }, undefined)).toEqual({
        content: [{ type: "text", text: '{"ok":true}' }],
        details: { ok: true },
      })
    })
  })

  test("an answer past the byte bound is refused with what to do, never as unavailable, and an action is not replayed", async () => {
    const overByAHalfCharacter = answerOfBytes(ANSWER_BOUND_BYTES + 1, "😀")
    expect(overByAHalfCharacter.length).toBeLessThan(ANSWER_BOUND_BYTES)
    await withAnsweringTend(
      { "board.over": overByAHalfCharacter, "actions.workers.inspect": answerOfBytes(ANSWER_BOUND_BYTES + 1, "") },
      async (tool, asked) => {
        expect(await rejectedMessage(tool.execute("pi-over", { command: "board.over", input: {} }, undefined))).toBe(
          "Tend ran board.over, but its answer was over 512 KiB and was not delivered. Do not run it again; read what you need with a narrower call.",
        )
        expect(
          await rejectedMessage(tool.execute("pi-inspect-1", { command: "actions.workers.inspect", input: {} }, undefined)),
        ).toBe(
          "Tend ran actions.workers.inspect, but its answer was over 512 KiB and was not delivered. Do not run it again; read what you need with a narrower call.",
        )
        expect(await asked()).toEqual(["board.over pi-over", "actions.workers.inspect pi-inspect-1"])
      },
    )
  })

  test("the wrapper is the CLI: a call through the real \`tend\` reaches the daemon with its credential and replay key", async () => {
    await withDefaultWireTool(async (tool, { reply }) => {
      reply(200, JSON.stringify({ killed: true }))
      const result = await tool.execute(
        "pi-call-9",
        { command: "sessions.kill", input: {} },
        undefined,
      )
      expect(result.details).toEqual({ killed: true })
      expect(commandsOf(tool)).toEqual(["sessions.kill"])
    })
  })

  test("an action replays a lost acknowledgement with the same invocation id", async () => {
    const invocationId = "pi-delegate-1"
    const calls: string[] = []
    const delays: number[] = []
    const retryable = new Error("acknowledgement lost")
    const result = await replayActionInvocation(
      "actions.workers.delegate",
      undefined,
      async () => {
        calls.push(invocationId)
        if (calls.length === 1) throw retryable
        return { status: "accepted", slot: "slot-1" }
      },
      {
        retryable: (error) => error === retryable,
        wait: async (delayMs) => {
          delays.push(delayMs)
        },
      },
    )

    expect(result).toEqual({ status: "accepted", slot: "slot-1" })
    expect(calls).toEqual([invocationId, invocationId])
    expect(delays).toEqual([250])
  })

  test("a command outside the session's reach is the daemon's refusal, never the tool's acceptance", async () => {
    const descriptors = [
      {
        name: "actions.workers.work",
        description: "Do the assigned work.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    const asked: string[] = []
    const wire: TendPiWire = {
      listTools: async () => ({ tools: descriptors }),
      invoke: async (name) => {
        asked.push(name)
        throw Object.assign(
          new Error("The Tend session credential cannot reach that procedure."),
          { name: "TendPiRefusal" },
        )
      },
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, [["read"]]))
    await handlers.session_start?.()

    const tool = registrations[0]!
    expect(commandsOf(tool)).toEqual(["actions.workers.work"])
    expect(
      (tool.parameters as { properties: { command: Record<string, unknown> } })
        .properties.command.enum,
    ).toBeUndefined()
    expect(
      (tool.parameters as { properties: { command: { description: string } } })
        .properties.command.description,
    ).toContain("actions.workers.work")
    expect(
      await rejectedMessage(
        tool.execute("pi-reach-1", { command: "sessions.spawn", input: {} }, undefined),
      ),
    ).toBe(
      'No command "sessions.spawn" in this session\'s catalogue. The commands are: actions.workers.work.',
    )
    expect(asked).toEqual(["sessions.spawn"])
    expect(
      await rejectedMessage(
        tool.execute("pi-reach-1b", { command: "actions.workers.work", input: {} }, undefined),
      ),
    ).toBe("Tend's agent tools are unavailable.")
    expect(
      await rejectedMessage(tool.execute("pi-reach-2", {}, undefined)),
    ).toBe("The tend tool needs a command.")
    expect(
      await rejectedMessage(
        tool.execute("pi-reach-3", { command: "actions.workers.work", input: 4 }, undefined),
      ),
    ).toBe("The tend tool's input must be an object.")
  })

  test("a stream revision replaces the active owned tools after a move", async () => {
    let descriptors = [
      {
        name: "sessions.kill",
        description: "Kill this session.",
        input: { type: "object", additionalProperties: false },
      },
      {
        name: "actions.workers.work",
        description: "Work here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    let changed: (() => void) | undefined
    const wire: TendPiWire = {
      listTools: async () => ({ tools: descriptors }),
      invoke: async () => ({}),
      watch: (onChange) => {
        changed = onChange
        return () => {}
      },
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    const clock = testClock({ startsAt: 0 })
    createTendPiExtension({
      timers: clock.timers, now: clock.now,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    descriptors = [
      descriptors[0]!,
      {
        name: "sessions.draw",
        description: "Draw this session's card.",
        input: { type: "object", additionalProperties: false },
      },
      {
        name: "actions.reviewers.review",
        description: "Review here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    changed?.()
    await flush()

    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    expect(registrations).toHaveLength(2)
    expect(commandsOf(registrations.at(-1)!)).toEqual([
      "sessions.kill",
      "sessions.draw",
      "actions.reviewers.review",
    ])
  })

  test("a successful action does not resolve before its current scoped tools are visible", async () => {
    let descriptors = [
      {
        name: "actions.intake.advance",
        description: "Advance from Intake.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    let listCalls = 0
    const wire: TendPiWire = {
      listTools: async () => {
        listCalls += 1
        return { tools: descriptors }
      },
      invoke: async () => {
        descriptors = [
          {
            name: "actions.inspect.advance",
            description: "Advance from Inspect.",
            input: { type: "object", additionalProperties: false },
          },
        ]
        return {}
      },
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    expect(commandsOf(registrations[0]!)).toEqual(["actions.intake.advance"])
    await registrations[0]!.execute(
      "move-alpha",
      { command: "actions.intake.advance" },
      undefined,
    )

    expect(listCalls).toBe(2)
    expect(commandsOf(registrations.at(-1)!)).toEqual(["actions.inspect.advance"])
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
  })

  test("coalesces stream revisions while a tool refresh is in flight", async () => {
    let descriptors = [
      {
        name: "sessions.kill",
        description: "Kill this session.",
        input: { type: "object", additionalProperties: false },
      },
      {
        name: "actions.workers.work",
        description: "Work here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    let changed: (() => void) | undefined
    let releaseRefresh: (() => void) | undefined
    const heldRefresh = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    let listCalls = 0
    const wire: TendPiWire = {
      listTools: async () => {
        listCalls += 1
        if (listCalls === 2) await heldRefresh
        return { tools: descriptors }
      },
      invoke: async () => ({}),
      watch: (onChange) => {
        changed = onChange
        return () => {}
      },
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, [["read"]]))
    await handlers.session_start?.()

    descriptors = [
      descriptors[0]!,
      {
        name: "actions.reviewers.review",
        description: "Review here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    changed?.()
    await flush()
    expect(listCalls).toBe(2)
    for (let index = 0; index < 20; index += 1) changed?.()
    releaseRefresh?.()
    await Bun.sleep(0)
    await flush()

    expect(listCalls).toBe(3)
    expect(registrations).toHaveLength(2)
    expect(commandsOf(registrations.at(-1)!)).toEqual([
      "sessions.kill",
      "actions.reviewers.review",
    ])
  })

  test("a failed first catalogue read recovers without restarting Pi", async () => {
    const clock = fakeTimers()
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read", "bash"]]
    let reads = 0
    let changed: (() => void) | undefined
    let stoppedWatching = false
    let connections = 0
    const invoked: string[] = []
    const wire: TendPiWire = {
      listTools: async () => {
        if (++reads === 1) throw new Error("daemon temporarily unavailable")
        return { tools: [{ name: "actions.workers.addMonitor", description: "Watch while resting.", input: { type: "object" } }] }
      },
      invoke: async (name) => { invoked.push(name); return { monitorId: "monitor-1" } },
      watch: (onChange) => {
        changed = onChange
        return () => { stoppedWatching = true }
      },
    }
    createTendPiExtension({
      environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "a".repeat(32) },
      timers: clock.api,
      now: () => 0,
      connect: () => { connections += 1; return wire },
    })(fakePi(handlers, registrations, active))

    try {
      await expect(handlers.session_start?.()).rejects.toThrow("Tend's agent tools are unavailable.")
      expect(stoppedWatching).toBe(false)
      expect(active.at(-1)).toEqual(["read", "bash"])
      expect(registrations).toEqual([])
      expect(clock.pending().map(({ delayMs }) => delayMs)).toEqual([250])
      for (let index = 0; index < 10; index += 1) changed?.()
      expect(reads).toBe(1)

      expect(clock.fireNext()).toBe(250)
      await flush()
      expect(connections).toBe(1)
      expect(reads).toBe(2)
      expect(active.at(-1)).toEqual(["read", "bash", TEND_TOOL_NAME])
      expect(commandsOf(registrations[0]!)).toEqual(["actions.workers.addMonitor"])
      const answer = await registrations[0]!.execute("monitor-call", { command: "actions.workers.addMonitor", input: {} }, undefined)
      expect(answer.details).toEqual({ monitorId: "monitor-1" })
      expect(invoked).toEqual(["actions.workers.addMonitor"])
    } finally {
      await handlers.session_shutdown?.()
    }
    expect(stoppedWatching).toBe(true)
    expect(clock.pending()).toEqual([])
    expect(active.at(-1)).toEqual(["read", "bash"])
  })

  test("shutdown cancels recovery from failed startup discovery", async () => {
    const clock = fakeTimers()
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    let reads = 0
    let stoppedWatching = false
    let changed: (() => void) | undefined
    createTendPiExtension({
      environment: { TEND_SOCKET: "/tmp/tend.sock", TEND_SESSION_TOKEN: "a".repeat(32) },
      timers: clock.api,
      now: () => 0,
      connect: () => ({
        listTools: async () => { reads += 1; throw new Error("temporarily unavailable") },
        invoke: async () => ({}),
        watch: (onChange) => {
          changed = onChange
          return () => { stoppedWatching = true }
        },
      }),
    })(fakePi(handlers, registrations, [["read"]]))
    await expect(handlers.session_start?.()).rejects.toThrow("Tend's agent tools are unavailable.")
    expect(clock.fireNext()).toBe(250)
    await flush()
    expect(clock.pending().map(({ delayMs }) => delayMs)).toEqual([500])

    await handlers.session_shutdown?.()
    changed?.()
    await flush()
    expect(stoppedWatching).toBe(true)
    expect(clock.pending()).toEqual([])
    expect(reads).toBe(2)
    expect(registrations).toEqual([])
  })

  test("a transient move refresh failure keeps the standing surface up and retries to the new one", async () => {
    let descriptors = [
      {
        name: "sessions.kill",
        description: "Kill this session.",
        input: { type: "object", additionalProperties: false },
      },
      {
        name: "actions.workers.work",
        description: "Work here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    let changed: (() => void) | undefined
    let listCalls = 0
    const wire: TendPiWire = {
      listTools: async () => {
        listCalls += 1
        if (listCalls === 2) throw new Error("transient move refresh")
        return { tools: descriptors }
      },
      invoke: async () => ({}),
      watch: (onChange) => {
        changed = onChange
        return () => {}
      },
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    const clock = testClock({ startsAt: 0 })
    createTendPiExtension({
      timers: clock.timers, now: clock.now,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    descriptors = [
      descriptors[0]!,
      {
        name: "actions.reviewers.review",
        description: "Review here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    changed?.()
    await flush()

    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    expect(commandsOf(registrations.at(-1)!)).toEqual([
      "sessions.kill",
      "actions.workers.work",
    ])
    expect(await clock.next()).toBe(true)
    await flush()
    expect(listCalls).toBe(3)
    await flush()
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    expect(commandsOf(registrations.at(-1)!)).toEqual([
      "sessions.kill",
      "actions.reviewers.review",
    ])
    await handlers.session_shutdown?.()
  })

  test("a board revision never takes the tool away while the catalogue is re-read", async () => {
    const descriptors = [
      {
        name: "actions.prs.report",
        description: "Report the pass.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    let changed: (() => void) | undefined
    let releaseRefresh: (() => void) | undefined
    const heldRefresh = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    let listCalls = 0
    const invoked: string[] = []
    const wire: TendPiWire = {
      listTools: async () => {
        listCalls += 1
        if (listCalls === 2) await heldRefresh
        return { tools: descriptors }
      },
      invoke: async (name) => {
        invoked.push(name)
        return { ok: true }
      },
      watch: (onChange) => {
        changed = onChange
        return () => {}
      },
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()
    const activations = active.length

    changed?.()
    await flush()
    expect(listCalls).toBe(2)
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    expect(active.length).toBe(activations)

    const pending = registrations[0]!.execute(
      "pi-mid-refresh",
      { command: "actions.prs.report", input: {} },
      undefined,
    )
    await flush()
    expect(invoked).toEqual(["actions.prs.report"])

    releaseRefresh?.()
    const result = await pending
    expect(result.details).toEqual({ ok: true })
    await flush()
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    expect(registrations).toHaveLength(1)
    await handlers.session_shutdown?.()
  })

  test("repeated refresh failures use one capped backoff timer and coalesce bursts", async () => {
    const clock = fakeTimers()
    let changed: (() => void) | undefined
    let listCalls = 0
    let concurrent = 0
    let maximumConcurrent = 0
    let failRefresh = true
    const descriptors = [
      {
        name: "actions.reviewers.review",
        description: "Review here.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    const wire: TendPiWire = {
      listTools: async () => {
        listCalls += 1
        concurrent += 1
        maximumConcurrent = Math.max(maximumConcurrent, concurrent)
        try {
          if (listCalls > 1 && failRefresh) {
            throw new Error("still transient")
          }
          return { tools: descriptors }
        } finally {
          concurrent -= 1
        }
      },
      invoke: async () => ({}),
      watch: (onChange) => {
        changed = onChange
        return () => {}
      },
    }
    const handlers: PiHandlers = {}
    const active = [["read", "bash"]]
    createTendPiExtension({
      now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
      timers: clock.api,
    })(fakePi(handlers, [], active))
    await handlers.session_start?.()

    const isRetry = ({ delayMs }: { delayMs: number }) => delayMs !== 30_000
    const retries = () => clock.pending().filter(isRetry)

    changed?.()
    await flush()
    expect(active.at(-1)).toEqual(["read", "bash", TEND_TOOL_NAME])
    expect(listCalls).toBe(2)
    expect(retries()).toHaveLength(1)
    for (let index = 0; index < 20; index += 1) changed?.()
    expect(listCalls).toBe(2)
    expect(retries()).toHaveLength(1)

    const delays: number[] = []
    for (const expected of [250, 500, 1_000, 2_000, 4_000, 5_000]) {
      delays.push(clock.fireNext(isRetry))
      await flush()
      expect(retries()).toHaveLength(1)
      expect(retries()[0]!.delayMs).toBe(
        Math.min(expected * 2, 5_000),
      )
    }
    failRefresh = false
    delays.push(clock.fireNext(isRetry))
    await flush()

    expect(delays).toEqual([250, 500, 1_000, 2_000, 4_000, 5_000, 5_000])
    expect(maximumConcurrent).toBe(1)
    expect(clock.pending().map(({ delayMs }) => delayMs)).toEqual([30_000])
    expect(active.at(-1)).toEqual(["read", "bash", TEND_TOOL_NAME])

    failRefresh = true
    changed?.()
    await flush()
    expect(listCalls).toBe(9)
    expect(clock.fireNext()).toBe(30_000)
    await flush()
    expect(listCalls).toBe(10)
    expect(retries()[0]!.delayMs).toBe(250)
    await handlers.session_shutdown?.()
    expect(clock.pending()).toEqual([])
  })

  test("shutdown aborts an in-flight refresh and cancels its retry ownership", async () => {
    const clock = fakeTimers()
    let changed: (() => void) | undefined
    let refreshSignal: AbortSignal | undefined
    let listCalls = 0
    let stoppedWatching = false
    const wire: TendPiWire = {
      listTools: (signal) => {
        listCalls += 1
        if (listCalls === 1) {
          return Promise.resolve({
            tools: [
              {
                name: "actions.workers.work",
                description: "Work here.",
                input: { type: "object", additionalProperties: false },
              },
            ],
          })
        }
        refreshSignal = signal
        return new Promise((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new Error("refresh aborted")),
            { once: true },
          )
        })
      },
      invoke: async () => ({}),
      watch: (onChange) => {
        changed = onChange
        return () => {
          stoppedWatching = true
        }
      },
    }
    const handlers: PiHandlers = {}
    const active = [["read"]]
    createTendPiExtension({
      now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
      timers: clock.api,
    })(fakePi(handlers, [], active))
    await handlers.session_start?.()

    changed?.()
    await flush()
    expect(refreshSignal).toBeInstanceOf(AbortSignal)
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])
    await handlers.session_shutdown?.()
    await flush()

    expect(refreshSignal?.aborted).toBe(true)
    expect(stoppedWatching).toBe(true)
    expect(clock.pending()).toEqual([])
    expect(listCalls).toBe(2)
    expect(active.at(-1)).toEqual(["read"])
  })

  test("a refresh that settles after shutdown cannot register tools", async () => {
    let releaseTools: (() => void) | undefined
    const toolsReady = new Promise<void>((resolve) => {
      releaseTools = resolve
    })
    const wire: TendPiWire = {
      listTools: async () => {
        await toolsReady
        return {
          tools: [
            {
              name: "sessions.kill",
              description: "Kill this session.",
              input: { type: "object", additionalProperties: false },
            },
          ],
        }
      },
      invoke: async () => ({}),
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, [["read"]]))

    const starting = handlers.session_start?.()
    await flush()
    await handlers.session_shutdown?.()
    releaseTools?.()
    await starting

    expect(registrations).toEqual([])
  })

  test("restart aborts the old connection and ignores its stale discovery settlement", async () => {
    let releaseOld: (() => void) | undefined
    let oldSignal: AbortSignal | undefined
    const oldReady = new Promise<void>((resolve) => {
      releaseOld = resolve
    })
    const oldWire: TendPiWire = {
      listTools: async (signal) => {
        oldSignal = signal
        await oldReady
        return {
          tools: [
            {
              name: "actions.workers.work",
              description: "Stale work.",
              input: { type: "object", additionalProperties: false },
            },
          ],
        }
      },
      invoke: async () => ({}),
      watch: () => () => {},
    }
    const newWire: TendPiWire = {
      listTools: async () => ({
        tools: [
          {
            name: "actions.reviewers.review",
            description: "Current review.",
            input: { type: "object", additionalProperties: false },
          },
        ],
      }),
      invoke: async () => ({}),
      watch: () => () => {},
    }
    let connections = 0
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => (connections++ === 0 ? oldWire : newWire),
    })(fakePi(handlers, registrations, active))

    const firstStart = handlers.session_start?.()
    await flush()
    await handlers.session_start?.()
    expect(oldSignal?.aborted).toBe(true)
    expect(active.at(-1)).toEqual(["read", TEND_TOOL_NAME])

    releaseOld?.()
    await firstStart
    expect(registrations.map(({ name }) => name)).toEqual([TEND_TOOL_NAME])
    expect(commandsOf(registrations[0]!)).toEqual(["actions.reviewers.review"])
    await handlers.session_shutdown?.()
  })

  test("board revisions re-read the palette once per pace window", async () => {
    const fake = fakeTimers()
    let reads = 0
    let watched: (() => void) | undefined
    const wire: TendPiWire = {
      listTools: async () => {
        reads += 1
        return { tools: [] }
      },
      invoke: async () => ({}),
      watch: (changed) => {
        watched = changed
        return () => {
          watched = undefined
        }
      },
    }
    const handlers: PiHandlers = {}
    createTendPiExtension({
      now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
      timers: fake.api,
    })(fakePi(handlers, [], [["read"]]))
    await handlers.session_start?.()
    expect(reads).toBe(1)

    watched?.()
    await flush()
    expect(reads).toBe(2)
    expect(fake.pending().map(({ delayMs }) => delayMs)).toEqual([30_000])

    watched?.()
    watched?.()
    await flush()
    expect(reads).toBe(2)

    expect(fake.fireNext()).toBe(30_000)
    await flush()
    expect(reads).toBe(3)
    expect(fake.pending().map(({ delayMs }) => delayMs)).toEqual([30_000])

    expect(fake.fireNext()).toBe(30_000)
    await flush()
    expect(reads).toBe(3)
    expect(fake.pending()).toEqual([])

    await handlers.session_shutdown?.()
    expect(watched).toBeUndefined()
  })

  test("the daemon's change feed reaches the palette read over the socket", async () => {
    await withDefaultWireTool(async (_tool, { toolReads, boardChanged }) => {
      while (!boardChanged()) await Bun.sleep(20)
      expect(toolReads()).toBe(1)
      while (toolReads() < 2) await Bun.sleep(20)
      expect(toolReads()).toBe(2)
    })
  })

  test("shutdown aborts an owned discovery request and settles session_start", async () => {
    let observedSignal: AbortSignal | undefined
    let releaseWithoutAbort: (() => void) | undefined
    let aborted = false
    const wire: TendPiWire = {
      listTools: (signal) =>
        new Promise((resolve, reject) => {
          observedSignal = signal
          releaseWithoutAbort = () => resolve({ tools: [] })
          signal?.addEventListener(
            "abort",
            () => {
              aborted = true
              reject(new Error("injected discovery aborted"))
            },
            { once: true },
          )
        }),
      invoke: async () => ({}),
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, [["read"]]))

    const starting = handlers.session_start?.()
    await flush()
    try {
      expect(observedSignal).toBeInstanceOf(AbortSignal)
      expect(observedSignal?.aborted).toBe(false)
      await handlers.session_shutdown?.()
      await starting
      expect(aborted).toBe(true)
      expect(observedSignal?.aborted).toBe(true)
      expect(registrations).toEqual([])
    } finally {
      releaseWithoutAbort?.()
      await starting?.catch(() => {})
    }
  })

  test("malformed credential environments fail without disclosing their values", async () => {
    const secret = "not-a-valid-secret"
    const handlers: PiHandlers = {}
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      environment: {
        TEND_SOCKET: "relative.sock",
        TEND_SESSION_TOKEN: secret,
      },
      connect: () => {
        throw new Error("must not connect")
      },
    })(fakePi(handlers, [], [["read"]]))

    let refusal: unknown
    try {
      await handlers.session_start?.()
    } catch (error) {
      refusal = error
    }
    expect(refusal).toBeInstanceOf(Error)
    expect((refusal as Error).message).toBe(
      "Tend's agent tools are unavailable.",
    )
    expect(String(refusal)).not.toContain(secret)
  })
})

test("the Pi CLI subprocess receives the environment the adapter was handed", async () => {
  const directory = await mkdtemp("/tmp/tend-pi-environment-")
  const executable = join(directory, "tend")
  const tools = JSON.stringify([{ name: "board.read", description: "Read the board.", input: { type: "object" } }])
  await writeFile(executable, [
    "#!/bin/sh",
    `if [ "$1" = tools ]; then printf '%s' '${tools}'; exit 0; fi`,
    `printf '{"source":"%s"}\\n' "$CQ02_ENVIRONMENT"`,
    "",
  ].join("\n"))
  await chmod(executable, 0o755)
  const clock = testClock({ startsAt: 0 })
  const handlers: PiHandlers = {}
  const registrations: PiToolDefinition[] = []
  createTendPiExtension({
    environment: { TEND_SOCKET: join(directory, "tend.sock"), TEND_SESSION_TOKEN: "a".repeat(32), CQ02_ENVIRONMENT: "controlled" },
    tendExecutable: executable,
    timers: clock.timers,
    now: clock.now,
  })(fakePi(handlers, registrations, [["read"]]))
  try {
    await handlers.session_start?.()
    const answer = await registrations[0]!.execute("env-call", { command: "board.read", input: {} }, undefined)
    expect(answer.details).toEqual({ source: "controlled" })
  } finally {
    await handlers.session_shutdown?.()
    await rm(directory, { recursive: true, force: true })
  }
})

describe("the Pi adapter's clock on the provider", () => {
  const clocked = () => {
    const handlers: PiHandlers = {}
    let clock = 0
    const reports: Array<{ key: string; text: string | undefined }> = []
    createTendPiExtension({
      timers: testClock({ startsAt: 0 }).timers,
      environment: {},
      now: () => clock,
    })(fakePi(handlers, [], [["read"]]))
    const context = { ui: { setStatus: (key: string, text: string | undefined) => reports.push({ key, text }) } }
    return {
      at: (instant: number) => {
        clock = instant
      },
      start: (message: unknown) => handlers.message_start!({ message }, context),
      end: (message: unknown) => handlers.message_end!({ message }, context),
      reports,
    }
  }
  const assistant = (output: number, stopReason = "stop") => ({ role: "assistant", stopReason, usage: { input: 900, output } })

  test("reports a finished reply's output tokens from the provider's response start to the reply's end", () => {
    const pi = clocked()
    pi.at(1_000)
    pi.start(assistant(0))
    pi.at(11_000)
    pi.end(assistant(480))
    expect(pi.reports).toEqual([
      { key: LAST_REPLY_STATUS_KEY, text: JSON.stringify({ outputTokens: 480, responseStartedAt: 1_000, endedAt: 11_000 }) },
    ])
    expect(LAST_REPLY_STATUS_KEY).toBe(PROTOCOL_LAST_REPLY_STATUS_KEY)
  })

  test("the window opens when the response starts, not when visible text arrives, and a tool-calling reply counts", () => {
    const pi = clocked()
    pi.at(5_000)
    pi.start(assistant(0))
    pi.at(20_000)
    pi.end(assistant(900, "toolUse"))
    expect(pi.reports.map(({ text }) => JSON.parse(text!))).toEqual([
      { outputTokens: 900, responseStartedAt: 5_000, endedAt: 20_000 },
    ])
  })

  test("user and tool-result messages neither open nor close the window", () => {
    const pi = clocked()
    pi.at(1_000)
    pi.start(assistant(0))
    pi.at(2_000)
    pi.start({ role: "toolResult" })
    pi.end({ role: "toolResult" })
    pi.at(3_000)
    pi.end({ role: "user" })
    pi.at(9_000)
    pi.end(assistant(300))
    expect(pi.reports.map(({ text }) => JSON.parse(text!))).toEqual([
      { outputTokens: 300, responseStartedAt: 1_000, endedAt: 9_000 },
    ])
  })

  test("an aborted or failed reply, one without usage, or one whose start was never seen, reports nothing", () => {
    const pi = clocked()
    pi.at(1_000)
    pi.start(assistant(0))
    pi.at(9_000)
    pi.end(assistant(300, "aborted"))
    pi.start(assistant(0))
    pi.at(12_000)
    pi.end(assistant(300, "error"))
    pi.at(15_000)
    pi.end(assistant(300))
    pi.start(assistant(0))
    pi.at(19_000)
    pi.end({ role: "assistant", stopReason: "stop" })
    expect(pi.reports).toEqual([])
  })
})
