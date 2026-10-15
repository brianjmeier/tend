import { expect, test } from "bun:test"

import { newFilingFor, type FlakeFiling } from "./filings"
import type { FileAndSpec } from "./lib/item-shapes"

const request: FileAndSpec = { title: "Flaky: e2e", placement: { kind: "project", team: "THE", project: "Flaky tests" }, flow: { kind: "build" } }

test("a flaky verdict files a ticket for its ejection once: a filing that already covers that event, pending, accepted or refused, is kept as it is", () => {
  const filings: FlakeFiling[] = [
    { event: "drop-1", attempt: 1, request, state: "pending" },
    { event: "drop-1", attempt: 2, request, state: "accepted" },
    { event: "drop-1", attempt: 1, request, state: "refused", refusal: "Backlog files in THE, not OPS." },
  ]
  for (const standing of filings) expect(newFilingFor(standing, "drop-1", request)).toBeNull()
})

test("a new ejection, or none filed yet, starts a fresh filing at its first attempt", () => {
  expect(newFilingFor(undefined, "drop-1", request)).toEqual({ event: "drop-1", attempt: 1, request, state: "pending" })
  expect(newFilingFor({ event: "drop-1", attempt: 2, request, state: "accepted" }, "drop-2", request)).toEqual({ event: "drop-2", attempt: 1, request, state: "pending" })
})
