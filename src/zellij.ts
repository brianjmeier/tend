import { Cause, Effect, Exit } from "effect"
import { TEND_AGENT_CAPABILITY_FILE_ENV } from "./agent-bridge"
import type {
  SessionExecutionTarget,
  SessionTransport,
  SessionTransportLaunch,
} from "./session"
import {
  isSessionAttachmentId,
  SessionTransportCloseError,
  SessionTransportCreateError,
  SessionTransportInputError,
} from "./session"

export interface CommandResult {
  readonly exitCode: number
  readonly stderr: string
  readonly stdout: string
}

export interface CommandRunner {
  readonly run: (
    args: readonly [string, ...string[]],
  ) => Effect.Effect<CommandResult, unknown>
}

class ZellijTransportError {
  readonly _tag = "ZellijTransportError"
  readonly message = "Zellij is unavailable."
}

export const makeBunCommandRunner = ({
  environment = process.env,
  userId = process.getuid?.() ?? 0,
}: {
  readonly environment?: Readonly<Record<string, string | undefined>>
  readonly userId?: number
} = {}): CommandRunner => {
  const spawnEnvironment = {
    ...environment,
    ZELLIJ_SOCKET_DIR: `/tmp/tend-zellij-${userId}`,
  }

  return {
    run: (args) =>
      Effect.acquireUseRelease(
        Effect.try({
          try: () =>
            Bun.spawn([...args], {
              env: spawnEnvironment,
              stdin: "ignore",
              stdout: "pipe",
              stderr: "pipe",
            }),
          catch: () => new ZellijTransportError(),
        }),
        (process) =>
          Effect.tryPromise({
            try: async () => {
              const [exitCode, stdout, stderr] = await Promise.all([
                process.exited,
                new Response(process.stdout).text(),
                new Response(process.stderr).text(),
              ])
              return { exitCode, stdout, stderr }
            },
            catch: () => new ZellijTransportError(),
          }),
        (process) =>
          Effect.sync(() => {
            if (process.exitCode === null) {
              process.kill()
            }
          }),
      ),
  }
}

const bunCommandRunner = makeBunCommandRunner()

const runChecked = (
  runner: CommandRunner,
  args: readonly [string, ...string[]],
) =>
  runner.run(args).pipe(
    Effect.mapError(() => new ZellijTransportError()),
    Effect.flatMap((result) =>
      result.exitCode === 0
        ? Effect.succeed(result)
        : Effect.fail(new ZellijTransportError()),
    ),
  )

const kdlString = (value: string): string => JSON.stringify(value)

/* Deliberately carries no `mouse_mode`: a creation layout's mouse_mode never
   reaches attach clients (verified), so setting it here only looks like it
   governs the mouse. Wheel scrolling and text selection are decided at attach
   time — see the comment on `zellij_attach_command_for_user` in
   src-tauri/src/attachment.rs. (`show_startup_tips`, by contrast, does work
   from here.) */
const launchLayout = (launch: SessionTransportLaunch): string => {
  const [executable, ...args] = launch.args
  const environment = Object.entries(launch.env ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`)
  const command =
    environment.length === 0 ? executable : "/usr/bin/env"
  const commandArgs =
    environment.length === 0
      ? args
      : [...environment, executable, ...args]
  const attributes = [
    "borderless=true",
    `command=${kdlString(command)}`,
    ...(launch.cwd === undefined
      ? []
      : [`cwd=${kdlString(launch.cwd)}`]),
  ].join(" ")
  if (commandArgs.length === 0) {
    return [
      "layout {",
      `  pane ${attributes}`,
      "}",
      "show_startup_tips false",
      "show_release_notes false",
      "",
    ].join("\n")
  }
  return [
    "layout {",
    `  pane ${attributes} {`,
    `    args ${commandArgs.map(kdlString).join(" ")}`,
    "  }",
    "}",
    "show_startup_tips false",
    "show_release_notes false",
    "",
  ].join("\n")
}

const posixShellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'"'"'`)}'`

/**
 * The one way Tend reaches a remote home: a login shell in the home's working
 * directory, exec'ing the command. Shared with the companion runner so a
 * consult lands exactly where the session it accompanies lives.
 */
export const remoteLoginCommand = (
  target: SessionExecutionTarget,
  command: readonly string[],
): string => {
  const remoteArguments = [
    ...(target.commandPrefix ?? []),
    ...command,
  ]
  const loginCommand = [
    `cd -- ${posixShellQuote(target.workingDirectory)}`,
    `exec ${remoteArguments.map(posixShellQuote).join(" ")}`,
  ].join(" && ")
  return `bash --login -c ${posixShellQuote(loginCommand)}`
}

export const interceptSshSessionLaunch = (
  launch: SessionTransportLaunch,
): SessionTransportLaunch => {
  const target = launch.execution
  if (target === undefined) return launch

  const remoteEnvironment = Object.fromEntries(
    Object.entries(launch.env ?? {}).filter(
      ([name]) => name !== TEND_AGENT_CAPABILITY_FILE_ENV,
    ),
  )
  const remoteLayout = launchLayout({
    zellijSessionId: launch.zellijSessionId,
    args: launch.args,
    cwd: target.workingDirectory,
    ...(Object.keys(remoteEnvironment).length === 0
      ? {}
      : { env: remoteEnvironment }),
  })
  const remoteCommand = remoteLoginCommand(target, [
    "zellij",
    "--layout-string",
    remoteLayout,
    "attach",
    "--create",
    launch.zellijSessionId,
  ])

  return {
    zellijSessionId: launch.zellijSessionId,
    args: [
      "autossh",
      "-M",
      "0",
      "-o",
      "ServerAliveInterval=5",
      "-o",
      "ServerAliveCountMax=2",
      "-o",
      "ConnectTimeout=10",
      "-t",
      target.host,
      remoteCommand,
    ],
    env: { AUTOSSH_GATETIME: "0" },
  }
}

const cleanupFailedCreate = (
  runner: CommandRunner,
  zellijSessionId: string,
) =>
  Effect.exit(
    runner.run([
      "zellij",
      "kill-session",
      zellijSessionId,
    ]),
  ).pipe(
    Effect.flatMap((cleanup) =>
      Effect.fail(
        new SessionTransportCreateError(
          Exit.isSuccess(cleanup) && cleanup.value.exitCode === 0
            ? "discard"
            : "retain",
        ),
      ),
    ),
  )

const runInputAction = (
  runner: CommandRunner,
  zellijSessionId: string,
  action: readonly [string, ...string[]],
) =>
  runChecked(runner, [
    "zellij",
    "--session",
    zellijSessionId,
    "action",
    ...action,
  ]).pipe(
    Effect.flatMap((result) =>
      result.stdout.startsWith(
        `Session '${zellijSessionId}' not found.`,
      )
        ? Effect.fail(new ZellijTransportError())
        : Effect.succeed(result),
    ),
  )

/* The session's program pane, read out of `zellij action list-panes`.
   An unaddressed `write-chars` lands on the focused pane *of an attached
   client*: a session nobody is watching has no client, so Zellij drops the
   write and still exits 0 — input lost with no error anywhere. Addressing the
   pane makes delivery independent of who is looking, and independent of which
   pane a watching human happens to have focused. Zellij pane ids only ever
   climb, so the lowest terminal id is the pane the launch layout opened — the
   one running the session's program. */
const programPaneId = (listing: string): string | undefined =>
  listing
    .split("\n")
    .flatMap((line) => {
      const [paneId] = line.trim().split(/\s+/, 1)
      const index = /^terminal_(\d+)$/.exec(paneId ?? "")?.[1]
      return index === undefined
        ? []
        : [{ paneId: paneId!, index: Number(index) }]
    })
    .sort((left, right) => left.index - right.index)[0]?.paneId

/*
 * The zellij version Tend needs, and how it is known.
 *
 * Session creation runs `zellij --layout-string …`. A zellij without that flag
 * answers "error: Found argument '--layout-string' which wasn't expected"
 * followed by its usage text, the create fails, and the context action returns
 * a bare 503 — a version problem wearing the costume of a Tend defect. It cost
 * a day against a container and would cost more against a box nobody can log
 * into.
 *
 * The boundary is MEASURED rather than inherited from prose. Each release was
 * run with the flag:
 *
 *     0.43.1  rejects   0.44.0  rejects   0.44.1  accepts
 *     0.44.2  accepts   0.44.3  accepts
 *
 * So the minimum is 0.44.1. The repo's prose named 0.44.3 — the version it
 * happens to be verified against, which is a different and weaker claim, and
 * pinning it as the minimum would refuse two releases that work.
 */
export const MINIMUM_ZELLIJ_VERSION = "0.44.1"

const MINIMUM_ZELLIJ_PARTS: readonly [number, number, number] = [0, 44, 1]

/** The three version numbers out of `zellij --version` output, if it is one. */
export const parseZellijVersion = (
  output: string,
): readonly [number, number, number] | undefined => {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(output.trim())
  if (match === null) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * The sentence to say when a host's zellij is too old, or `undefined` when it
 * is new enough — or when the output is not a version at all, because a missing
 * zellij is a different failure with its own message and claiming skew for it
 * would send the reader after the wrong thing.
 */
export const zellijVersionProblem = (output: string): string | undefined => {
  const found = parseZellijVersion(output)
  if (found === undefined) return undefined
  for (let index = 0; index < 3; index += 1) {
    const theirs = found[index]!
    const needed = MINIMUM_ZELLIJ_PARTS[index]!
    if (theirs > needed) return undefined
    if (theirs < needed) {
      return `This host's zellij is ${found.join(".")}; Tend needs ${MINIMUM_ZELLIJ_VERSION} or newer, because it creates sessions with --layout-string. Upgrade zellij on this host.`
    }
  }
  return undefined
}

/**
 * Ask the host's zellij its version and return the skew sentence if there is
 * one. Never fails: an unreachable or missing zellij yields `undefined`, since
 * that is a different problem and this one only speaks about versions.
 */
export const zellijVersionSkew = (
  runner: CommandRunner,
): Effect.Effect<string | undefined, never> =>
  runner.run(["zellij", "--version"]).pipe(
    Effect.map(({ stdout }) => zellijVersionProblem(stdout)),
    Effect.catchAll(() => Effect.succeed(undefined)),
  )

const createWithLayout = (
  runner: CommandRunner,
  launch: SessionTransportLaunch,
) =>
  Effect.gen(function* () {
    const created = yield* Effect.exit(
      runner.run([
        "zellij",
        "--layout-string",
        launchLayout(interceptSshSessionLaunch(launch)),
        "attach",
        "--create-background",
        launch.zellijSessionId,
      ]),
    )
    if (Exit.isSuccess(created) && created.value.exitCode === 0) {
      return
    }
    if (
      Exit.isFailure(created) &&
      Cause.isInterruptedOnly(created.cause)
    ) {
      return yield* Effect.interrupt
    }
    // The create failed. Before discarding it as "Zellij is unavailable",
    // find out whether this host's zellij is simply too old — that answer is
    // the difference between a 503 nobody can act on and a sentence naming the
    // fix. Asking costs one subprocess on a path that has already failed.
    const skew = yield* zellijVersionSkew(runner)
    if (skew !== undefined) console.error(`[tend] ${skew}`)
    return yield* cleanupFailedCreate(
      runner,
      launch.zellijSessionId,
    )
  })

export const makeZellijSessionTransport = ({
  runner = bunCommandRunner,
}: {
  readonly runner?: CommandRunner
} = {}) => ({
  close: (zellijSessionId, execution?) =>
    (execution === undefined
      ? Effect.void
      : runChecked(runner, [
          "ssh",
          "-o",
          "ConnectTimeout=10",
          execution.host,
          remoteLoginCommand(execution, [
            "zellij",
            "kill-session",
            zellijSessionId,
          ]),
        ]).pipe(Effect.asVoid)
    ).pipe(
      Effect.zipRight(
        runChecked(runner, [
          "zellij",
          "kill-session",
          zellijSessionId,
        ]),
      ),
      Effect.asVoid,
      Effect.mapError(() => new SessionTransportCloseError()),
    ),
  create: (launch) => createWithLayout(runner, launch),
  /* `kill-session` stops a session and leaves its corpse listed as
     "EXITED - attach to resurrect"; `delete-session` is what forgets it. The
     distinction is the whole reason this verb exists — an attach against a
     corpse resurrects the serialized layout with the program suspended instead
     of running the launch it was handed.

     Both ends, for the same reason `close` does both: an ssh session is two
     zellij sessions sharing one name, the local one holding autossh and the
     remote one holding the program, and a corpse at either end is enough to
     resurrect the wrong thing. */
  remove: (zellijSessionId, execution?) =>
    (execution === undefined
      ? Effect.void
      : runChecked(runner, [
          "ssh",
          "-o",
          "ConnectTimeout=10",
          execution.host,
          remoteLoginCommand(execution, [
            "zellij",
            "delete-session",
            zellijSessionId,
          ]),
        ]).pipe(Effect.asVoid)
    ).pipe(
      Effect.zipRight(
        runChecked(runner, [
          "zellij",
          "delete-session",
          zellijSessionId,
        ]),
      ),
      Effect.asVoid,
      Effect.mapError(() => new SessionTransportCloseError()),
    ),
  list: runChecked(runner, [
    "zellij",
    "list-sessions",
    "--no-formatting",
  ]).pipe(
    Effect.map(
      ({ stdout }) =>
        new Set(
          stdout
            .split("\n")
            .map((line) => line.trim())
            .flatMap((line) => {
              if (line.includes("(EXITED - attach to resurrect)")) return []
              const [sessionId] = line.split(/\s+/, 1)
              return sessionId !== undefined &&
                isSessionAttachmentId(sessionId)
                ? [sessionId]
                : []
            }),
      ),
    ),
  ),
  sendInput: (zellijSessionId, input) =>
    runInputAction(runner, zellijSessionId, ["list-panes"]).pipe(
      Effect.flatMap(({ stdout }) => {
        const paneId = programPaneId(stdout)
        return paneId === undefined
          ? Effect.fail(new ZellijTransportError())
          : Effect.succeed(paneId)
      }),
      Effect.flatMap((paneId) =>
        runInputAction(runner, zellijSessionId, [
          "write-chars",
          "--pane-id",
          paneId,
          "--",
          input,
        ]).pipe(
          Effect.zipRight(
            runInputAction(runner, zellijSessionId, [
              "write",
              "--pane-id",
              paneId,
              "13",
            ]),
          ),
        ),
      ),
      Effect.asVoid,
      Effect.mapError(() => new SessionTransportInputError()),
    ),
}) satisfies SessionTransport
