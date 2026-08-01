import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Schema } from "effect"
import {
  discoverSshHosts,
  interceptSshSessionLaunch,
  makeJsonSessionRegistryStore,
  makeZellijSessionTransport,
  SessionLaunchSchema,
  startTendRuntime,
  type CommandResult,
  type CommandRunner,
  type SessionTransportLaunch,
} from "./index"

test("an SSH session launch keeps Tend's local Zellij transport and runs the program through autossh and remote Zellij", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: "",
          stderr: "",
        } satisfies CommandResult
      }),
  }

  const launch = {
    zellijSessionId: "tend-worker-1",
    args: ["pi", "it's remote"] as [string, ...string[]],
    cwd: "/Users/example/local-repository",
    env: {
      COLORFGBG: "0;15",
      TEND_AGENT_CAPABILITY_FILE: "/local/only/capability.json",
    },
    execution: {
      kind: "ssh" as const,
      host: "dev-brian",
      workingDirectory: "/home/brian_theoai_ai/monorepo",
      commandPrefix: ["nix", "develop", "--command"],
    },
  }
  const intercepted = interceptSshSessionLaunch(launch)

  await Effect.runPromise(
    makeZellijSessionTransport({ runner }).create(launch),
  )

  expect(calls).toHaveLength(1)
  const layout = calls[0]?.[2] ?? ""
  expect(calls[0]?.slice(-3)).toEqual([
    "attach",
    "--create-background",
    "tend-worker-1",
  ])
  expect(layout).toContain('command="/usr/bin/env"')
  expect(layout).toContain('"AUTOSSH_GATETIME=0" "autossh" "-M" "0"')
  expect(layout).toContain('"-o" "ServerAliveInterval=5"')
  expect(layout).toContain('"-o" "ServerAliveCountMax=2"')
  expect(layout).toContain('"-o" "ConnectTimeout=10"')
  expect(layout).toContain('"-t" "dev-brian"')
  const remoteCommand = intercepted.args.at(-1) ?? ""
  expect(remoteCommand).toContain(
    "cd -- '\"'\"'/home/brian_theoai_ai/monorepo'\"'\"'",
  )
  expect(remoteCommand).toContain(
    "exec '\"'\"'nix'\"'\"' '\"'\"'develop'\"'\"' '\"'\"'--command'\"'\"' '\"'\"'zellij'\"'\"'",
  )
  expect(remoteCommand).toContain("pi")
  expect(remoteCommand).toContain("it")
  expect(remoteCommand).toContain("s remote")
  expect(remoteCommand).toContain("COLORFGBG=0;15")
  expect(remoteCommand).not.toContain("/local/only/capability.json")
  expect(layout).not.toContain('cwd="/Users/example/local-repository"')
})

test("closing an SSH session stops its persistent remote Zellij session before the local transport", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return { exitCode: 0, stdout: "", stderr: "" }
      }),
  }

  await Effect.runPromise(
    makeZellijSessionTransport({ runner }).close!(
      "tend-worker-1",
      {
        kind: "ssh",
        host: "dev-brian",
        workingDirectory: "/home/example/project",
        commandPrefix: ["nix", "develop", "--command"],
      },
    ),
  )

  expect(calls).toHaveLength(2)
  expect(calls[0]?.slice(0, 4)).toEqual([
    "ssh",
    "-o",
    "ConnectTimeout=10",
    "dev-brian",
  ])
  expect(calls[0]?.at(-1)).toContain("kill-session")
  expect(calls[0]?.at(-1)).toContain("tend-worker-1")
  expect(calls[1]).toEqual([
    "zellij",
    "kill-session",
    "tend-worker-1",
  ])
})

/* An SSH session is two zellij sessions sharing one name — the local one
   holding autossh, the remote one holding the program — so a corpse at either
   end is enough to resurrect the wrong thing on the next start. Both get
   forgotten, in the same order `close` uses. */
test("forgetting an SSH session deletes the remote Zellij session as well as the local one", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return { exitCode: 0, stdout: "", stderr: "" }
      }),
  }

  await Effect.runPromise(
    makeZellijSessionTransport({ runner }).remove!(
      "tend-worker-1",
      {
        kind: "ssh",
        host: "dev-brian",
        workingDirectory: "/home/example/project",
        commandPrefix: ["nix", "develop", "--command"],
      },
    ),
  )

  expect(calls).toHaveLength(2)
  expect(calls[0]?.slice(0, 4)).toEqual([
    "ssh",
    "-o",
    "ConnectTimeout=10",
    "dev-brian",
  ])
  expect(calls[0]?.at(-1)).toContain("delete-session")
  expect(calls[0]?.at(-1)).toContain("tend-worker-1")
  expect(calls[1]).toEqual([
    "zellij",
    "delete-session",
    "tend-worker-1",
  ])
})

test("a context-level SSH target becomes the default for each session launch", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-ssh-context-"))
  const contextsDirectory = join(root, "contexts")
  const contextDirectory = join(contextsDirectory, "workers")
  const launches: SessionTransportLaunch[] = []
  const closedTargets: Array<
    SessionTransportLaunch["execution"]
  > = []
  const liveZellijIds = new Set<string>()
  const store = makeJsonSessionRegistryStore(
    join(root, "sessions.json"),
  )

  try {
    await mkdir(contextDirectory, { recursive: true })
    await writeFile(
      join(contextDirectory, "tend.context.ts"),
      [
        'import { defineContext } from "tend"',
        "export default defineContext({",
        '  id: "workers",',
        '  title: "Workers",',
        "  sessionExecution: {",
        '    kind: "ssh",',
        '    host: "dev-brian",',
        '    workingDirectory: "/home/example/project",',
        '    commandPrefix: ["nix", "develop", "--command"],',
        "  },",
        "})",
      ].join("\n"),
    )

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(contextsDirectory, "state-root"),
            contextsDirectory,
            repositoryPath: root,
            sessions: {
              generateId: () => "zellij-1",
              store,
              transport: {
                close: (zellijSessionId, execution) =>
                  Effect.sync(() => {
                    liveZellijIds.delete(zellijSessionId)
                    closedTargets.push(execution)
                  }),
                create: (launch) =>
                  Effect.sync(() => {
                    liveZellijIds.add(launch.zellijSessionId)
                    launches.push(launch)
                  }),
                list: Effect.sync(
                  () => new Set(liveZellijIds),
                ),
              },
            },
          })
          yield* runtime.toolkit.sessions.create({
            id: "worker-1",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* runtime.toolkit.sessions.archive({
            sessionId: "worker-1",
          })
        }),
      ),
    )

    expect(launches).toHaveLength(1)
    expect(launches[0]?.execution).toEqual({
      kind: "ssh",
      host: "dev-brian",
      workingDirectory: "/home/example/project",
      commandPrefix: ["nix", "develop", "--command"],
    })
    expect(closedTargets).toEqual([launches[0]?.execution])
    const persisted = await Effect.runPromise(store.load)
    expect(persisted.sessions[0]?.execution).toEqual(
      launches[0]?.execution,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("SSH execution accepts a config alias but rejects option-shaped hosts and relative remote paths", async () => {
  const decode = Schema.decodeUnknown(SessionLaunchSchema)
  const base = {
    executable: "pi",
    args: [],
  }

  await expect(
    Effect.runPromise(
      decode({
        ...base,
        execution: {
          kind: "ssh",
          host: "dev-brian",
          workingDirectory: "/home/example/project",
        },
      }),
    ),
  ).resolves.toMatchObject({
    execution: { kind: "ssh", host: "dev-brian" },
  })

  for (const execution of [
    {
      kind: "ssh",
      host: "-oProxyCommand=unsafe",
      workingDirectory: "/home/example/project",
    },
    {
      kind: "ssh",
      host: "dev-brian",
      workingDirectory: "relative/project",
    },
  ]) {
    const result = await Effect.runPromise(
      decode({ ...base, execution }).pipe(Effect.either),
    )
    expect(result._tag).toBe("Left")
  }
})

test("SSH host discovery follows Includes and lists only literal selectable aliases", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-ssh-config-"))
  const configDirectory = join(root, ".ssh")
  const includesDirectory = join(configDirectory, "conf.d")

  try {
    await mkdir(includesDirectory, { recursive: true })
    await writeFile(
      join(configDirectory, "config"),
      [
        "Include conf.d/*.conf",
        "Host *",
        "  ServerAliveInterval 5",
        "Host dev-brian secondary",
        "Host !blocked *.corp",
      ].join("\n"),
    )
    await writeFile(
      join(includesDirectory, "orb.conf"),
      ["Host orb", "  HostName 127.0.0.1"].join("\n"),
    )

    const hosts = await Effect.runPromise(
      discoverSshHosts({
        configPath: join(configDirectory, "config"),
        homeDirectory: root,
      }),
    )

    expect(hosts).toEqual(["dev-brian", "orb", "secondary"])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
