import { testIds } from "../test-support/ids"
import { afterEach, expect, test } from "bun:test"
import { chmod, mkdir, readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { launchSkillsOf } from "./conversation-skills"
import type { AgentProgram, ConversationTransport } from "../../../../packages/tend/src/index"
import {
  createProgramStatusReader,
  PROGRAM_STATUS_TTL_MS,
  programAvailability,
  resolveExecutable,
  type ProgramAvailabilityInput,
  type ProgramStatusRun,
} from "./program-availability"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const scratch = async (): Promise<string> => {
  const root = await temporary.create("tend-availability-")
  roots.push(root)
  return root
}

const executableAt = async (directory: string, name: string): Promise<string> => {
  const path = join(directory, name)
  await writeFile(path, "#!/bin/sh\nexit 0\n")
  await chmod(path, 0o755)
  return path
}

const transport = {
  kind: "child",
  framing: "ndjson",
  deliveries: [],
  promptLimits: { attachments: 8, images: 4 },
  probe: [{ kind: "describe" }],
  encode: () => [],
  decode: () => ({ events: [], memo: null }),
} as unknown as ConversationTransport

const candidate = (id: string, command: AgentProgram["command"]): AgentProgram => ({
  id,
  label: id,
  effort: { kind: "none" },
  transport,
  command,
})

const inputFor = (
  programs: readonly AgentProgram[],
  overrides: Partial<ProgramAvailabilityInput> = {},
): ProgramAvailabilityInput => ({
  root: "/tmp/tend-availability-root",
  newId: testIds(0),
  sessionId: "sess-availability",
  programs,
  currentProgram: programs[0]?.id ?? "",
  stateDir: "/tmp/tend-availability-state",
  cwd: "/tmp/tend-availability-cwd",
  launchEnvironment: {},
  skillsFor: (program) => launchSkillsOf("/tmp/tend-availability-state", Object.keys(program.skills ?? {}), undefined),
  environmentFor: (derived) => ({ PATH: "", ...derived }),
  pathFor: (derived) => derived?.PATH,
  ...overrides,
})

test("a bare executable resolves against the supplied PATH, never the ambient one", async () => {
  const directory = await scratch()
  const path = await executableAt(directory, "prov")
  expect(await resolveExecutable("prov", directory, directory)).toBe(path)
  expect(await resolveExecutable("prov", "", directory)).toBeUndefined()
  expect(await resolveExecutable("missing", directory, directory)).toBeUndefined()
})

test("a relative executable path resolves against the launch cwd", async () => {
  const root = await scratch()
  await mkdir(join(root, "bin"))
  const path = await executableAt(join(root, "bin"), "prov")
  expect(await resolveExecutable("./bin/prov", undefined, root)).toBe(path)
  expect(await resolveExecutable("./bin/nope", undefined, root)).toBeUndefined()
})

test("a relative PATH directory resolves against the supplied cwd", async () => {
  const root = await scratch()
  await mkdir(join(root, "bin"))
  const path = await executableAt(join(root, "bin"), "prov")
  expect(await resolveExecutable("prov", "bin", root)).toBe(path)
  expect(await resolveExecutable("prov", "bin:bin", root)).toBe(path)
  expect(await resolveExecutable("prov", "bin", join(root, "elsewhere"))).toBeUndefined()
})

test("a candidate's own derived PATH outranks the inherited lookup PATH", async () => {
  const root = await scratch()
  const derived = join(root, "derived")
  const inherited = join(root, "inherited")
  await mkdir(derived)
  await mkdir(inherited)
  await executableAt(derived, "generic-provider")
  const rows = await programAvailability(
    inputFor(
      [
        candidate("generic", () => ({
          executable: "generic-provider",
          args: [],
          env: { PATH: derived },
        })),
      ],
      {
        currentProgram: "generic",
        environmentFor: () => ({ PATH: inherited }),
        pathFor: (candidateEnv) => candidateEnv?.PATH ?? inherited,
      },
    ),
  )
  expect(rows[0]).toMatchObject({ id: "generic", available: true })
})

test("a daemon-injected shim is not a present executable; the real upstream decides", async () => {
  const root = await scratch()
  const shim = join(root, "shim")
  const upstream = join(root, "upstream")
  await mkdir(shim)
  await mkdir(upstream)
  await executableAt(shim, "generic-provider")
  const rows = () =>
    programAvailability(
      inputFor([candidate("generic", () => ({ executable: "generic-provider", args: [] }))], {
        currentProgram: "generic",
        environmentFor: (derived) => ({ PATH: `${shim}:${upstream}`, ...derived }),
        pathFor: () => upstream,
      }),
    )
  expect((await rows())[0]).toMatchObject({ id: "generic", available: false })
  await executableAt(upstream, "generic-provider")
  expect((await rows())[0]).toMatchObject({ id: "generic", available: true })
})

test("the launch policy still validates the PATH before presence is judged", async () => {
  const root = await scratch()
  const upstream = join(root, "upstream")
  await mkdir(upstream)
  await executableAt(upstream, "generic-provider")
  const rows = await programAvailability(
    inputFor([candidate("generic", () => ({ executable: "generic-provider", args: [] }))], {
      currentProgram: "generic",
      environmentFor: () => {
        throw new Error("Tend's Pi program adapter cannot prepare a safe PATH.")
      },
      pathFor: () => upstream,
    }),
  )
  expect(rows[0]).toMatchObject({
    id: "generic",
    available: false,
    reason: "Tend's Pi program adapter cannot prepare a safe PATH.",
  })
})

test("peers are judged independently and a disabled row names why", async () => {
  const directory = await scratch()
  await executableAt(directory, "present")
  const rows = await programAvailability(
    inputFor(
      [
        candidate("present", () => ({ executable: "present", args: [] })),
        candidate("absent", () => ({ executable: "absent", args: [] })),
      ],
      { environmentFor: (derived) => ({ PATH: directory, ...derived }), pathFor: () => directory },
    ),
  )
  expect(rows).toEqual([
    { id: "present", label: "present", state: "installed", available: true },
    {
      id: "absent",
      label: "absent",
      state: "missing",
      available: false,
      reason: 'absent is not on the launch PATH.',
    },
  ])
})

test("a row carries an authored program's own mark beside its name, in every state; a program without one carries none", async () => {
  const directory = await scratch()
  await executableAt(directory, "present")
  const MARK = "M4 4h16v16H4z"
  const rows = await programAvailability(
    inputFor(
      [
        { ...candidate("marked", () => ({ executable: "present", args: [] })), label: "House Agent", icon: MARK },
        { ...candidate("gone", () => ({ executable: "absent", args: [] })), icon: MARK },
        candidate("plain", () => ({ executable: "present", args: [] })),
      ],
      { environmentFor: (derived) => ({ PATH: directory, ...derived }), pathFor: () => directory },
    ),
  )
  expect(rows[0]).toEqual({ id: "marked", label: "House Agent", icon: MARK, state: "installed", available: true })
  expect(rows[1]).toMatchObject({ id: "gone", icon: MARK, state: "missing" })
  expect(Object.hasOwn(rows[2]!, "icon")).toBe(false)
})

test("a row carries the efforts its program accepts, in every state; a program naming none carries none", async () => {
  const directory = await scratch()
  await executableAt(directory, "present")
  const rows = await programAvailability(
    inputFor(
      [
        { ...candidate("deep", () => ({ executable: "present", args: [] })), effort: { kind: "live", levels: ["quick", "deep"] } },
        { ...candidate("gone", () => ({ executable: "absent", args: [] })), effort: { kind: "live", levels: ["deep"] } },
        candidate("plain", () => ({ executable: "present", args: [] })),
      ],
      { environmentFor: (derived) => ({ PATH: directory, ...derived }), pathFor: () => directory },
    ),
  )
  expect(rows[0]).toEqual({ id: "deep", label: "deep", efforts: ["quick", "deep"], state: "installed", available: true })
  expect(rows[1]).toMatchObject({ id: "gone", efforts: ["deep"], state: "missing" })
  expect(Object.hasOwn(rows[2]!, "efforts")).toBe(false)
})

test("a thrown command or a missing transport disables only its own row", async () => {
  const directory = await scratch()
  await executableAt(directory, "present")
  const throwing = candidate("throwing", () => {
    throw new Error("no command today")
  })
  const transportless = { id: "transportless", label: "transportless", effort: { kind: "none" }, command: () => ({ executable: "present", args: [] }) } as unknown as AgentProgram
  const rows = await programAvailability(
    inputFor(
      [candidate("present", () => ({ executable: "present", args: [] })), throwing, transportless],
      { environmentFor: (derived) => ({ PATH: directory, ...derived }), pathFor: () => directory },
    ),
  )
  expect(rows[0]?.available).toBe(true)
  expect(rows[1]).toEqual({ id: "throwing", label: "throwing", state: "unavailable", available: false, reason: "no command today" })
  expect(rows[2]?.available).toBe(false)
  expect(rows[2]?.reason).toContain("transport")
})

test("an unsafe launch PATH disables the row instead of failing the read", async () => {
  const rows = await programAvailability(
    inputFor([candidate("present", () => ({ executable: "present", args: [] }))], {
      environmentFor: () => {
        throw new Error("Tend's Pi program adapter cannot prepare a safe PATH.")
      },
    }),
  )
  expect(rows).toEqual([
    {
      id: "present",
      label: "present",
      state: "unavailable",
      available: false,
      reason: "Tend's Pi program adapter cannot prepare a safe PATH.",
    },
  ])
})

test("only the record's current program receives its resume", async () => {
  const seen: Record<string, unknown> = {}
  const current = candidate("current", (input) => {
    seen.current = input.resume
    return { executable: "present", args: [] }
  })
  const other = candidate("other", (input) => {
    seen.other = input.resume
    return { executable: "present", args: [] }
  })
  await programAvailability(
    inputFor([current, other], {
      currentProgram: "current",
      resume: { cursor: 7 },
      environmentFor: (derived) => ({ PATH: "/nonexistent", ...derived }),
    }),
  )
  expect(seen.current).toEqual({ cursor: 7 })
  expect(seen.other).toBeUndefined()
})


const statusRunner = (answer: (argv: readonly string[]) => { exitCode: number; stdout?: string; stderr?: string } | Error) => {
  const ran: { argv: readonly string[]; env: Readonly<Record<string, string>>; cwd: string }[] = []
  const run: ProgramStatusRun = async (argv, { env, cwd }) => {
    ran.push({ argv, env, cwd })
    const answered = answer(argv)
    if (answered instanceof Error) throw answered
    return { exitCode: answered.exitCode, stdout: answered.stdout ?? "", stderr: answered.stderr ?? "" }
  }
  return { ran, run }
}

const withStatus = (id: string, read: NonNullable<AgentProgram["status"]>["read"], signIn?: string): AgentProgram => ({
  ...candidate(id, () => ({ executable: id, args: [], env: { PROGRAM_DERIVED: "1" } })),
  install: `install ${id} from its site`,
  status: { args: ["auth", "status"], read, ...(signIn === undefined ? {} : { signIn }) },
})

const exitRead: NonNullable<AgentProgram["status"]>["read"] = ({ exitCode }) => (exitCode === 0 ? "signed-in" : exitCode === 1 ? "signed-out" : undefined)

test("a status command's answer is the row's state: signed in is ready, signed out names how to sign in, and it runs with the candidate's own environment and directory", async () => {
  const directory = await scratch()
  const ready = await executableAt(directory, "ready")
  const out = await executableAt(directory, "out")
  const { ran, run } = statusRunner(argv => ({ exitCode: argv[0] === ready ? 0 : 1 }))
  const rows = await programAvailability(inputFor(
    [withStatus("ready", exitRead), withStatus("out", exitRead, "run `out login` in a terminal")],
    {
      cwd: directory,
      environmentFor: (derived) => ({ PATH: directory, ...derived }),
      pathFor: () => directory,
      statusEnvironmentFor: (derived) => ({ HOME: "/home/person", PATH: directory, ...derived }),
      status: createProgramStatusReader({ run, now: () => 0 }),
    },
  ))
  expect(rows).toEqual([
    { id: "ready", label: "ready", state: "ready", available: true },
    { id: "out", label: "out", state: "signed-out", available: false, reason: "out is not signed in: run `out login` in a terminal." },
  ])
  expect(ran.map(entry => entry.argv).sort()).toEqual([[out, "auth", "status"], [ready, "auth", "status"]])
  for (const entry of ran) {
    expect(entry.env).toEqual({ HOME: "/home/person", PATH: directory, PROGRAM_DERIVED: "1" })
    expect(entry.cwd).toBe(directory)
  }
})

test("a status command that fails or cannot be read leaves the program installed and says so; a missing program names how to install it and runs nothing", async () => {
  const directory = await scratch()
  await executableAt(directory, "slow")
  await executableAt(directory, "odd")
  const { ran, run } = statusRunner(argv => (argv[0]!.endsWith("slow") ? new Error("The status command exceeded its 2000 ms budget.") : { exitCode: 7 }))
  const rows = await programAvailability(inputFor(
    [withStatus("slow", exitRead), withStatus("odd", exitRead), withStatus("gone", exitRead)],
    {
      environmentFor: (derived) => ({ PATH: directory, ...derived }),
      pathFor: () => directory,
      statusEnvironmentFor: (derived) => ({ PATH: directory, ...derived }),
      status: createProgramStatusReader({ run, now: () => 0 }),
    },
  ))
  expect(rows).toEqual([
    { id: "slow", label: "slow", state: "installed", available: true, reason: "Sign-in status unavailable." },
    { id: "odd", label: "odd", state: "installed", available: true, reason: "Sign-in status unavailable." },
    { id: "gone", label: "gone", state: "missing", available: false, reason: 'gone is not on the launch PATH.' },
  ])
  expect(ran.map(entry => entry.argv[0]).sort()).toEqual([join(directory, "odd"), join(directory, "slow")])
})

test("a program without a status command is installed and nothing is run for it", async () => {
  const directory = await scratch()
  await executableAt(directory, "plain")
  const { ran, run } = statusRunner(() => ({ exitCode: 0 }))
  const rows = await programAvailability(inputFor([candidate("plain", () => ({ executable: "plain", args: [] }))], {
    environmentFor: (derived) => ({ PATH: directory, ...derived }),
    pathFor: () => directory,
    statusEnvironmentFor: (derived) => ({ PATH: directory, ...derived }),
    status: createProgramStatusReader({ run, now: () => 0 }),
  }))
  expect(rows).toEqual([{ id: "plain", label: "plain", state: "installed", available: true }])
  expect(ran).toEqual([])
})

test("an answer is kept 15 s on the injected clock: a read inside the window runs nothing, one after it asks again", async () => {
  const directory = await scratch()
  await executableAt(directory, "kept")
  let clock = 1_000
  let signedIn = false
  const { ran, run } = statusRunner(() => ({ exitCode: signedIn ? 0 : 1 }))
  const status = createProgramStatusReader({ run, now: () => clock })
  const read = async () => (await programAvailability(inputFor([withStatus("kept", exitRead)], {
    environmentFor: (derived) => ({ PATH: directory, ...derived }),
    pathFor: () => directory,
    statusEnvironmentFor: (derived) => ({ PATH: directory, ...derived }),
    status,
  })))[0]!.state
  expect(await read()).toBe("signed-out")
  signedIn = true
  clock += PROGRAM_STATUS_TTL_MS - 1
  expect(await read()).toBe("signed-out")
  expect(ran).toHaveLength(1)
  clock += 1
  expect(await read()).toBe("ready")
  expect(ran).toHaveLength(2)
})

test("a status read that throws is the program's problem, never the menu's", async () => {
  const directory = await scratch()
  await executableAt(directory, "thrower")
  const { run } = statusRunner(() => ({ exitCode: 0 }))
  const rows = await programAvailability(inputFor([withStatus("thrower", () => { throw new Error("unreadable status") })], {
    environmentFor: (derived) => ({ PATH: directory, ...derived }),
    pathFor: () => directory,
    statusEnvironmentFor: (derived) => ({ PATH: directory, ...derived }),
    status: createProgramStatusReader({ run, now: () => 0 }),
  }))
  expect(rows[0]).toEqual({ id: "thrower", label: "thrower", state: "installed", available: true, reason: "Sign-in status unavailable." })
})


test("a skill-dependent custom program is selectable without writing its prepared sources", async () => {
  const directory = await scratch()
  await executableAt(directory, "program")
  const before = await readdir(directory)
  const program = candidate("future-program", ({ skills }) => {
    if (skills === undefined || !skills.names.includes("notes")) throw new Error("No instructions supplied.")
    return { executable: join(skills.root, "program"), args: [] }
  })
  const rows = await programAvailability(inputFor([program], {
    skillsFor: () => ({ root: directory, names: ["notes"] }),
  }))
  expect(rows[0]).toEqual({ id: "future-program", label: "future-program", state: "installed", available: true })
  expect(await readdir(directory)).toEqual(before)
})
