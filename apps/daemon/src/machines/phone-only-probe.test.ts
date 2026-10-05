import { expect, test } from "bun:test"

import { TEND_BUILD_ID, WIRE_PROTOCOL_VERSION } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  probeHealthFromInertDaemon,
  phoneOnlyProbeRoutes,
  parsePhoneOnlyProbeArguments,
} from "./phone-only-probe"
import { createRemoteUserServicePlan } from "./remote-user-service"

const generation = "c".repeat(64)
const instance = "probe-upstream-daemon"
const health = { protocolVersion: WIRE_PROTOCOL_VERSION, status: "ready", daemonInstanceId: instance,
  buildId: TEND_BUILD_ID, artifactGeneration: generation } as const

test("a probe process accepts only exact private-state, distinct-control and bounded-lifetime arguments", () => {
  const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" })
  const control = `${service.daemon.runtimeDirectory}/phone-probe-${"e".repeat(32)}.sock`
  const argv = ["--state-directory", service.daemon.stateDirectory,
    "--machine-id", "brian@dev.internal", "--activation-intent-path", `${service.daemon.root}/managed-phone-activation-v1.intent`,
    "--control-socket-path", control, "--maximum-seconds", "45"]
  const environment = { TEND_MACHINE_PHONE_PROBE_INTENT_SHA256: "a".repeat(64),
    TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256: "b".repeat(64) }
  expect(parsePhoneOnlyProbeArguments(argv, environment, () => 1000)).toMatchObject({
    service, machineId: "brian@dev.internal", controlSocketPath: control, maximumSeconds: 45,
    markerDigest: "a".repeat(64), probeArtifactDigest: "b".repeat(64),
  })
  for (const wrong of [
    [...argv, "--stations-directory", "/home/brian/stations"],
    argv.map((word) => word === control ? service.daemon.socket.path : word),
    argv.map((word) => word === "45" ? "0" : word),
    argv.map((word) => word === "45" ? "61" : word),
  ]) expect(() => parsePhoneOnlyProbeArguments(wrong, environment, () => 1000)).toThrow(/phone-only probe/)
  expect(() => parsePhoneOnlyProbeArguments(argv, { ...environment, TEND_MACHINE_PHONE_PROBE_INTENT_SHA256: "bad" }, () => 1000)).toThrow(/phone-only probe/)
})

test("a phone-only probe accepts health only from the exact inert daemon generation", async () => {
  const read = (body: unknown) => probeHealthFromInertDaemon({
    socketPath: "/tmp/tend-probe-upstream.sock", expectedGeneration: generation,
    fetchHealth: async () => Response.json(body),
  })
  expect(await read(health)).toEqual(health)
  for (const wrong of [{ ...health, gateway: true }, { ...health, artifactGeneration: "d".repeat(64) },
    { ...health, daemonInstanceId: "" }, { ...health, buildId: "other" }, { ...health, status: "starting" }]) {
    await expect(read(wrong)).rejects.toThrow(/phone-only probe/)
  }
})

test("the sealed probe health names the pinned upstream, but every paired daemon API refuses instead of inheriting user scope", async () => {
  const routes = phoneOnlyProbeRoutes(health)
  expect(await routes.health().json()).toMatchObject({ ...health, gateway: true })
  for (const pathname of ["/v1/board/stream", "/v1/rpc/sessions.kill", "/v1/conversations/live"]) {
    const answer = await routes.wire(new Request(`http://tend.local${pathname}`), pathname, { deviceId: "phone", name: "Phone" })
    expect(answer.status).toBe(503)
  }
})
