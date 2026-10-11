import { expect, test } from "bun:test"

import { inertPersistentBindingProofCommand, phoneProbeArtifactProofCommand,
  publishedPhoneFilesProofCommand,
  transientPhoneBindingReadCommand } from "./managed-phone-activation-ssh-commands"

const runtimePath = "/home/brian/tend/active/runtime"
const request = { version: 1 as const, machineId: "brian@dev.internal",
  installationId: "a".repeat(26), machineRouteId: "b".repeat(26) }
const mode = "--managed-phone-maintenance-v1"

test("artifact proof names only the fixed compiled operation and pinned bytes", () => {
  const input = { runtimePath, activeDirectory: "/home/brian/tend/active",
    ownerUid: "1000", digest: "c".repeat(64), bytes: 27 }
  expect(phoneProbeArtifactProofCommand(input)).toEqual([
    runtimePath, mode, "probe-artifact", input.activeDirectory, "1000", input.digest, "27",
  ])
  expect(() => phoneProbeArtifactProofCommand({ ...input, digest: "d".repeat(63) })).toThrow(/refused/)
  expect(() => phoneProbeArtifactProofCommand({ ...input, activeDirectory: "/home/brian/other" })).toThrow(/refused/)
})

test("binding operations carry a validated exact request, never executable source", () => {
  const controlSocketPath = "/tmp/tend-daemon-1000/phone-probe-" + "e".repeat(32) + ".sock"
  expect(transientPhoneBindingReadCommand({ runtimePath, runtimeDirectory: "/tmp/tend-daemon-1000",
    controlSocketPath, request })).toEqual([
    runtimePath, mode, "transient-binding", controlSocketPath, JSON.stringify(request),
  ])
  expect(() => transientPhoneBindingReadCommand({ runtimePath, runtimeDirectory: "/tmp/tend-daemon-1000",
    controlSocketPath: "/tmp/tend-daemon-1000/tend.sock", request })).toThrow(/refused/)
  expect(inertPersistentBindingProofCommand({ runtimePath,
    socketPath: "/tmp/tend-daemon-1000/tend.sock", request })).toEqual([
    runtimePath, mode, "inert-binding", "/tmp/tend-daemon-1000/tend.sock", JSON.stringify(request),
  ])
  expect(() => inertPersistentBindingProofCommand({ runtimePath,
    socketPath: "/tmp/tend-daemon-1000/tend.sock", request: { ...request, machineId: "" } })).toThrow(/refused/)
})

test("standing phone-file proof carries only exact expectations through bounded stdin", () => {
  const input = { runtimePath, stateDirectory: "/home/brian/tend/state",
    ownerUid: "1000", fingerprint: "f".repeat(32), gateway: "{\"enabled\":true}\n",
    relay: "wss://relay.example/\n", route: "b".repeat(26) }
  const command = publishedPhoneFilesProofCommand(input)
  expect(command.argv).toEqual([
    runtimePath, mode, "phone-files-prove", input.stateDirectory, input.ownerUid, input.fingerprint,
  ])
  expect(JSON.parse(command.stdin)).toEqual({ gateway: input.gateway, relay: input.relay,
    route: input.route })
  expect(() => publishedPhoneFilesProofCommand({ ...input, fingerprint: "a".repeat(31) })).toThrow(/refused/)
  expect(() => publishedPhoneFilesProofCommand({ ...input, route: "short" })).toThrow(/refused/)
  expect(() => publishedPhoneFilesProofCommand({ ...input, stateDirectory: "/home/brian/tend/state/../other" })).toThrow(/refused/)
})
