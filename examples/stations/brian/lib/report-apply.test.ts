import { expect, test } from "bun:test"

import { decodeApplyReportInput, decodeApplyReportResult, type ApplyReportResult } from "./report-apply"

const request = () => ({
  reportId: "report-one", revision: "2", applyId: "apply-one",
  source: { name: "Tracker · ONE", publishedAt: 42 },
  changes: [{ id: "change-one", ticketId: "ticket-one", kind: "comment", value: "Ready for review." }],
})

test("a report apply request keeps only bounded, explicit ticket changes", () => {
  expect(decodeApplyReportInput(request())).toMatchObject({ applyId: "apply-one", changes: [{ kind: "comment" }] })
  expect(decodeApplyReportInput({ ...request(), changes: [{ ...request().changes[0], value: "" }] })).toBeNull()
  expect(decodeApplyReportInput({ ...request(), changes: [request().changes[0], request().changes[0]] })).toBeNull()
  expect(decodeApplyReportInput({ ...request(), applyId: "x".repeat(101) })).toBeNull()
})

test("a settled result must account for each requested change under the same apply id", () => {
  const input = decodeApplyReportInput(request())!
  const result: ApplyReportResult = { applyId: input.applyId, outcomes: [{ changeId: "change-one", ticketId: "ticket-one", kind: "comment", status: "applied", detail: "Posted." }] }
  expect(decodeApplyReportResult(result, input)).toEqual(result)
  expect(decodeApplyReportResult({ ...result, applyId: "another" }, input)).toBeNull()
  expect(decodeApplyReportResult({ ...result, outcomes: [] }, input)).toBeNull()
  expect(decodeApplyReportResult({ ...result, outcomes: [{ ...result.outcomes[0], status: "mystery" }] }, input)).toBeNull()
})
