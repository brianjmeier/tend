import { expect, test } from "bun:test"
import { decodeLogGroupListing } from "./log-groups-wire"

test("a listing of every machine's log groups decodes, and an unknown kind is refused", () => {
  const group = { key: "git\nfatal", kind: "git", message: "fatal: not a git repository", detail: [], count: 3, firstAt: "a", lastAt: "b" }
  const listing = { hosts: [{ machine: "local", local: true, groups: [group] }], unreachable: [{ machineId: "brian@dev-brian", detail: "closed" }] }
  expect(decodeLogGroupListing(listing)).toEqual(listing as never)
  expect(() => decodeLogGroupListing({ ...listing, hosts: [{ machine: "local", local: true, groups: [{ ...group, kind: "info" }] }] })).toThrow("refused")
})
