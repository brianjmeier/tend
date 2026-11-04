import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { prsPath, publishPrs, readBothPrs, prsUnder, type PublishedPr } from "../lib/published-prs"
import { ALL_LANES as lanes } from "../lib/pr-station/second-pass"
import { FIXERS, REVIEWERS } from "../lib/pr-station/side"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

const prOf = (number: number): PublishedPr => ({ number, title: `#${number}`, url: `https://x/${number}`, ticket: null, project: "p1", state: "working", word: "Fixing" })

test("Backlog reads both stations' rows, and each row names the station whose desk it opens", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-split-"))
  roots.push(root)
  const environment = { XDG_STATE_HOME: root }
  await publishPrs(prsPath(environment, "fixers"), { station: "fixers", readAt: "2026-11-03T10:00:00.000Z", prs: [prOf(1)] })
  await publishPrs(prsPath(environment, "reviewers"), { station: "reviewers", readAt: "2026-11-03T09:00:00.000Z", prs: [prOf(2)] })
  const both = prsUnder(await readBothPrs(environment), "p1")
  expect(both.kind === "published" ? both.published.prs.map((pr) => [pr.number, (pr as PublishedPr & { station: string }).station]) : []).toEqual([[1, "fixers"], [2, "reviewers"]])
  expect(both.kind === "published" ? both.published.readAt : "").toBe("2026-11-03T09:00:00.000Z")
})

test("one side alone published still reads; neither published reads as unpublished", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-split-"))
  roots.push(root)
  const environment = { XDG_STATE_HOME: root }
  expect((await readBothPrs(environment)).kind).toBe("unpublished")
  await publishPrs(prsPath(environment, "reviewers"), { station: "reviewers", readAt: "2026-11-03T09:00:00.000Z", prs: [prOf(2)] })
  expect((await readBothPrs(environment)).kind).toBe("published")
})

test("every lane belongs to a side, and only cleanup to both", () => {
  const owners = (name: string) => [FIXERS, REVIEWERS].filter((side) => side.lanes.some((lane) => lane.name === name)).map((side) => side.name)
  for (const lane of lanes) expect(owners(lane.name)).toEqual(lane.name === "cleanup" ? ["fixers", "reviewers"] : [expect.any(String)])
})
