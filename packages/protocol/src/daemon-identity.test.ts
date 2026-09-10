import { describe, expect, test } from "bun:test"

import { decodeDaemonIdentity, decodeReadyHealthIdentity, identityKeysOf } from "./daemon-identity"

const generation = "a".repeat(64)

describe("daemon identity", () => {
  test("a well-formed identity decodes with or without its generation", () => {
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: "d1", buildId: "0.0.1-alpha.16" }))
      .toEqual({ daemonInstanceId: "d1", buildId: "0.0.1-alpha.16" })
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: "d1", buildId: "0.0.1-alpha.16", artifactGeneration: generation }))
      .toEqual({ daemonInstanceId: "d1", buildId: "0.0.1-alpha.16", artifactGeneration: generation as never })
  })

  test("the wrong protocol, a padded instance id, a malformed build or generation refuse", () => {
    expect(decodeDaemonIdentity({ protocolVersion: 2, daemonInstanceId: "d1", buildId: "1" })).toBeUndefined()
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: " d1", buildId: "1" })).toBeUndefined()
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: "d1", buildId: "-nope" })).toBeUndefined()
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: "d1", buildId: "1", artifactGeneration: "short" })).toBeUndefined()
    expect(decodeDaemonIdentity({ protocolVersion: 1, daemonInstanceId: "d1", buildId: "1", artifactGeneration: undefined })).toBeUndefined()
  })

  test("a ready health body is exact: identity, status, and only the admitted extras", () => {
    const body = { protocolVersion: 1, daemonInstanceId: "d1", buildId: "1", status: "ready" }
    expect(decodeReadyHealthIdentity(body)).toEqual({ daemonInstanceId: "d1", buildId: "1" })
    expect(decodeReadyHealthIdentity({ ...body, status: "starting" })).toBeUndefined()
    expect(decodeReadyHealthIdentity({ ...body, gateway: true })).toBeUndefined()
    expect(decodeReadyHealthIdentity({ ...body, gateway: true }, ["gateway"])).toEqual({ daemonInstanceId: "d1", buildId: "1" })
    expect(identityKeysOf({ artifactGeneration: generation })).toEqual(["protocolVersion", "daemonInstanceId", "buildId", "artifactGeneration"])
  })
})
