import { expect, test } from "bun:test"
import { Cause, Effect, Exit } from "effect"
import {
  makeZellijSessionTransport,
  type CommandResult,
  type CommandRunner,
} from "./index"
import { makeBunCommandRunner } from "./zellij"

test("the Zellij runner uses one short user-scoped socket directory", async () => {
  const result = await Effect.runPromise(
    makeBunCommandRunner({
      environment: { PATH: "/usr/bin:/bin" },
      userId: 501,
    }).run(["/usr/bin/env"]),
  )

  expect(result.exitCode).toBe(0)
  expect(result.stdout.split("\n").sort()).toEqual([
    "",
    "PATH=/usr/bin:/bin",
    "ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-501",
  ])
})

test("Zellij creates one headless session from an inline private layout", async () => {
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
  const transport = makeZellijSessionTransport({ runner })

  await Effect.runPromise(
    transport.create({
      zellijSessionId: "tend-zellij-1",
      args: ["codex", "--model", "gpt-5.6-sol"],
      cwd: "/tmp/worktree",
      env: {
        Z_LAST: "last value",
        A_FIRST: "first value",
      },
    }),
  )

  expect(calls).toEqual([
    [
      "zellij",
      "--layout-string",
      [
        "layout {",
        '  pane borderless=true command="/usr/bin/env" cwd="/tmp/worktree" {',
        '    args "A_FIRST=first value" "Z_LAST=last value" "codex" "--model" "gpt-5.6-sol"',
        "  }",
        "}",
        "show_startup_tips false",
        "show_release_notes false",
        "",
      ].join("\n"),
      "attach",
      "--create-background",
      "tend-zellij-1",
    ],
  ])
})

test("Zellij lists only running session identities without formatting", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: [
            "tend-b\t[Created 2m ago] ",
            "tend-stopped [Created 3m ago] (EXITED - attach to resurrect)",
            "unsafe/session [Created 3m ago] ",
            "tend-a [Created 4m ago] ",
            "",
          ].join("\n"),
          stderr: "",
        }
      }),
  }

  const sessions = await Effect.runPromise(
    makeZellijSessionTransport({ runner }).list,
  )

  expect(calls).toEqual([
    [
      "zellij",
      "list-sessions",
      "--no-formatting",
    ],
  ])
  expect(Array.from(sessions).sort()).toEqual(["tend-a", "tend-b"])
})

test("Zellij closes exactly one named session without a shell", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: "",
          stderr: "",
        }
      }),
  }

  await Effect.runPromise(
    makeZellijSessionTransport({ runner }).close("tend-zellij-1"),
  )

  expect(calls).toEqual([
    ["zellij", "kill-session", "tend-zellij-1"],
  ])
})

const paneListing = [
  "PANE_ID TYPE TITLE",
  "plugin_0 plugin (.) - zellij:link",
  "terminal_3 terminal a pane the user opened later",
  "terminal_1 terminal /usr/bin/env pi",
  "",
].join("\n")

// Zellij routes an unaddressed `write-chars` to the focused pane *of an
// attached client*. A session nobody is watching has no client, so the write
// is dropped while the CLI still exits 0 — silent loss. Addressing the pane
// makes delivery independent of who is looking.
test("Zellij sends text then Enter to the session's own program pane", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: args.includes("list-panes") ? paneListing : "",
          stderr: "",
        }
      }),
  }

  await Effect.runPromise(
    makeZellijSessionTransport({ runner }).sendInput!(
      "tend-zellij-1",
      "Please inspect Tend first.",
    ),
  )

  expect(calls).toEqual([
    [
      "zellij",
      "--session",
      "tend-zellij-1",
      "action",
      "list-panes",
    ],
    [
      "zellij",
      "--session",
      "tend-zellij-1",
      "action",
      "write-chars",
      "--pane-id",
      "terminal_1",
      "--",
      "Please inspect Tend first.",
    ],
    [
      "zellij",
      "--session",
      "tend-zellij-1",
      "action",
      "write",
      "--pane-id",
      "terminal_1",
      "13",
    ],
  ])
})

test("Zellij input fails loudly when the session exposes no terminal pane", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: "PANE_ID TYPE TITLE\nplugin_0 plugin (.) - zellij:link\n",
          stderr: "",
        }
      }),
  }

  const result = await Effect.runPromise(
    makeZellijSessionTransport({ runner })
      .sendInput!("tend-zellij-1", "nobody can receive this")
      .pipe(Effect.either),
  )

  expect(result).toMatchObject({
    _tag: "Left",
    left: { _tag: "SessionTransportInputError" },
  })
  expect(calls).toHaveLength(1)
})

test("Zellij input fails without retry when either write action fails", async () => {
  for (const failingCall of [2, 3]) {
    const calls: Array<readonly string[]> = []
    const runner: CommandRunner = {
      run: (args) =>
        Effect.sync(() => {
          calls.push(args)
          return {
            exitCode: calls.length === failingCall ? 1 : 0,
            stdout: args.includes("list-panes") ? paneListing : "",
            stderr: "private failure detail",
          }
        }),
    }

    const result = await Effect.runPromise(
      makeZellijSessionTransport({ runner })
        .sendInput!("tend-zellij-1", "one attempt")
        .pipe(Effect.either),
    )

    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionTransportInputError",
        message: "The session program could not accept input.",
      },
    })
    expect(calls).toHaveLength(failingCall)
  }
})

test("Zellij input rejects its zero-exit missing-session response", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 0,
          stdout: "Session 'tend-zellij-1' not found. The following sessions are active:\n",
          stderr: "",
        }
      }),
  }

  const result = await Effect.runPromise(
    makeZellijSessionTransport({ runner })
      .sendInput!("tend-zellij-1", "must not claim success")
      .pipe(Effect.either),
  )

  expect(result).toMatchObject({
    _tag: "Left",
    left: { _tag: "SessionTransportInputError" },
  })
  expect(calls).toHaveLength(1)
})

test("a failed Zellij create discards the reservation only after cleanup succeeds", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: calls.length === 1 ? 1 : 0,
          stdout: "",
          stderr: "private process output",
        }
      }),
  }

  const result = await Effect.runPromise(
    makeZellijSessionTransport({ runner })
      .create({
        zellijSessionId: "tend-zellij-1",
        args: ["codex"],
      })
      .pipe(Effect.either),
  )

  expect(calls).toHaveLength(2)
  expect(calls[0]).toEqual([
    "zellij",
    "--layout-string",
    [
      "layout {",
      '  pane borderless=true command="codex"',
      "}",
      "show_startup_tips false",
      "show_release_notes false",
      "",
    ].join("\n"),
    "attach",
    "--create-background",
    "tend-zellij-1",
  ])
  expect(calls[1]).toEqual([
    "zellij",
    "kill-session",
    "tend-zellij-1",
  ])
  expect(result).toMatchObject({
    _tag: "Left",
    left: { reservation: "discard" },
  })
})

test("a failed Zellij create retains the reservation when cleanup is uncertain", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => {
        calls.push(args)
        return {
          exitCode: 1,
          stdout: "",
          stderr: "private process output",
        }
      }),
  }

  const result = await Effect.runPromise(
    makeZellijSessionTransport({ runner })
      .create({
        zellijSessionId: "tend-zellij-1",
        args: ["codex"],
      })
      .pipe(Effect.either),
  )

  expect(result).toMatchObject({
    _tag: "Left",
    left: {
      _tag: "SessionTransportCreateError",
      message: "Zellij is unavailable.",
      reservation: "retain",
    },
  })
  expect(calls).toHaveLength(2)
  expect(calls[1]).toEqual([
    "zellij",
    "kill-session",
    "tend-zellij-1",
  ])
})

test("an interrupted Zellij create stays interrupted without killing an uncertain session", async () => {
  const calls: Array<readonly string[]> = []
  const runner: CommandRunner = {
    run: (args) =>
      Effect.sync(() => calls.push(args)).pipe(
        Effect.zipRight(Effect.interrupt),
      ),
  }

  const result = await Effect.runPromiseExit(
    makeZellijSessionTransport({ runner }).create({
      zellijSessionId: "tend-zellij-1",
      args: ["codex"],
    }),
  )

  expect(
    Exit.isFailure(result) && Cause.isInterruptedOnly(result.cause),
  ).toBe(true)
  expect(calls).toHaveLength(1)
  expect(calls[0]?.slice(-3)).toEqual([
    "attach",
    "--create-background",
    "tend-zellij-1",
  ])
})
