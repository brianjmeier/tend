import { describe, expect, test } from "bun:test"
import { chmod, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createVersionProbeRunner } from "../stations/program-preflight-runner"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { shellLaunchPath } from "./shell-launch-path"

const temporary = temporaryDirectories()

const DAEMON_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

const personShell = async (body: string): Promise<string> => {
  const directory = await temporary.create("tend-shell-launch-path-")
  const shell = join(directory, "person-shell")
  await writeFile(shell, `#!/bin/sh\n${body}\n`)
  await chmod(shell, 0o755)
  return shell
}

const realRun = createVersionProbeRunner({ timers: testClock({ startsAt: 0 }), environment: { PATH: DAEMON_PATH } }).run

describe("the launch PATH a daemon hands its programs", () => {
  test("a program only the person's interactive login shell finds is on it, ahead of the daemon's own directories", async () => {
    const shell = await personShell([
      `echo "zoxide: detected a possible configuration issue."`,
      `[ "$1" = "-ilc" ] || exit 9`,
      `PATH=/Users/person/.local/bin:/usr/bin:/bin /bin/sh -c "$2"`,
    ].join("\n"))
    const reports: string[] = []

    const path = await shellLaunchPath({ shell, inherited: DAEMON_PATH, run: realRun, report: (message) => reports.push(message) })

    expect(path).toBe("/Users/person/.local/bin:/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin")
    expect(reports).toEqual([])
  })

  test("a shell that answers no PATH leaves the daemon's own and says why", async () => {
    const shell = await personShell("exit 1")
    const reports: string[] = []

    const path = await shellLaunchPath({ shell, inherited: DAEMON_PATH, run: realRun, report: (message) => reports.push(message) })

    expect(path).toBe(DAEMON_PATH)
    expect(reports).toEqual([`[tend] ${shell} answered no PATH; programs launch on the daemon's own PATH.`])
  })

  test("a shell that cannot run leaves the daemon's own and says why", async () => {
    const reports: string[] = []

    const path = await shellLaunchPath({
      shell: "/bin/zsh",
      inherited: DAEMON_PATH,
      run: () => Promise.reject(new Error("The version probe timed out after 10000 ms.")),
      report: (message) => reports.push(message),
    })

    expect(path).toBe(DAEMON_PATH)
    expect(reports).toEqual(["[tend] /bin/zsh could not tell the launch PATH; programs launch on the daemon's own PATH."])
  })

  test("with no shell named the daemon's own stands", async () => {
    const path = await shellLaunchPath({ shell: undefined, inherited: DAEMON_PATH, run: () => Promise.reject(new Error("never run")), report: () => {} })

    expect(path).toBe(DAEMON_PATH)
  })
})
