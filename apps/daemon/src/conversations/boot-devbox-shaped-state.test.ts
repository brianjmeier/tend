import { afterEach, expect, test } from "bun:test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { piSessionFileOf } from "../../../../packages/tend/src/pi-transport"
import { reviveRestedByDaemon, standsIn } from "../bootstrap/boot-revive"
import { realClock, realTimers } from "../runtime/timers"
import type { ArchivedSessionRecord } from "../state/state-document"
import { spokenByStation } from "./conversation-host"
import { cleanUpConversationWorlds, fakeProgram, rebootedWorld, recordOf, runOf, world, worlds } from "./test-support/conversation-host-world"
import { watchLongestStretch } from "./test-support/main-thread-stretch"
import { until } from "./test-support/waits"

afterEach(cleanUpConversationWorlds)

const ARCHIVED = 1_900
const KB = 1024

const transcriptBytes = (index: number): number => {
  if (index % 211 === 0) return 2_048 * KB
  if (index % 23 === 0) return 256 * KB
  return (4 + (index * 7_919) % 60) * KB
}

const transcriptOf = (rows: string, bytes: number): string => {
  let text = rows
  while (text.length < bytes) text += rows
  return text
}

test("a start-up over devbox-shaped state, with 1,900 archived conversations and two cut-off ones to continue, never holds the main thread for 200 ms", async () => {
  const { host, writer, directory } = await world()
  const ids: string[] = []
  for (let at = 0; at < 2; at += 1) {
    const { id } = await host.spawnInto("workers", { keepAlive: false, by: "automatic", displayName: `Cut off ${String(at)}`, program: fakeProgram, prompt: { message: "sleep", voice: spokenByStation("workers") } })
    ids.push(id)
  }
  for (const id of ids) await until(() => runOf(writer, id).summary.status === "running" ? true : undefined, "the turn running")
  const template = recordOf(writer, ids[0]!)!
  const templateRun = runOf(writer, ids[0]!)
  const rows = readFileSync(piSessionFileOf(templateRun.stateDir!), "utf8").split("\n").filter(Boolean).slice(1).map(row => `${row}\n`).join("")
  const header = `${readFileSync(piSessionFileOf(templateRun.stateDir!), "utf8").split("\n")[0]!}\n`
  const archived: ArchivedSessionRecord[] = Array.from({ length: ARCHIVED }, (_, index) => {
    const id = `sess-${index.toString(16).padStart(8, "0")}-a1b2`
    const stateDir = join(directory, "conversations", id)
    mkdirSync(stateDir, { recursive: true })
    writeFileSync(piSessionFileOf(stateDir), header + transcriptOf(rows, transcriptBytes(index)))
    return {
      stationId: "workers",
      archivedAt: new Date(1_794_000_000_000 + index * 60_000).toISOString(),
      session: {
        ...template,
        id,
        callsign: `archived-${String(index)}`,
        displayName: `Archived ${String(index)}`,
        alive: false,
        run: { ...templateRun, stateDir, summary: { ...templateRun.summary, status: "exited" }, rest: { kind: "released" } },
      },
    }
  })
  await writer.write(document => ({ ...document, archived: [...document.archived, ...archived] }))
  for (const entry of worlds.splice(0)) {
    await entry.host.stop()
    await entry.writer.close()
    await entry.runtime.dispose()
  }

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
  expect(rebooted.writer.current().archived).toHaveLength(ARCHIVED)
  expect(swept).toEqual({ attempted: ids, failed: [] })
  expect(longest).toBeLessThan(200)
}, 120_000)
