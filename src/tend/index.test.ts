import { describe, expect, test } from "bun:test"

import {
  defineContext,
  local,
  parseEvery,
  ssh,
  TEND_TOOL_DEFINITIONS,
  type ManagedWork,
  type Tend,
  type TendVerbName,
  type Terminal,
} from "./index"
import { fakeTerminalSpawn } from "../test-terminal"

/** A Terminal-shaped value — the interface is all the SDK checks. */
const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => fakeTerminalSpawn("fake-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const minimalConfig = () => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  machine: local({ terminal: fakeTerminal() }),
})

const managedWork: ManagedWork<number> = {
  result: Promise.resolve(1),
  teardown: () => {},
}
const managedStart: Parameters<Tend["manage"]>[0] = () => managedWork
void managedStart
const verb: TendVerbName = "draw"
void verb
type TendWithFutureTopLevelVerb = Tend & {
  futureTopLevelVerb(): Promise<void>
}
const futureTopLevelVerb: TendVerbName<TendWithFutureTopLevelVerb> =
  "futureTopLevelVerb"
void futureTopLevelVerb
// @ts-expect-error Lifecycle hosting is public, but it is not a Tend verb.
const lifecycleIsNotAVerb: TendVerbName = "manage"
void lifecycleIsNotAVerb

test("the public tool data names every Tend verb exactly once", () => {
  const names = TEND_TOOL_DEFINITIONS.map(({ name }) => name)

  expect(names).toEqual([
    "draw",
    "sessions.spawn",
    "sessions.kill",
    "sessions.revive",
    "sessions.move",
    "sessions.draw",
    "sessions.archive",
    "sessions.restore",
    "sessions.rename",
  ])
  expect(new Set(names).size).toBe(names.length)
  expect(names).not.toContain("manage")
  expect(
    TEND_TOOL_DEFINITIONS.every(
      ({ input }) =>
        input.type === "object" && input.additionalProperties === false,
    ),
  ).toBe(true)
})

test("the advertised spawn schema expresses the runtime string laws", () => {
  const spawn = TEND_TOOL_DEFINITIONS[1]
  expect(spawn.name).toBe("sessions.spawn")
  const properties = spawn.input.properties!
  const displayName = properties.displayName
  const launch = properties.launch
  const executable = launch.properties!.executable

  expect(displayName).toMatchObject({
    type: "string",
    minLength: 1,
    maxLength: 80,
  })
  expect(displayName.pattern).toBeString()
  expect(executable).toEqual({ type: "string", minLength: 1 })
})

describe("defineContext", () => {
  test("a minimal context — id, title, machine — is the whole requirement", () => {
    const context = defineContext(minimalConfig())
    expect(context.id).toBe("pr-babysitters")
    expect(context.title).toBe("PR Babysitters")
  })

  test("the returned value is frozen — configuration is declared, not mutated", () => {
    const context = defineContext(minimalConfig())
    expect(Object.isFrozen(context)).toBe(true)
  })

  test("an unknown key is refused, named", () => {
    expect(() =>
      defineContext({ ...minimalConfig(), extras: true } as never),
    ).toThrow(/extras/)
  })

  test("a missing required field is refused, named", () => {
    const { id: _, ...withoutId } = minimalConfig()
    expect(() => defineContext(withoutId as never)).toThrow(/id/)
  })

  test("an id with a dot cannot name a command route", () => {
    expect(() =>
      defineContext({ ...minimalConfig(), id: "pr.babysitters" }),
    ).toThrow(/id/)
  })

  test("an id with spaces is refused", () => {
    expect(() =>
      defineContext({ ...minimalConfig(), id: "pr babysitters" }),
    ).toThrow(/id/)
  })

  test("a machine that is not local() or ssh() is refused", () => {
    expect(() =>
      defineContext({
        ...minimalConfig(),
        machine: { terminal: fakeTerminal() } as never,
      }),
    ).toThrow(/machine/)
  })

  test("a loop needs its every and its run", () => {
    expect(() =>
      defineContext({
        ...minimalConfig(),
        loop: { every: "30s" } as never,
      }),
    ).toThrow(/run/)
    expect(() =>
      defineContext({
        ...minimalConfig(),
        loop: { run: async () => {} } as never,
      }),
    ).toThrow(/every/)
  })

  test("a loop with both is accepted", () => {
    const context = defineContext({
      ...minimalConfig(),
      loop: { every: "30s", run: async () => {} },
    })
    expect(context.loop?.every).toBe("30s")
  })

  test("a command needs description, input, and run", () => {
    expect(() =>
      defineContext({
        ...minimalConfig(),
        commands: {
          "babysit-pr": { input: {}, run: async () => ({}) } as never,
        },
      }),
    ).toThrow(/description/)
  })

  test("a whole command is accepted", () => {
    const context = defineContext({
      ...minimalConfig(),
      commands: {
        "babysit-pr": {
          description: "Watch a PR in a new session.",
          input: { url: "string" },
          run: async () => ({ ok: true }),
        },
      },
    })
    expect(Object.keys(context.commands ?? {})).toEqual(["babysit-pr"])
  })

  test("a command name with a dot cannot ride the route namespace", () => {
    expect(() =>
      defineContext({
        ...minimalConfig(),
        commands: {
          "babysit.pr": {
            description: "d",
            input: {},
            run: async () => ({}),
          },
        },
      }),
    ).toThrow(/babysit\.pr/)
  })

  test("an arrival is an object with a run, like a loop", () => {
    expect(() =>
      defineContext({
        ...minimalConfig(),
        arrival: (async () => {}) as never,
      }),
    ).toThrow(/arrival/)
    const context = defineContext({
      ...minimalConfig(),
      arrival: { run: async () => {} },
    })
    expect(typeof context.arrival?.run).toBe("function")
  })

  test("a section that is absent is simply not there — no silent default", () => {
    const context = defineContext(minimalConfig())
    expect(context.loop).toBeUndefined()
    expect(context.commands).toBeUndefined()
    expect(context.arrival).toBeUndefined()
  })
})

describe("machines", () => {
  test("local carries its terminal and derives its id", () => {
    const machine = local({ terminal: fakeTerminal() })
    expect(machine.transport).toBe("local")
    expect(machine.terminal.id).toBe("fake")
  })

  test("ssh carries host and terminal — both always written", () => {
    const machine = ssh({ host: "dev-brian", terminal: fakeTerminal() })
    if (machine.transport !== "ssh") throw new Error("expected an ssh machine")
    expect(machine.host).toBe("dev-brian")
  })

  test("local without a terminal is refused — nothing is defaulted", () => {
    expect(() => local({} as never)).toThrow(/terminal/)
  })

  test("ssh without a host is refused", () => {
    expect(() => ssh({ terminal: fakeTerminal() } as never)).toThrow(/host/)
  })

  test("a terminal must hold the whole interface", () => {
    expect(() =>
      local({
        terminal: {
          id: "half",
          spawn: () => ({
            result: Promise.resolve("x"),
            retire: async () => {},
          }),
        } as never,
      }),
    ).toThrow(/terminal/)
  })
})

describe("parseEvery", () => {
  test("seconds and minutes parse to milliseconds", () => {
    expect(parseEvery("30s")).toBe(30_000)
    expect(parseEvery("5m")).toBe(300_000)
    expect(parseEvery("1s")).toBe(1_000)
  })

  test("anything else is refused, speakably", () => {
    for (const bad of ["30", "s30", "30h", "0s", "-5m", "1.5s", "", "5 m"]) {
      expect(() => parseEvery(bad)).toThrow(/every/)
    }
  })
})
