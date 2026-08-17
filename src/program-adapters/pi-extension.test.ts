import { describe, expect, test } from "bun:test"
import { mkdtemp, rmdir, unlink } from "node:fs/promises"
import { join } from "node:path"

import {
  createTendPiExtension,
  hashedPiToolNameFor,
  piToolNameFor,
  type PiExtensionApi,
  type PiToolDefinition,
  type TendPiWire,
} from "./pi-extension"

type PiHandlers = {
  session_start?: () => void | Promise<void>
  session_shutdown?: () => void | Promise<void>
}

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
    fireNext: () => {
      const timer = timers.find(({ cleared, fired }) => !cleared && !fired)
      if (timer === undefined) throw new Error("no retry timer is pending")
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
    on: (event, handler) => {
      handlers[event] = handler
    },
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
    },
  ) => Promise<void>,
) => {
  const directory = await mkdtemp("/tmp/tend-pi-extension-")
  const socketPath = join(directory, "tend.sock")
  let response = { status: 200, body: "{}" }
  let stopped = false
  const server = Bun.serve({
    unix: socketPath,
    fetch: (request) => {
      const path = new URL(request.url).pathname
      if (path === "/v1/rpc/tools") {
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
        return new Response(response.body, { status: response.status })
      }
      return new Response(null, { status: 404 })
    },
  })
  const handlers: PiHandlers = {}
  const registrations: PiToolDefinition[] = []
  createTendPiExtension({
    environment: {
      TEND_SOCKET: socketPath,
      TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
    },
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
    })
  } finally {
    await handlers.session_shutdown?.()
    await stopServer()
    await unlink(socketPath).catch(() => undefined)
    await rmdir(directory)
  }
}

describe("the shipped Pi program adapter", () => {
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
    expect(registrations.map(({ name }) => name)).toEqual(
      descriptors.map(({ name }) => piToolNameFor(name)),
    )
    expect(
      registrations.every(
        ({ name }) => /^[a-z][a-z0-9_]{0,63}$/.test(name),
      ),
    ).toBe(true)
    expect(piToolNameFor("actions.workers.work")).toBe(
      "tend_actions_workers_work",
    )
    expect(piToolNameFor("actions.pr-reviewers.delegate")).toBe(
      "tend_actions_pr_reviewers_delegate",
    )
    const overlongName = piToolNameFor(
      `actions.${"long_context_".repeat(8)}.work`,
    )
    expect(overlongName).toBe(
      "tend_actions_long_context_long_b6715d307b555885d0ab23e86dfbae01",
    )
    expect(overlongName).toHaveLength(63)
    expect(overlongName.length).toBeLessThanOrEqual(64)
    expect(overlongName.split("_").at(-1)).toMatch(/^[0-9a-f]{32}$/)
    expect(registrations[1]!.parameters).toEqual(descriptors[1]!.input)
    expect(active.at(-1)).toEqual([
      "read",
      "bash",
      ...descriptors.map(({ name }) => piToolNameFor(name)),
    ])

    const result = await registrations[1]!.execute(
      "pi-call-7",
      { note: "ship it" },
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

  test("surfaces an exact speakable daemon refusal from an invoke", async () => {
    await withDefaultWireTool(async (tool, { reply }) => {
      reply(
        400,
        JSON.stringify({
          error: { message: "The worker model route is invalid." },
        }),
      )

      expect(
        await rejectedMessage(tool.execute("pi-refusal-1", {}, undefined)),
      ).toBe("The worker model route is invalid.")
    })
  })

  test("keeps malformed daemon refusal bodies opaque", async () => {
    await withDefaultWireTool(async (tool, { reply }) => {
      const malformed = [
        "not JSON",
        JSON.stringify({
          error: { message: "hostile detail", secret: "must not cross" },
        }),
        JSON.stringify({ error: { message: "x".repeat(513) } }),
        JSON.stringify({ error: { message: "invalid\nroute" } }),
      ]

      for (const [index, body] of malformed.entries()) {
        reply(400, body)
        expect(
          await rejectedMessage(
            tool.execute(`pi-malformed-${index}`, {}, undefined),
          ),
        ).toBe("Tend's agent tools are unavailable.")
      }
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
        await rejectedMessage(tool.execute("pi-server-failure", {}, undefined)),
      ).toBe("Tend's agent tools are unavailable.")

      await stopServer()
      expect(
        await rejectedMessage(tool.execute("pi-network-failure", {}, undefined)),
      ).toBe("Tend's agent tools are unavailable.")
    })
  })

  test("sanitization collisions hash every colliding procedure and keep the surface active", async () => {
    const descriptors = [
      {
        name: "actions.foo.bar",
        description: "Use the dotted action.",
        input: { type: "object", additionalProperties: false },
      },
      {
        name: "actions.foo_bar",
        description: "Use the underscored action.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    const wire: TendPiWire = {
      listTools: async () => ({ tools: descriptors }),
      invoke: async () => ({}),
      watch: () => () => {},
    }
    const handlers: PiHandlers = {}
    const registrations: PiToolDefinition[] = []
    const active = [["read"]]
    createTendPiExtension({
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))

    await handlers.session_start?.()

    const hashedNames = descriptors.map(({ name }) => hashedPiToolNameFor(name))
    expect(registrations.map(({ name, label }) => ({ name, label }))).toEqual(
      descriptors.map((descriptor, index) => ({
        name: hashedNames[index],
        label: descriptor.name,
      })),
    )
    expect(new Set(hashedNames).size).toBe(2)
    expect(
      hashedNames.every(
        (name) =>
          name.length <= 64 && /_[0-9a-f]{32}$/.test(name),
      ),
    ).toBe(true)
    expect(active.at(-1)).toEqual(["read", ...hashedNames])
    expect(active.at(-1)).not.toContain(piToolNameFor(descriptors[0]!.name))
    await handlers.session_shutdown?.()
  })

  test("a mandatory hash wins its cross-domain clean collision in either descriptor order", async () => {
    const overlong = {
      name: `actions.${"overlong_context_".repeat(8)}.work`,
      description: "Use the overlong action.",
      input: { type: "object", additionalProperties: false },
    }
    const mandatoryHash = hashedPiToolNameFor(overlong.name)
    /* Build the adversarial short procedure from the legacy hash itself: its
     * clean projection is byte-for-byte the overlong procedure's mandatory
     * final name, without pinning this test to one hand-copied digest. */
    const short = {
      name: `actions.${mandatoryHash.slice("tend_actions_".length)}`,
      description: "Use the short action.",
      input: { type: "object", additionalProperties: false },
    }
    expect(piToolNameFor(short.name)).toBe(mandatoryHash)

    for (const descriptors of [
      [short, overlong],
      [overlong, short],
    ]) {
      const wire: TendPiWire = {
        listTools: async () => ({ tools: descriptors }),
        invoke: async () => ({}),
        watch: () => () => {},
      }
      const handlers: PiHandlers = {}
      const registrations: PiToolDefinition[] = []
      const active = [["read"]]
      createTendPiExtension({
        environment: {
          TEND_SOCKET: "/tmp/tend.sock",
          TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
        },
        connect: () => wire,
      })(fakePi(handlers, registrations, active))

      await handlers.session_start?.()

      const names = registrations.map(({ name }) => name)
      expect(names).toHaveLength(2)
      expect(new Set(names).size).toBe(2)
      expect(
        registrations.find(({ label }) => label === overlong.name)?.name,
      ).toBe(mandatoryHash)
      expect(
        registrations.find(({ label }) => label === short.name)?.name,
      ).toBe(hashedPiToolNameFor(short.name))
      expect(active.at(-1)).toEqual(["read", ...names])
      await handlers.session_shutdown?.()
    }
  })

  test("a renamed procedure cannot claim a clean name bound before reload", async () => {
    const clock = fakeTimers()
    let descriptors = [
      {
        name: "actions.foo-bar.x",
        description: "Use the original action.",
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
    createTendPiExtension({
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
      timers: clock.api,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    const cleanName = piToolNameFor(descriptors[0]!.name)
    expect(active.at(-1)).toEqual(["read", cleanName])
    descriptors = [
      {
        name: "actions.foo_bar.x",
        description: "Use the renamed action.",
        input: { type: "object", additionalProperties: false },
      },
    ]
    changed?.()
    await flush()

    const renamedHashedName = hashedPiToolNameFor(descriptors[0]!.name)
    expect(registrations.map(({ name, label }) => ({ name, label }))).toEqual([
      { name: cleanName, label: "actions.foo-bar.x" },
      { name: renamedHashedName, label: "actions.foo_bar.x" },
    ])
    expect(active.at(-1)).toEqual(["read", renamedHashedName])
    expect(active.at(-1)).not.toContain(cleanName)
    expect(clock.pending()).toEqual([])
    await handlers.session_shutdown?.()
  })

  test("an overlong procedure escapes a mandatory hash bound before reload", async () => {
    const clock = fakeTimers()
    const overlong = {
      name: `actions.${"overlong_context_".repeat(8)}.work`,
      description: "Use the overlong action.",
      input: { type: "object", additionalProperties: false },
    }
    const mandatoryHash = hashedPiToolNameFor(overlong.name)
    const short = {
      name: `actions.${mandatoryHash.slice("tend_actions_".length)}`,
      description: "Use the short action.",
      input: { type: "object", additionalProperties: false },
    }
    let descriptors = [short]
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
    createTendPiExtension({
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
      timers: clock.api,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    expect(active.at(-1)).toEqual(["read", mandatoryHash])
    descriptors = []
    changed?.()
    await flush()
    expect(active.at(-1)).toEqual(["read"])

    descriptors = [overlong]
    changed?.()
    await flush()

    const escaped = registrations.at(-1)!
    expect(escaped.label).toBe(overlong.name)
    expect(escaped.name).not.toBe(mandatoryHash)
    expect(escaped.name).toMatch(/_[0-9a-f]{32}$/)
    expect(escaped.name.length).toBeLessThanOrEqual(64)
    expect(active.at(-1)).toEqual(["read", escaped.name])
    expect(clock.pending()).toEqual([])
    await handlers.session_shutdown?.()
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
    createTendPiExtension({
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

    const lastActive = active.at(-1)!
    expect(lastActive).toContain("read")
    expect(lastActive).not.toContain(
      piToolNameFor("actions.workers.work"),
    )
    expect(lastActive).toContain(
      piToolNameFor("actions.reviewers.review"),
    )
    expect(
      registrations.filter(
        ({ name }) => name === piToolNameFor("sessions.kill"),
      ),
    ).toHaveLength(1)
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
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, registrations, active))
    await handlers.session_start?.()

    const intake = registrations.find(
      ({ label }) => label === "actions.intake.advance",
    )!
    await intake.execute("move-alpha", {}, undefined)

    expect(listCalls).toBe(2)
    expect(active.at(-1)).not.toContain(
      piToolNameFor("actions.intake.advance"),
    )
    expect(active.at(-1)).toContain(
      piToolNameFor("actions.inspect.advance"),
    )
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
    expect(
      registrations.filter(
        ({ name }) => name === piToolNameFor("sessions.kill"),
      ),
    ).toHaveLength(1)
  })

  test("a transient move refresh failure fails closed and retries to the new surface", async () => {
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
    const active = [["read"]]
    createTendPiExtension({
      environment: {
        TEND_SOCKET: "/tmp/tend.sock",
        TEND_SESSION_TOKEN: "fedcba9876543210fedcba9876543210",
      },
      connect: () => wire,
    })(fakePi(handlers, [], active))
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

    expect(active.at(-1)).toEqual(["read"])
    const deadline = Date.now() + 1_000
    while (listCalls < 3 && Date.now() < deadline) await Bun.sleep(10)
    expect(listCalls).toBe(3)
    expect(active.at(-1)).toContain("read")
    expect(active.at(-1)).not.toContain(
      piToolNameFor("actions.workers.work"),
    )
    expect(active.at(-1)).toContain(
      piToolNameFor("actions.reviewers.review"),
    )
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
    expect(active.at(-1)).toEqual(["read", "bash"])
    expect(listCalls).toBe(2)
    expect(clock.pending()).toHaveLength(1)
    for (let index = 0; index < 20; index += 1) changed?.()
    expect(listCalls).toBe(2)
    expect(clock.pending()).toHaveLength(1)

    const delays: number[] = []
    for (const expected of [250, 500, 1_000, 2_000, 4_000, 5_000]) {
      delays.push(clock.fireNext())
      await flush()
      expect(clock.pending()).toHaveLength(1)
      expect(clock.pending()[0]!.delayMs).toBe(
        Math.min(expected * 2, 5_000),
      )
    }
    failRefresh = false
    delays.push(clock.fireNext())
    await flush()

    expect(delays).toEqual([250, 500, 1_000, 2_000, 4_000, 5_000, 5_000])
    expect(maximumConcurrent).toBe(1)
    expect(clock.pending()).toEqual([])
    expect(active.at(-1)).toEqual([
      "read",
      "bash",
      piToolNameFor("actions.reviewers.review"),
    ])

    failRefresh = true
    changed?.()
    await flush()
    expect(clock.pending()[0]!.delayMs).toBe(250)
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
    expect(active.at(-1)).toEqual(["read"])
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
    expect(active.at(-1)).toEqual([
      "read",
      piToolNameFor("actions.reviewers.review"),
    ])

    releaseOld?.()
    await firstStart
    expect(
      registrations.map(({ label }) => label),
    ).toEqual(["actions.reviewers.review"])
    expect(active.at(-1)).not.toContain(
      piToolNameFor("actions.workers.work"),
    )
    await handlers.session_shutdown?.()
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
