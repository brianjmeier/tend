import { expect, test } from "bun:test"

import {
  supervisingPidFromArgument,
  watchSupervisingProcess,
} from "./daemon-supervisor"

test("a dead supervising process drains the daemon", async () => {
  const supervisor = Bun.spawn(["sleep", "0.2"])
  const exited = new Promise<void>((resolve) => {
    const stop = watchSupervisingProcess({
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
  const stop = watchSupervisingProcess({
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
      watchSupervisingProcess({
        supervisingPid: supervisingPidFromArgument(argument),
        intervalMs: 10,
        onSupervisorExit: () => {
          throw new Error("a disabled supervisor watch fired")
        },
      }),
    ).toBeUndefined()
  }

  expect(
    watchSupervisingProcess({
      supervisingPid: 0,
      intervalMs: 10,
      onSupervisorExit: () => {
        throw new Error("a disabled supervisor watch fired")
      },
    }),
  ).toBeUndefined()

  await Bun.sleep(25)
})
