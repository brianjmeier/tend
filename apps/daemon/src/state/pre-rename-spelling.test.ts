import { createHash } from "node:crypto"
import { expect, test } from "bun:test"

import { fromPreRenameSpelling, toPreRenameSpelling } from "./pre-rename-spelling"
import { decodePublicationProvision, publicationHash } from "../machines/remote-source-publication-protocol"

/* What a build before the station rename hashed and stored, byte for byte. */
const preRenameHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const preRenameBinding = {
  ownerId: "owner", peerMachineId: "brian@devbox", contextId: "workers", generation: "a".repeat(64),
  sourceRoot: "/authoring", destinationScope: { kind: "contexts-root-children" }, operations: ["create", "replace"],
}

test("a grant a pre-rename build issued still verifies, and hashes to the same id", () => {
  const grantId = preRenameHash({ ...preRenameBinding, issuanceOrdinal: 3 })
  const { ownerId, ...rest } = preRenameBinding
  const stored = { version: 2, issuanceOrdinal: 3, grant: { ownerId, grantId, ...rest }, credential: "c".repeat(64) }
  const provision = decodePublicationProvision(fromPreRenameSpelling(stored))
  expect(provision.grant.stationId).toBe("workers")
  expect(provision.grant.destinationScope).toEqual({ kind: "stations-root-children" })
  expect(publicationHash(provision)).toBe(preRenameHash(stored))
})

test("the spelling round-trips with key order kept, and leaves other values alone", () => {
  const code = { requestId: "r", operation: { kind: "replace", expectedStationId: "prs", expectedSourceDigest: "d" }, reason: "expected-station",
    change: { author: { kind: "station", id: "workers" }, body: "a station moved" }, path: "tend.station.ts" }
  const wire = toPreRenameSpelling(code)
  expect(JSON.stringify(wire)).toBe(JSON.stringify({ requestId: "r", operation: { kind: "replace", expectedContextId: "prs", expectedSourceDigest: "d" },
    reason: "expected-context", change: { author: { kind: "context", id: "workers" }, body: "a station moved" }, path: "tend.station.ts" }))
  expect(fromPreRenameSpelling(wire)).toEqual(code)
})
