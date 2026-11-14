import { afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { HANDOFF_HISTORY_FILE, HANDOFF_PREFIX_FILE } from "./conversation-handoff"
import { readHandoffRows, writeHandoffFiles } from "./handoff-file"
import { mainThreadCpuMs } from "../runtime/main-thread-cpu"
import { NOT_SAMPLED } from "../runtime/cpu-sample"
import { HOLD_BUDGET_MS, watchMainThread } from "../runtime/main-thread-watch"
import type { ConversationPrefixRow } from "../state/state-document"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []
const stateDir = () => {
  const directory = temporary.createSync("tend-handoff-file-")
  directories.push(directory)
  return directory
}
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const rows: ConversationPrefixRow[] = [
  { item: { role: "user", parts: [{ kind: "text", text: "look at this" }, { kind: "image", mimeType: "image/png" }] }, cursor: "1" },
  { item: { role: "agent", parts: [{ kind: "thinking", text: "hm" }, { kind: "text", text: "A picture." }] } },
  { item: { role: "note", parts: [{ kind: "note", text: "Switched from A to B.", note: "system" }] } },
]

describe("the carried rows' file", () => {
  test("rows written into the state directory read back whole, pinned by digest, count and size, owner-only", async () => {
    const directory = stateDir()
    const reference = await writeHandoffFiles(directory, rows)
    const text = readFileSync(join(directory, HANDOFF_PREFIX_FILE), "utf8")
    expect(reference).toEqual({
      file: HANDOFF_PREFIX_FILE,
      sha256: createHash("sha256").update(text).digest("hex"),
      rows: 3,
      bytes: Buffer.byteLength(text),
    })
    expect(statSync(join(directory, HANDOFF_PREFIX_FILE)).mode & 0o777).toBe(0o600)
    expect(await readHandoffRows(directory, reference)).toEqual(rows)
    expect(existsSync(join(directory, HANDOFF_HISTORY_FILE))).toBe(false)
  })

  test("a real-size set of carried files read together holds the main thread under its budget in every slice", async () => {
    const realSize = Array.from({ length: 6_236 }, (_, index): ConversationPrefixRow => {
      const output = `line ${String(index)} — “quoted” é ✓\n\t{"key": "value"}\\ `.repeat(index % 1_559 === 7 ? 25_000 : 140)
      return index % 3 === 0
        ? { item: { role: "user", parts: [{ kind: "text", text: output }] }, cursor: String(index) }
        : { item: { role: "agent", parts: [{ kind: "thinking", text: output.slice(0, 600) }, { kind: "tool", callId: `call-${String(index)}`, name: "Bash", state: "done", input: { command: `ls ${String(index)}`, cwd: "/work" }, output }], detail: { model: "opus", usage: { input: index, output: 3 } } }, cursor: String(index) }
    })
    const set = await Promise.all([stateDir(), stateDir()].map(async (directory) => ({ directory, reference: await writeHandoffFiles(directory, realSize) })))
    expect(set[0]!.reference.bytes).toBeGreaterThan(50_000_000)
    const watch = watchMainThread({
      clock: { now: () => mainThreadCpuMs(process)() ?? Number.NaN, ...testClock({ startsAt: 0 }).timers },
      warn: () => {},
      sampler: NOT_SAMPLED,
      heapBytes: () => 0,
      nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
      cpuMs: () => 0,
    })
    const read = await Promise.all(set.map(({ directory, reference }) => readHandoffRows(directory, reference, watch)))
    watch.stop()
    expect(read.map((rows) => rows.length)).toEqual([6_236, 6_236])
    expect(read[0]![7]).toEqual(realSize[7]!)
    expect(Math.max(0, ...watch.overBudget().get("a handoff file parse") ?? [])).toBeLessThanOrEqual(HOLD_BUDGET_MS)
  }, 60_000)

  test("an empty carried history reads back as no rows", async () => {
    const directory = stateDir()
    expect(await readHandoffRows(directory, await writeHandoffFiles(directory, []))).toEqual([])
  })

  test("a letter carried before presses were stamped reads back as sent on no press", async () => {
    const directory = stateDir()
    const kept = [{ item: { role: "user", parts: [{ kind: "text", text: "mail" }] }, said: { letters: [{
      from: { kind: "station", stationId: "prs", title: "Pull Requests" },
      mail: { via: "prs/squash", tags: [], revision: 2 },
      content: { kind: "words", body: "Squash #3902." },
    }] } }]
    const text = JSON.stringify(kept)
    writeFileSync(join(directory, HANDOFF_PREFIX_FILE), text, { mode: 0o600 })
    const reference = { file: HANDOFF_PREFIX_FILE, sha256: createHash("sha256").update(text).digest("hex"), rows: 1, bytes: Buffer.byteLength(text) }

    const [row] = await readHandoffRows(directory, reference)

    expect(row!.said!.letters[0]!.mail).toEqual({ via: "prs/squash", tags: [], revision: 2 })
  })

  test("a station's letter carried with its press on the stamp reads back as the station on that press", async () => {
    const directory = stateDir()
    const kept = [{ item: { role: "user", parts: [{ kind: "text", text: "mail" }] }, said: { letters: [{
      from: { kind: "station", stationId: "prs", title: "Pull Requests" },
      mail: { via: "prs/squash", press: { action: "Squash", by: { kind: "user" } }, tags: [], revision: 2 },
      content: { kind: "words", body: "Squash #3902." },
    }] } }]
    const text = JSON.stringify(kept)
    writeFileSync(join(directory, HANDOFF_PREFIX_FILE), text, { mode: 0o600 })
    const reference = { file: HANDOFF_PREFIX_FILE, sha256: createHash("sha256").update(text).digest("hex"), rows: 1, bytes: Buffer.byteLength(text) }

    const [row] = await readHandoffRows(directory, reference)

    expect(row!.said!.letters[0]).toEqual({
      from: { kind: "press", stationId: "prs", title: "Pull Requests", action: "Squash", by: { kind: "user" } },
      mail: { via: null, tags: [], revision: 2 },
      content: { kind: "words", body: "Squash #3902." },
    })
  })

  test("a station's letter on an agent's press is written and read back as that press", async () => {
    const directory = stateDir()
    const pressed: ConversationPrefixRow[] = [{ item: { role: "user", parts: [{ kind: "text", text: "mail" }] }, said: { letters: [{
      from: { kind: "press", stationId: "prs", title: "Pull Requests", action: "Squash", by: { kind: "session", name: "ruby-pelican" } },
      mail: { via: null, tags: ["prs/brief"], revision: 3 },
      content: { kind: "words", body: "Squash #3902." },
    }] } }]

    const reference = await writeHandoffFiles(directory, pressed)

    expect(await readHandoffRows(directory, reference)).toEqual(pressed)
  })

  test("a history too long to inline is also written whole as plain text, owner-only", async () => {
    const directory = stateDir()
    const long = Array.from({ length: 400 }, (_, index): ConversationPrefixRow => ({ item: { role: "user", parts: [{ kind: "text", text: `row ${String(index)} ${"x".repeat(1_000)}` }] } }))
    const reference = await writeHandoffFiles(directory, long)
    expect(reference.rows).toBe(400)
    const history = readFileSync(join(directory, HANDOFF_HISTORY_FILE), "utf8")
    expect(history).toContain("row 0 ")
    expect(history).toContain("row 399 ")
    expect(statSync(join(directory, HANDOFF_HISTORY_FILE)).mode & 0o777).toBe(0o600)
    expect(await readHandoffRows(directory, reference)).toHaveLength(400)
  })

  test("a missing, linked, resized, altered or malformed file refuses — never an empty history", async () => {
    const directory = stateDir()
    const reference = await writeHandoffFiles(directory, rows)
    const path = join(directory, HANDOFF_PREFIX_FILE)
    const text = readFileSync(path, "utf8")

    rmSync(path)
    await expect(readHandoffRows(directory, reference)).rejects.toThrow(/is missing/)

    const elsewhere = join(stateDir(), "rows.json")
    writeFileSync(elsewhere, text)
    symlinkSync(elsewhere, path)
    await expect(readHandoffRows(directory, reference)).rejects.toThrow(/is a link/)
    rmSync(path)

    writeFileSync(path, `${text} `)
    await expect(readHandoffRows(directory, reference)).rejects.toThrow(/changed size/)

    writeFileSync(path, text.replace("look at this", "look at that"))
    await expect(readHandoffRows(directory, reference)).rejects.toThrow(/changed since it was written/)

    const malformed = JSON.stringify([{ item: { role: "robot", parts: [] } }])
    writeFileSync(path, malformed)
    const forged = { file: HANDOFF_PREFIX_FILE, sha256: createHash("sha256").update(malformed).digest("hex"), rows: 1, bytes: Buffer.byteLength(malformed) }
    await expect(readHandoffRows(directory, forged)).rejects.toThrow(/malformed row/)

    writeFileSync(path, text)
    await expect(readHandoffRows(directory, { ...reference, rows: 2 })).rejects.toThrow(/holds 3 rows where 2 were written/)
    await expect(readHandoffRows(directory, { ...reference, file: "../elsewhere.json" })).rejects.toThrow(/outside its state directory/)
  })
})
