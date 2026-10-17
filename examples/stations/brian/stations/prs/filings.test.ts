import { expect, test } from "bun:test"

import { filingsText, readFilings, withFlakeFiled, withFollowupsFiled, type Filing } from "./filings"
import type { FileAndSpec } from "./lib/item-shapes"

const request: FileAndSpec = { title: "Flaky: e2e", placement: { kind: "project", team: "THE", project: "Flaky tests" }, flow: { kind: "build" } }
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
  expect(readFilings(filingsText(filings))).toEqual(filings)
  const older = JSON.stringify({ version: 1, filings: { 42: { event: "drop-1", attempt: 1, request, state: "accepted" } } })
  expect(readFilings(older)).toEqual(new Map([[42, [{ purpose: "flake", event: "drop-1", attempt: 1, request, state: "accepted" }]]]))
  expect(() => readFilings(JSON.stringify({ version: 2, filings: { 42: [{ purpose: "other", event: "x", attempt: 1, request, state: "pending" }] } }))).toThrow("Invalid PR filings file.")
  expect(() => readFilings(JSON.stringify({ version: 3, filings: {} }))).toThrow("Invalid PR filings file.")
})
