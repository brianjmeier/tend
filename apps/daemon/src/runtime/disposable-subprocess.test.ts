import { expect, test } from "bun:test"
import { createDaemonRuntime } from "./daemon-runtime"
import { startOwnedSubprocess } from "./disposable-subprocess"

test("the post-boot child cannot outlive the daemon drain", async () => {
  const runtime = createDaemonRuntime()
  const child = startOwnedSubprocess(runtime, () => Bun.spawn({
    cmd: [process.execPath, "-e", "setInterval(() => {}, 1000)"],
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  }))
  await runtime.dispose()
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
  expect(await child.exited).toBeNumber()
  expect(() => process.kill(child.pid, 0)).toThrow()
  let admitted = false
  expect(() => startOwnedSubprocess(runtime, () => { admitted = true; return child })).toThrow()
  expect(admitted).toBe(false)
})
