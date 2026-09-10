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
  legacyRestores = 0
  failMigration = false
  failRestore = false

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
      restoreLegacy: async () => {
        expect(this.legacyRunning).toBe(false)
        if (this.failRestore) throw new Error("legacy daemon could not be restarted")
        this.legacyRunning = true
        this.legacyRestores += 1
      },
      migrate: async () => {
        if (this.failMigration) throw new Error("The remote state migration was refused.")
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

test("a failure after the legacy stop restores the legacy daemon and reports the primary cause", async () => {
  const world = new CutoverWorld()
  world.macOpen = false
  world.failMigration = true

  await expect(runRemoteMaintenanceCutover(world.port())).rejects.toThrow(
    "The remote state migration was refused.",
  )
  expect({
    legacyStops: world.legacyStops,
    legacyRestores: world.legacyRestores,
    legacyRunning: world.legacyRunning,
    authority: world.authority,
    credentialPublished: world.credentialPublished,
  }).toEqual({
    legacyStops: 1,
    legacyRestores: 1,
    legacyRunning: true,
    authority: "legacy",
    credentialPublished: false,
  })
})

test("a failed restore joins the primary cause instead of hiding it", async () => {
  const world = new CutoverWorld()
  world.macOpen = false
  world.failMigration = true
  world.failRestore = true

  const failure = await runRemoteMaintenanceCutover(world.port()).then(
    () => { throw new Error("must fail") },
    (error: unknown) => error,
  )
  expect(failure).toBeInstanceOf(AggregateError)
  expect((failure as AggregateError).message).toBe(
    "The remote maintenance cutover and its legacy restore failed.",
  )
  expect((failure as AggregateError).errors.map((error) => (error as Error).message)).toEqual([
    "The remote state migration was refused.",
    "legacy daemon could not be restarted",
  ])
  expect(world.legacyRunning).toBe(false)
})

test("a failure before the legacy stop restores nothing", async () => {
  const world = new CutoverWorld()
  world.macOpen = true
  await expect(runRemoteMaintenanceCutover(world.port())).rejects.toThrow(/Quit the Tend app/)
  expect(world.legacyRestores).toBe(0)
})

test("persistent authority has no legacy daemon to restore", async () => {
  const world = new CutoverWorld()
  world.macOpen = false
  world.authority = "persistent"
  world.enrolled = true
  world.legacyRunning = false
  world.failMigration = true
  await expect(runRemoteMaintenanceCutover(world.port())).rejects.toThrow(
    "The remote state migration was refused.",
  )
  expect(world.legacyRestores).toBe(0)
})
