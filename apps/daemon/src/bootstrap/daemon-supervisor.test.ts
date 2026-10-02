import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import {
  liveParentPid,
  supervisingPidFromArgument,
  supervisorHasExited,
  watchSupervisingProcess,
} from "./daemon-supervisor"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

test("a dead supervising process drains the daemon", async () => {
  const clock = testClock()
  const supervisor = Bun.spawn(["sleep", "0.2"])
  let drained = 0
  watchSupervisingProcess({ runtime, timers: clock.timers,
    supervisingPid: supervisor.pid,
    intervalMs: 10,
    onSupervisorExit: () => { drained += 1 },
  })
  await clock.advance(10)
  expect(drained).toBe(0)
  await supervisor.exited
  await clock.advance(10)
  expect(drained).toBe(1)
  expect(clock.armed()).toBe(0)
})

test("a live supervising process does not drain the daemon", async () => {
  const clock = testClock()
  const supervisor = Bun.spawn(["sleep", "30"])
  let drained = false
  const stop = watchSupervisingProcess({ runtime, timers: clock.timers,
    supervisingPid: supervisor.pid,
    intervalMs: 10,
    onSupervisorExit: () => {
      drained = true
    },
  })

  await clock.advance(75)
  stop?.()
  expect(drained).toBe(false)
  expect(clock.armed()).toBe(0)
  supervisor.kill()
  await supervisor.exited
})

test("an absent or invalid supervising pid disables the watch", () => {
  const clock = testClock()
  for (const argument of [undefined, "", "one", "0", "-1", "1.5"]) {
    expect(
      watchSupervisingProcess({ runtime, timers: clock.timers,
        supervisingPid: supervisingPidFromArgument(argument),
        intervalMs: 10,
        onSupervisorExit: () => {
          throw new Error("a disabled supervisor watch fired")
        },
      }),
    ).toBeUndefined()
  }

  expect(
    watchSupervisingProcess({ runtime, timers: clock.timers,
      supervisingPid: 0,
      intervalMs: 10,
      onSupervisorExit: () => {
        throw new Error("a disabled supervisor watch fired")
      },
    }),
  ).toBeUndefined()

  expect(clock.armed()).toBe(0)
})

test("runtime disposal retires the parent watcher before its parent exits", async () => {
  const clock = testClock()
  const parent = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  })
  let exits = 0
  watchSupervisingProcess({ runtime, timers: clock.timers, supervisingPid: parent.pid, intervalMs: 1,
    onSupervisorExit: () => { exits += 1 },
  })
  await runtime.dispose()
  parent.kill()
  await parent.exited
  await clock.advance(20)
  expect(exits).toBe(0)
  expect(clock.armed()).toBe(0)
})

test("EPERM and a changed parent mean the supervisor is gone; other probe failures keep watching", () => {
  const base = { directChild: true, supervisingPid: 4242, parentPid: 4242 }
  expect(supervisorHasExited({ ...base, probeError: undefined })).toBe(false)
  expect(supervisorHasExited({ ...base, probeError: Object.assign(new Error("gone"), { code: "ESRCH" }) })).toBe(true)
  /* The shell is this user's: a number we may no longer signal was reused by
     someone else's process after the shell exited. */
  expect(supervisorHasExited({ ...base, probeError: Object.assign(new Error("not ours"), { code: "EPERM" }) })).toBe(true)
  expect(supervisorHasExited({ ...base, probeError: Object.assign(new Error("odd"), { code: "EINVAL" }) })).toBe(false)
  /* PID reuse by a same-user process answers signal 0 as if nothing happened;
     the reparenting the kernel did when the shell died gives it away. */
  expect(supervisorHasExited({ ...base, parentPid: 1, probeError: undefined })).toBe(true)
  /* A daemon that was never the shell's direct child cannot read reparenting. */
  expect(supervisorHasExited({ directChild: false, supervisingPid: 4242, parentPid: 1, probeError: undefined })).toBe(false)
})

test("the watch drains on EPERM and on a reused pid whose parent link is broken", async () => {
  const clock = testClock()
  const drains: string[] = []
  watchSupervisingProcess({ runtime, timers: clock.timers, supervisingPid: 4242, intervalMs: 1,
    probe: () => { throw Object.assign(new Error("not ours"), { code: "EPERM" }) },
    parentPid: () => 4242,
    onSupervisorExit: () => { drains.push("eperm") },
  })
  await clock.advance(1)
  let parent = 4242
  watchSupervisingProcess({ runtime, timers: clock.timers, supervisingPid: 4242, intervalMs: 1,
    probe: () => {},
    parentPid: () => parent,
    onSupervisorExit: () => { drains.push("reparented") },
  })
  parent = 1
  await clock.advance(1)
  expect(drains).toEqual(["eperm", "reparented"])
})

test("the parent pid is the kernel's, not a startup cache: a daemon whose parent died sees it change", async () => {
  /* Bun's `process.ppid` is read once at startup; a watcher built on it
     would never see the reparenting that gives a reused pid away. */
  const root = await mkdtemp(join(tmpdir(), "tend-supervisor-ppid-"))
  try {
    const script = join(root, "probe.ts")
    const firstRead = join(root, "first-read")
    /* The probe marks its first read on disk and then waits for the parent
       to change; the shell exits only once that mark exists. Sleeps alone
       raced Bun's startup on a loaded machine: a parent gone before the
       first read made both reads the kernel's 1. */
    await writeFile(
      script,
      `import { liveParentPid } from ${JSON.stringify(join(import.meta.dir, "daemon-supervisor.ts"))}
const first = liveParentPid()
const startup = process.ppid
await Bun.write(${JSON.stringify(firstRead)}, "")
let later = liveParentPid()
for (let waited = 0; later === first && waited < 5000; waited += 10) {
  await Bun.sleep(10)
  later = liveParentPid()
}
console.log(JSON.stringify({ first, startup, later, cached: process.ppid }))
`,
    )
    /* The parent is a shell that exits once the probe has read it. */
    const child = Bun.spawn(
      ["sh", "-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} & while [ ! -e ${JSON.stringify(firstRead)} ]; do sleep 0.01; done; exit 0`],
      { stdin: "ignore", stdout: "pipe", stderr: "inherit" },
    )
    const text = await new Response(child.stdout).text()
    const seen = JSON.parse(text) as { first: number; startup: number; later: number; cached: number }
    expect(seen.first).toBe(seen.startup)
    expect(seen.later).not.toBe(seen.first)
    expect(seen.later).toBeGreaterThan(0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 10_000)
