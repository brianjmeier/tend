import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { noteHearingsFile } from "./note-hearings"

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const hearings = () => {
  const root = mkdtempSync(join(tmpdir(), "backlog-note-hearings-"))
  roots.push(root)
  return noteHearingsFile(join(root, "backlog.note-hearings.json"))
}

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
