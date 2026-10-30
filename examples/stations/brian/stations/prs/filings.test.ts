import { expect, test } from "bun:test"

import { filingsText, isStanding, readFilings, withFlakeFiled, withFollowupsFiled, type Filing } from "./filings"
import type { FileAndSpec } from "./lib/item-shapes"

const request: FileAndSpec = { title: "Flaky: e2e", placement: { kind: "project", team: "THE", project: "Flaky tests" }, flow: { kind: "build" } }
const noWarn = (line: string) => { throw new Error(`unexpected warning: ${line}`) }
const followup: FileAndSpec = { title: "Cover the retry edge", notes: "From the approval.", placement: { kind: "backlog-default" }, flow: { kind: "build" } }

test("a flaky verdict files a ticket for its ejection once: a filing that already covers that event, pending, accepted or refused, is kept as it is", () => {
  const filings: Filing[] = [
    { purpose: "flake", event: "drop-1", attempt: 1, request, state: "pending" },
    { purpose: "flake", event: "drop-1", attempt: 2, request, state: "accepted" },
    { purpose: "flake", event: "drop-1", attempt: 1, request, state: "refused", refusal: "Backlog files in THE, not OPS." },
  ]
  for (const standing of filings) expect(withFlakeFiled([standing], "drop-1", request)).toBeNull()
})

test("a new ejection, or none filed yet, starts a fresh flake filing at its first attempt, beside the follow-ups that stand", () => {
  const asked: Filing = { purpose: "followup", event: "a7-1", attempt: 1, request: followup, state: "pending" }
  expect(withFlakeFiled([], "drop-1", request)).toEqual([{ purpose: "flake", event: "drop-1", attempt: 1, request, state: "pending" }])
  expect(withFlakeFiled([asked, { purpose: "flake", event: "drop-1", attempt: 2, request, state: "accepted" }], "drop-2", request))
    .toEqual([asked, { purpose: "flake", event: "drop-2", attempt: 1, request, state: "pending" }])
})

test("each follow-up files once under its own event", () => {
  const filed = withFollowupsFiled([], [{ event: "a7-1", request: followup }, { event: "a7-2", request: followup }])
  expect(filed.map((filing) => [filing.purpose, filing.event, filing.state])).toEqual([["followup", "a7-1", "pending"], ["followup", "a7-2", "pending"]])
  expect(withFollowupsFiled(filed, [{ event: "a7-2", request: followup }])).toEqual(filed)
})

test("the filings file reads back what it wrote, and reads the one flake filing per PR an older build wrote", () => {
  const filings = new Map<number, Filing[]>([[41, [{ purpose: "followup", event: "a7-1", attempt: 1, request: followup, state: "refused", refusal: "No team." }]]])
  expect(readFilings(filingsText(filings), noWarn)).toEqual(filings)
  const older = JSON.stringify({ version: 1, filings: { 42: { event: "drop-1", attempt: 1, request, state: "accepted" } } })
  expect(readFilings(older, noWarn)).toEqual(new Map([[42, [{ purpose: "flake", event: "drop-1", attempt: 1, request, state: "accepted" }]]]))
  expect(() => readFilings(JSON.stringify({ version: 3, filings: {} }), noWarn)).toThrow("Invalid PR filings file.")
})

const longTitle = `Flaky: ${"x".repeat(230)}`

test("a flake or follow-up title over 200 characters is stored clipped to 200, as Backlog will be sent it", () => {
  const [flake] = withFlakeFiled([], "drop-1", { ...request, title: longTitle }) ?? []
  const [asked] = withFollowupsFiled([], [{ event: "a7-1", request: { ...followup, title: longTitle } }])
  expect(longTitle.length).toBe(237)
  for (const filing of [flake!, asked!]) {
    expect(filing.request.title.length).toBe(200)
    expect(readFilings(filingsText(new Map([[4097, [filing]]])), noWarn)).toEqual(new Map([[4097, [filing]]]))
  }
})

test("a file an older build wrote with an over-long title reads, with that title clipped", () => {
  const text = JSON.stringify({ version: 2, filings: { 4097: [{ purpose: "flake", event: "drop-1", attempt: 1, request: { ...request, title: longTitle }, state: "pending" }] } })
  const [filing] = readFilings(text, noWarn).get(4097) ?? []
  expect(filing?.request.title.length).toBe(200)
  expect(filing?.request.title.startsWith("Flaky: xxx")).toBe(true)
})

test("a corrupt filing is dropped with one warning naming its PR and purpose, and every other filing still reads", () => {
  const kept: Filing = { purpose: "followup", event: "a7-1", attempt: 1, request: followup, state: "pending" }
  const warnings: string[] = []
  const text = JSON.stringify({ version: 2, filings: {
    41: [kept, { purpose: "flake", event: "drop-1", attempt: 0, request, state: "pending" }],
    42: [{ purpose: "other", event: "x", attempt: 1, request, state: "pending" }],
  } })
  expect(readFilings(text, (line) => warnings.push(line))).toEqual(new Map([[41, [kept]]]))
  expect(warnings).toHaveLength(2)
  expect(warnings[0]).toContain("#41")
  expect(warnings[0]).toContain("flake")
  expect(warnings[1]).toContain("#42")
})

test("an accepted follow-up stands only when it is a follow-up of a follow-up, read back with its provenance; a first-generation one is let go", () => {
  const ofFollowup: Filing = { purpose: "followup", event: "a7-1", attempt: 1, request: { ...followup, flow: { kind: "interview" }, filedAs: { kind: "followup", fromPr: 41, generation: 2 } }, state: "accepted" }
  const first: Filing = { ...ofFollowup, event: "a7-2", request: { ...followup, filedAs: { kind: "followup", fromPr: 41, generation: 1 } } }
  expect([ofFollowup, first, { ...first, request: followup }].map(isStanding)).toEqual([true, false, false])
  expect(readFilings(filingsText(new Map([[41, [ofFollowup]]])), noWarn)).toEqual(new Map([[41, [ofFollowup]]]))
})
