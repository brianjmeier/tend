import { expect, test } from "bun:test"

test("the first hosting tick finishes before the daemon starts serving", async () => {
  const source = await Bun.file(
    new URL("./daemon-sidecar.ts", import.meta.url),
  ).text()
  const firstTick = source.indexOf("\nawait hosting.tick()\n")
  const serverStart = source.indexOf("await startDaemonServer(")

  expect(firstTick).toBeGreaterThanOrEqual(0)
  expect(serverStart).toBeGreaterThan(firstTick)
})
