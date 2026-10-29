import { expect, test } from "bun:test"
import { decodeReportListing } from "./reports-wire"

const report = {
  machine: "brian@dev-brian", number: 3, revision: 7, title: "git ran outside a repository", build: "0.0.1-alpha.89", fold: "evidence:fatal: not a git repository", count: 1,
  filings: [{ by: "station", at: "2026-10-09T12:00:00.000Z", stationId: "upkeep", stationVersion: null, title: "git ran outside a repository",
    tried: "pushPrepared on #3820", happened: "git exited 128", expected: "a push from the clone", evidence: ["fatal: not a git repository"] }],
}

test("a listing of every machine's reports decodes, unreachable machines named", () => {
  const listing = { hosts: [{ machine: "brian@dev-brian", local: false, reports: [report] }], unreachable: [{ machineId: "other", detail: "timed out" }] }
  expect(decodeReportListing(listing)).toEqual(listing as never)
})

test("a filing of no known reporter, or a report with no filing, is refused", () => {
  const strange = { hosts: [{ machine: "local", local: true, reports: [{ ...report, filings: [{ ...report.filings[0], by: "ghost" }] }] }], unreachable: [] }
  expect(() => decodeReportListing(strange)).toThrow("The reports listing was refused.")
  const empty = { hosts: [{ machine: "local", local: true, reports: [{ ...report, filings: [] }] }], unreachable: [] }
  expect(() => decodeReportListing(empty)).toThrow("The reports listing was refused.")
})

test("a host answering a since listing names its newest revision; an older host leaves it out", () => {
  const listing = { hosts: [{ machine: "local", local: true, reports: [], newest: 7 }, { machine: "brian@dev-brian", local: false, reports: [report] }], unreachable: [] }
  expect(decodeReportListing(listing)).toEqual(listing as never)
  expect(() => decodeReportListing({ hosts: [{ machine: "local", local: true, reports: [], newest: "7" }], unreachable: [] })).toThrow("The reports listing was refused.")
})
