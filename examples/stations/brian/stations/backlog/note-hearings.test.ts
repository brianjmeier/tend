import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { noteHearingsFile } from "./note-hearings"

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const pathOf = () => {
  const root = mkdtempSync(join(tmpdir(), "backlog-note-hearings-"))
  roots.push(root)
  return join(root, "backlog.note-hearings.json")
}

const hearings = () => noteHearingsFile(pathOf(), () => {})

test("keeping the notes that stand never drops one opened after the keep was asked for and recorded before it ran", async () => {
  const record = hearings()
  const standing = new Set<string>()
  const sent = record.sent("note-late", "sess-holder")
  const kept = record.keep(async () => new Set(standing))
  standing.add("note-late")
  await Promise.all([sent, kept])
  expect([...(await record.of("note-late")).sent]).toEqual(["sess-holder"])
})

test("a note no longer standing is dropped from the record", async () => {
  const record = hearings()
  await record.heard("note-settled", "sess-holder")
  await record.keep(async () => new Set())
  expect([...(await record.of("note-settled")).heard]).toEqual([])
})

test("a torn record is read from its backup, and with no readable backup it starts empty, says so once, and the next change heals it", async () => {
  const path = pathOf()
  const lines: string[] = []
  const record = noteHearingsFile(path, (line) => lines.push(line))
  await record.sent("note-1", "sess-a")
  await record.heard("note-1", "sess-a")
  writeFileSync(path, "{ torn")
  expect([...(await record.of("note-1")).sent]).toEqual(["sess-a"])
  writeFileSync(path, "{ torn")
  writeFileSync(`${path}.bak`, "{ torn")
  expect([...(await record.of("note-1")).heard]).toEqual([])
  expect([...(await record.of("note-1")).heard]).toEqual([])
  await record.heard("note-2", "sess-b")
  expect([...(await record.of("note-2")).heard]).toEqual(["sess-b"])
  expect(lines).toHaveLength(2)
})
