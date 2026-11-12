import { afterEach, expect, test } from "bun:test"
import { appendFileSync, readFileSync } from "node:fs"

import { piSessionFileOf } from "../../../../packages/tend/src/pi-transport"
import { reviveRestedByDaemon, standsIn } from "../bootstrap/boot-revive"
import { realClock, realTimers } from "../runtime/timers"
import { spokenByStation } from "./conversation-host"
import { cleanUpConversationWorlds, fakeProgram, rebootedWorld, runOf, world, worlds } from "./test-support/conversation-host-world"
import { watchLongestStretch } from "./test-support/main-thread-stretch"
import { until } from "./test-support/waits"

afterEach(cleanUpConversationWorlds)

const CONVERSATIONS = 6
const HISTORY_BYTES = 24 * 1024 * 1024

const lengthen = (file: string): void => {
  const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).slice(1).map(row => `${row}\n`).join("")
  let block = rows
  while (block.length < 1024 * 1024) block += rows
  for (let written = 0; written < HISTORY_BYTES; written += block.length) appendFileSync(file, block)
}

test("a restart that continues cut-off conversations with long histories never holds the main thread for 200 ms", async () => {
  const { host, writer, directory } = await world()
  const ids: string[] = []
  for (let at = 0; at < CONVERSATIONS; at += 1) {
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: `Long ${String(at)}`, program: fakeProgram, prompt: { message: "sleep", voice: spokenByStation("workers") } })
    ids.push(id)
  }
  for (const id of ids) await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
  for (const entry of worlds.splice(0)) {
    await entry.host.stop()
    await entry.writer.close()
    await entry.runtime.dispose()
  }
  for (const id of ids) lengthen(piSessionFileOf(runOf(writer, id).stateDir!))

  const stretch = watchLongestStretch()
  const rebooted = await rebootedWorld(directory)
  await rebooted.host.bootReconcile()
  const swept = await reviveRestedByDaemon({
    document: rebooted.writer.current(), stands: standsIn(() => rebooted.writer.current(), "local"), machineId: "local",
    revive: id => rebooted.host.revive(id, { by: "automatic", then: "continue", program: fakeProgram }),
    stopped: () => false, gapMs: 0, clock: { ...realTimers, now: realClock.now },
  })
  await Bun.sleep(50)
  const longest = stretch.stop()
  expect(swept).toEqual({ attempted: ids, failed: [] })
  expect(longest).toBeLessThan(200)
}, 120_000)
