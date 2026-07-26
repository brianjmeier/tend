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
