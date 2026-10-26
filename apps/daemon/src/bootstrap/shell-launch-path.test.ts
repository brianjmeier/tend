import { afterEach, describe, expect, test } from "bun:test"
import { chmod, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { hostProcessGroupSignals } from "../conversations/process-groups"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { LAUNCH_PATH_BUDGET_MS, LAUNCH_PATH_RETRY_FIRST_MS, shellLaunchEnvironment } from "./shell-launch-path"

const temporary = temporaryDirectories()
const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const DAEMON_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

const personShell = async (body: string): Promise<string> => {
  const directory = await temporary.create("tend-shell-launch-path-")
  const shell = join(directory, "person-shell")
  await writeFile(shell, `#!/bin/sh\n${body}\n`)
  await chmod(shell, 0o755)
  return shell
}

const launchPathOf = (shell: string | undefined) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: 0 })
  const reports: string[] = []
  const heard: (() => void)[] = []
  const environment = shellLaunchEnvironment({
    scope: runtime.scope("services"),
    shell,
    variables: { PATH: DAEMON_PATH, HOME: "/Users/person" },
    spawn: (argv) => Bun.spawn(argv, { env: { PATH: DAEMON_PATH }, stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: true }),
    groupSignals: hostProcessGroupSignals,
    timers: clock.timers,
    report: (message) => { reports.push(message); heard.splice(0).forEach((wake) => wake()) },
  })
  const answer = environment.then((launch) => launch.variables().PATH)
  const reportsReach = async (count: number): Promise<void> => {
    while (reports.length < count) await new Promise<void>((wake) => heard.push(wake))
  }
  return { environment, answer, reports, reportsReach, clock, runtime }
}

describe("the launch PATH a daemon hands its programs", () => {
  test("a program only the person's interactive login shell finds is on it, ahead of the daemon's own directories", async () => {
    const shell = await personShell([
      `echo "zoxide: detected a possible configuration issue."`,
      `[ "$1" = "-ilc" ] || exit 9`,
      `PATH=/Users/person/.local/bin:/usr/bin:/bin /bin/sh -c "$2"`,
    ].join("\n"))
    const { answer, reports } = launchPathOf(shell)

    expect(await answer).toBe("/Users/person/.local/bin:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin")
    expect(reports).toEqual([])
  })

  test("a shell whose startup leaves something running on its output still answers at once", async () => {
    const shell = await personShell([
      `sleep 30 &`,
      `PATH=/Users/person/.local/bin /bin/sh -c "$2"`,
    ].join("\n"))
    const { answer, reports } = launchPathOf(shell)

    expect(await answer).toBe(`/Users/person/.local/bin:${DAEMON_PATH}`)
    expect(reports).toEqual([])
  })

  test("a shell that hangs is given up on after its budget and leaves the daemon's own", async () => {
    const shell = await personShell("exec sleep 30")
    const { answer, reports, clock } = launchPathOf(shell)

    await clock.whenPending((pending) => pending.length > 0)
    await clock.advance(LAUNCH_PATH_BUDGET_MS)

    expect(await answer).toBe(DAEMON_PATH)
    expect(reports).toEqual([`[tend] ${shell} did not tell the launch PATH within ${LAUNCH_PATH_BUDGET_MS} ms; programs launch on the daemon's own PATH until it answers.`])
  })

  test("a shell too slow at boot is asked again, and once it answers every program launches on its PATH", async () => {
    const hang = join(await temporary.create("tend-shell-launch-path-"), "hang")
    await writeFile(hang, "")
    const shell = await personShell([
      `[ -e "${hang}" ] && exec sleep 30`,
      `PATH=/Users/person/.local/bin /bin/sh -c "$2"`,
    ].join("\n"))
    const { environment, reports, reportsReach, clock } = launchPathOf(shell)

    await clock.whenPending((pending) => pending.length > 0)
    await clock.advance(LAUNCH_PATH_BUDGET_MS)
    const launch = await environment
    expect(launch.variables()).toEqual({ PATH: DAEMON_PATH, HOME: "/Users/person" })

    await rm(hang)

    await clock.whenPending((pending) => pending.includes(LAUNCH_PATH_RETRY_FIRST_MS))
    await clock.advance(LAUNCH_PATH_RETRY_FIRST_MS)
    await reportsReach(2)

    expect(launch.variables()).toEqual({ PATH: `/Users/person/.local/bin:${DAEMON_PATH}`, HOME: "/Users/person" })
    expect(reports[1]).toBe(`[tend] ${shell} told the launch PATH on a later ask; programs launch on it from now on.`)
  })

  test("a daemon stopping while it waits to ask again stops asking", async () => {
    const shell = await personShell("exit 1")
    const { answer, reports, clock, runtime } = launchPathOf(shell)

    expect(await answer).toBe(DAEMON_PATH)
    await clock.whenPending((pending) => pending.includes(LAUNCH_PATH_RETRY_FIRST_MS))
    await runtime.dispose()

    expect(reports).toHaveLength(1)
  })

  test("a daemon stopping while the shell hangs stops waiting for it", async () => {
    const shell = await personShell("exec sleep 30")
    const { answer, runtime } = launchPathOf(shell)

    await runtime.dispose()

    expect(await answer).toBe(DAEMON_PATH)
  })

  test("a shell that answers no PATH leaves the daemon's own and says why", async () => {
    const shell = await personShell("exit 1")
    const { answer, reports } = launchPathOf(shell)

    expect(await answer).toBe(DAEMON_PATH)
    expect(reports).toEqual([`[tend] ${shell} answered no PATH; programs launch on the daemon's own PATH until it answers.`])
  })

  test("a shell that cannot start leaves the daemon's own and says why", async () => {
    const shell = join(await temporary.create("tend-shell-launch-path-"), "missing-shell")
    const { answer, reports } = launchPathOf(shell)

    expect(await answer).toBe(DAEMON_PATH)
    expect(reports).toEqual([`[tend] ${shell} could not start; programs launch on the daemon's own PATH until it answers.`])
  })

  test("with no shell named the daemon's own stands", async () => {
    const { answer } = launchPathOf(undefined)

    expect(await answer).toBe(DAEMON_PATH)
  })
})
