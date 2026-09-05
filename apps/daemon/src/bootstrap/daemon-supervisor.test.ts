import { afterEach, beforeEach, expect, test } from "bun:test"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import {
  supervisingPidFromArgument,
  watchSupervisingProcess,
} from "./daemon-supervisor"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

test("a dead supervising process drains the daemon", async () => {
  const supervisor = Bun.spawn(["sleep", "0.2"])
  const exited = new Promise<void>((resolve) => {
    const stop = watchSupervisingProcess({ runtime,
      supervisingPid: supervisor.pid,
      intervalMs: 10,
      onSupervisorExit: () => {
        stop?.()
        resolve()
      },
    })
  })

  await supervisor.exited
  await Promise.race([
    exited,
    Bun.sleep(1_000).then(() => {
      throw new Error("the daemon did not observe its dead supervisor")
    }),
  ])
})

test("a live supervising process does not drain the daemon", async () => {
  const supervisor = Bun.spawn(["sleep", "0.3"])
  let drained = false
  const stop = watchSupervisingProcess({ runtime,
    supervisingPid: supervisor.pid,
    intervalMs: 10,
    onSupervisorExit: () => {
      drained = true
    },
  })

  await Bun.sleep(75)
  stop?.()
  expect(drained).toBe(false)
  await supervisor.exited
})

test("an absent or invalid supervising pid disables the watch", async () => {
  for (const argument of [undefined, "", "one", "0", "-1", "1.5"]) {
    expect(
      watchSupervisingProcess({ runtime,
        supervisingPid: supervisingPidFromArgument(argument),
        intervalMs: 10,
        onSupervisorExit: () => {
          throw new Error("a disabled supervisor watch fired")
        },
      }),
    ).toBeUndefined()
  }

  expect(
    watchSupervisingProcess({ runtime,
      supervisingPid: 0,
      intervalMs: 10,
      onSupervisorExit: () => {
        throw new Error("a disabled supervisor watch fired")
      },
    }),
  ).toBeUndefined()

  await Bun.sleep(25)
})

test("runtime disposal retires the parent watcher before its parent exits", async () => {
  const parent = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  })
  let exits = 0
  watchSupervisingProcess({ runtime, supervisingPid: parent.pid, intervalMs: 1,
    onSupervisorExit: () => { exits += 1 },
  })
  await runtime.dispose()
  parent.kill()
  await parent.exited
  await Bun.sleep(20)
  expect(exits).toBe(0)
})
