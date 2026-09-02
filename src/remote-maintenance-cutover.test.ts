import { expect, test } from "bun:test"

import {
  runRemoteMaintenanceCutover,
  type RemoteMaintenanceCutoverPort,
} from "./remote-maintenance-cutover"

class CutoverWorld {
  authority: "legacy" | "persistent" = "legacy"
  enrolled = false
  macOpen = true
  legacyRunning = true
  candidatePrepared = false
  gatewayPublished = false
  relayPublished = false
  credentialPublished = false
  persistentRunning = false
  enrollments = 0
  legacyConvergences = 0
  legacyStops = 0
  migrations: Array<"published" | "adopted"> = []
  activationOrder: string[] = []
  proofs = 0

  port(): RemoteMaintenanceCutoverPort {
    const authority = this.authority
    return {
      authority,
      enrolled: this.enrolled,
      convergeLegacy: async () => {
        expect(authority).toBe("legacy")
        expect(this.legacyRunning).toBe(true)
        this.legacyConvergences += 1
      },
      enroll: async () => {
        expect(this.legacyRunning).toBe(true)
        expect(this.enrolled).toBe(false)
        this.enrolled = true
        this.enrollments += 1
      },
      prepareCandidate: async () => {
        expect(this.legacyRunning || authority === "persistent").toBe(true)
        this.candidatePrepared = true
      },
      proveMacClientClosed: async () => {
        if (this.macOpen) {
          throw new Error(
            "Preparation is complete. Quit the Tend app completely, then rerun this command.",
          )
        }
      },
      releaseLegacyConvergence: async () => {},
      stopLegacy: async () => {
        expect(this.candidatePrepared).toBe(true)
        expect(this.macOpen).toBe(false)
        expect(this.legacyRunning).toBe(true)
        this.legacyRunning = false
        this.legacyStops += 1
      },
      migrate: async () => {
        expect(this.macOpen).toBe(false)
        expect(authority === "persistent" || !this.legacyRunning).toBe(true)
        const outcome = authority === "legacy" ? "published" : "adopted"
        this.authority = "persistent"
        this.migrations.push(outcome)
        return outcome
      },
      publishGateway: async () => {
        expect(this.authority).toBe("persistent")
        this.gatewayPublished = true
        this.activationOrder.push("gateway")
      },
      publishRelay: async () => {
        expect(this.gatewayPublished).toBe(true)
        this.relayPublished = true
        this.activationOrder.push("relay")
      },
      publishCredential: async () => {
        expect(this.gatewayPublished).toBe(true)
        expect(this.relayPublished).toBe(true)
        this.credentialPublished = true
        this.activationOrder.push("credential")
      },
      restart: async () => {
        expect(this.credentialPublished).toBe(true)
        this.persistentRunning = true
        this.activationOrder.push("restart")
      },
      proveReady: async () => {
        expect(this.persistentRunning).toBe(true)
        this.proofs += 1
      },
    }
  }
}

test("the two-run cutover prepares safely, activates once closed, and adopts on rerun", async () => {
  const world = new CutoverWorld()

  await expect(runRemoteMaintenanceCutover(world.port())).rejects.toThrow(
    "Preparation is complete. Quit the Tend app completely, then rerun this command.",
  )
  expect({
    enrolled: world.enrolled,
    enrollments: world.enrollments,
    candidatePrepared: world.candidatePrepared,
    legacyRunning: world.legacyRunning,
    legacyStops: world.legacyStops,
    migrations: world.migrations,
    credentialPublished: world.credentialPublished,
    persistentRunning: world.persistentRunning,
  }).toEqual({
    enrolled: true,
    enrollments: 1,
    candidatePrepared: true,
    legacyRunning: true,
    legacyStops: 0,
    migrations: [],
    credentialPublished: false,
    persistentRunning: false,
  })

  world.macOpen = false
  await expect(runRemoteMaintenanceCutover(world.port())).resolves.toEqual({
    status: "ready",
    migration: "published",
  })
  expect({
    enrollments: world.enrollments,
    legacyConvergences: world.legacyConvergences,
    legacyStops: world.legacyStops,
    migrations: world.migrations,
    activationOrder: world.activationOrder,
    proofs: world.proofs,
  }).toEqual({
    enrollments: 1,
    legacyConvergences: 2,
    legacyStops: 1,
    migrations: ["published"],
    activationOrder: ["gateway", "relay", "credential", "restart"],
    proofs: 1,
  })

  world.activationOrder = []
  await expect(runRemoteMaintenanceCutover(world.port())).resolves.toEqual({
    status: "ready",
    migration: "adopted",
  })
  expect({
    enrollments: world.enrollments,
    legacyConvergences: world.legacyConvergences,
    legacyStops: world.legacyStops,
    migrations: world.migrations,
    activationOrder: world.activationOrder,
    proofs: world.proofs,
  }).toEqual({
    enrollments: 1,
    legacyConvergences: 2,
    legacyStops: 1,
    migrations: ["published", "adopted"],
    activationOrder: ["gateway", "relay", "credential", "restart"],
    proofs: 2,
  })
})
