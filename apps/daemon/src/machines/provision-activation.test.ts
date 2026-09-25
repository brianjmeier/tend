import { describe, expect, test } from "bun:test"

import {
  prepareActivePairCandidate,
  runActivePairTransaction,
  runHealthCheckedActivePairActivation,
  stageActivePairCandidate,
  type ActivePairTransaction,
} from "./provision-activation"

type Generation = {
  readonly id: string
  manifest: "missing" | "temporary" | "durable" | "truncated"
  bytesValid: boolean
}

type Model = {
  active?: Generation
  incoming?: Generation
  previous?: Generation
  artifactStages: string[]
  unreferencedArtifacts: string[]
}

const valid = (generation: Generation | undefined): generation is Generation =>
  generation?.bytesValid === true &&
  (generation.manifest === "durable" || generation.manifest === "temporary")

const recover = (model: Model): void => {
  for (const generation of [model.active, model.previous, model.incoming]) {
    if (generation?.manifest === "temporary" && generation.bytesValid) {
      generation.manifest = "durable"
    }
  }
  if (!valid(model.active)) {
    model.active = valid(model.previous)
      ? model.previous
      : valid(model.incoming)
        ? model.incoming
        : undefined
  }
  model.previous = undefined
  model.incoming = undefined
  model.artifactStages = []
  model.unreferencedArtifacts = model.unreferencedArtifacts.slice(-2)
}

const transaction = (
  model: Model,
  failAfter?: keyof ActivePairTransaction,
): ActivePairTransaction => {
  const step = async (
    name: keyof ActivePairTransaction,
    mutate: () => void,
  ): Promise<void> => {
    mutate()
    if (failAfter === name) throw new Error(`lost after ${name}`)
  }
  return {
    prepareGeneration: () =>
      step("prepareGeneration", () => {
        model.incoming = {
          id: "new",
          manifest: "missing",
          bytesValid: true,
        }
      }),
    writeManifestTemporary: () =>
      step("writeManifestTemporary", () => {
        model.incoming!.manifest = "temporary"
      }),
    publishManifest: () =>
      step("publishManifest", () => {
        model.incoming!.manifest = "durable"
      }),
    moveActiveToPrevious: () =>
      step("moveActiveToPrevious", () => {
        model.previous = model.active
        model.active = undefined
      }),
    promoteGeneration: () =>
      step("promoteGeneration", () => {
        model.active = model.incoming
        model.incoming = undefined
      }),
    cleanPrevious: () =>
      step("cleanPrevious", () => {
        model.previous = undefined
      }),
  }
}

describe("remote active-pair transaction recovery", () => {
  test("candidate preparation retains the proven predecessor until explicit commit", async () => {
    const model: Model = {
      active: { id: "old", manifest: "durable", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    }
    const operations = transaction(model)

    await prepareActivePairCandidate(operations)

    expect(model.active).toEqual({
      id: "new",
      manifest: "durable",
      bytesValid: true,
    })
    expect(model.previous).toEqual({
      id: "old",
      manifest: "durable",
      bytesValid: true,
    })
    await operations.cleanPrevious()
    expect(model.previous).toBeUndefined()
  })

  for (const boundary of [
    "prepareGeneration",
    "writeManifestTemporary",
    "publishManifest",
    "moveActiveToPrevious",
    "promoteGeneration",
    "cleanPrevious",
  ] as const) {
    test(`restart converges after loss at ${boundary}`, async () => {
      const model: Model = {
        active: { id: "old", manifest: "durable", bytesValid: true },
        artifactStages: ["bun.incoming", "daemon.incoming"],
        unreferencedArtifacts: ["one", "two", "three", "four"],
      }

      await expect(
        runActivePairTransaction(transaction(model, boundary)),
      ).rejects.toThrow(`lost after ${boundary}`)
      recover(model)
      await runActivePairTransaction(transaction(model))
      recover(model)

      expect(model.active).toEqual({
        id: "new",
        manifest: "durable",
        bytesValid: true,
      })
      expect(model.incoming).toBeUndefined()
      expect(model.previous).toBeUndefined()
      expect(model.artifactStages).toEqual([])
      expect(model.unreferencedArtifacts).toEqual(["three", "four"])
    })
  }

  test("a valid temporary manifest repairs a truncated active, while malformed state is discarded", () => {
    const repaired: Model = {
      active: { id: "old", manifest: "temporary", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    }
    recover(repaired)
    expect(repaired.active?.manifest).toBe("durable")

    const discarded: Model = {
      active: { id: "broken", manifest: "truncated", bytesValid: false },
      artifactStages: ["bun.incoming"],
      unreferencedArtifacts: [],
    }
    recover(discarded)
    expect(discarded.active).toBeUndefined()
    expect(discarded.artifactStages).toEqual([])
  })

  test("health commits the predecessor only after the candidate is proved", async () => {
    const events: string[] = []
    const operations = transaction({
      active: { id: "old", manifest: "durable", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    })
    await stageActivePairCandidate(operations)

    await expect(
      runHealthCheckedActivePairActivation({
        ...operations,
        markStartIntent: async () => { events.push("mark start") },
        startCandidate: async () => {
          events.push("start candidate")
          return "candidate-4242"
        },
        proveCandidate: async (receipt) => {
          expect(receipt).toBe("candidate-4242")
          events.push("prove candidate")
        },
        rollbackCandidate: async () => {
          events.push("rollback candidate")
        },
        cleanPrevious: async () => {
          events.push("clean previous")
          await operations.cleanPrevious()
        },
      }),
    ).resolves.toEqual({})
    expect(events).toEqual([
      "mark start",
      "start candidate",
      "prove candidate",
      "clean previous",
    ])
  })

  test("candidate health failure retains the candidate and predecessor", async () => {
    const primary = new Error("candidate health failed")
    const events: string[] = []
    const operations = transaction({
      active: { id: "old", manifest: "durable", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    })
    await stageActivePairCandidate(operations)

    const failure = await runHealthCheckedActivePairActivation({
      ...operations,
      markStartIntent: async () => { events.push("mark start") },
      startCandidate: async () => {
        events.push("start candidate")
        return "candidate-4242"
      },
      proveCandidate: async (receipt) => {
        expect(receipt).toBe("candidate-4242")
        events.push("prove candidate")
        throw primary
      },
      rollbackCandidate: async () => {
        events.push("rollback candidate")
      },
      cleanPrevious: async () => {
        events.push("clean previous")
      },
    }).catch((error) => error)

    expect(failure).toBe(primary)
    expect(events).toEqual([
      "mark start",
      "start candidate",
      "prove candidate",
    ])
  })

  test.each(["start", "prove"] as const)(
    "%s failure keeps the start fence and reports the primary failure",
    async (failureAt) => {
      const primary = new Error(`${failureAt} failed`)
      const events: string[] = []
      const operations = transaction({
        active: { id: "old", manifest: "durable", bytesValid: true },
        artifactStages: [],
        unreferencedArtifacts: [],
      })
      await stageActivePairCandidate(operations)

      const failure = await runHealthCheckedActivePairActivation({
        ...operations,
        markStartIntent: async () => { events.push("mark start") },
        startCandidate: async () => {
          events.push("start candidate")
          if (failureAt === "start") throw primary
          return "candidate-4242"
        },
        proveCandidate: async (receipt) => {
          expect(receipt).toBe("candidate-4242")
          events.push("prove candidate")
          if (failureAt === "prove") throw primary
        },
        rollbackCandidate: async () => {
          events.push("rollback candidate")
        },
        cleanPrevious: async () => {
          events.push("clean previous")
        },
      }).catch((error) => error)

      expect(failure).toBe(primary)
      expect(events).toEqual([
        "mark start",
        "start candidate",
        ...(failureAt === "prove" ? ["prove candidate"] : []),
      ])
    },
  )

  test("an ambiguous start-intent response cannot start or roll back", async () => {
    const primary = new Error("lost after intent publication")
    const events: string[] = []
    const operations = transaction({
      active: { id: "old", manifest: "durable", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    })
    await stageActivePairCandidate(operations)
    await expect(runHealthCheckedActivePairActivation({
      ...operations,
      markStartIntent: async () => {
        events.push("mark start")
        throw primary
      },
      startCandidate: async () => {
        events.push("start candidate")
      },
      proveCandidate: async () => {},
      rollbackCandidate: async () => {
        events.push("rollback candidate")
      },
      cleanPrevious: async () => {},
    })).rejects.toBe(primary)
    expect(events).toEqual(["mark start"])
  })

  test.each([
    ["move", "moveActiveToPrevious"],
    ["promote", "promoteGeneration"],
  ] as const)(
    "a lost response after %s enters rollback before reporting the boundary failure",
    async (_label, boundary) => {
      const model: Model = {
        active: { id: "old", manifest: "durable", bytesValid: true },
        artifactStages: [],
        unreferencedArtifacts: [],
      }
      const events: string[] = []
      const operations = transaction(model, boundary)
      await stageActivePairCandidate(operations)

      const failure = await runHealthCheckedActivePairActivation({
        ...operations,
        markStartIntent: async () => { events.push("mark start") },
        startCandidate: async () => {
          events.push("start candidate")
          return "candidate-4242"
        },
        proveCandidate: async () => {
          events.push("prove candidate")
        },
        rollbackCandidate: async (failure) => {
          expect(failure).toEqual({
            phase: "activation",
            cause: new Error(`lost after ${boundary}`),
          })
          events.push("rollback candidate")
          model.active = model.previous
          model.previous = undefined
          model.incoming = undefined
        },
        cleanPrevious: async () => {
          events.push("clean previous")
        },
      }).catch((error) => error)

      expect(failure).toEqual(new Error(`lost after ${boundary}`))
      expect(events).toEqual(["rollback candidate"])
      expect(model).toMatchObject({
        active: { id: "old", manifest: "durable", bytesValid: true },
        incoming: undefined,
        previous: undefined,
      })
    },
  )

  test("cleanup failure is maintenance after exact candidate health", async () => {
    const maintenanceFailure = new Error("cleanup response lost")
    const events: string[] = []
    const operations = transaction({
      active: { id: "old", manifest: "durable", bytesValid: true },
      artifactStages: [],
      unreferencedArtifacts: [],
    })
    await stageActivePairCandidate(operations)

    await expect(
      runHealthCheckedActivePairActivation({
        ...operations,
        markStartIntent: async () => { events.push("mark start") },
        startCandidate: async () => {
          events.push("start candidate")
          return "candidate-4242"
        },
        proveCandidate: async (receipt) => {
          expect(receipt).toBe("candidate-4242")
          events.push("prove candidate")
        },
        rollbackCandidate: async () => {
          events.push("rollback candidate")
        },
        cleanPrevious: async () => {
          events.push("clean previous")
          throw maintenanceFailure
        },
      }),
    ).resolves.toEqual({ maintenanceFailure })
    expect(events).toEqual([
      "mark start",
      "start candidate",
      "prove candidate",
      "clean previous",
    ])
  })
})
