import { describe, expect, test } from "bun:test"

import type { PersistentRemoteDaemonObservation } from "./persistent-remote-daemon-adoption"
import {
  moveRemoteUserServiceUnit,
  unitLadderPath,
  type RemoteUserServiceUnitMovePort,
} from "./remote-user-service-upgrade"
import { unitRungNamed, type UnitRungName } from "./remote-user-service"
import { decodeArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"

const observation = (
  overrides: Partial<PersistentRemoteDaemonObservation> = {},
): PersistentRemoteDaemonObservation => ({
  mainPid: "4242",
  activeIdentity: {
    runtimeDigest: "a".repeat(64),
    runtimeBytes: 123,
    bundleDigest: "b".repeat(64),
    bundleBytes: 456,
  },
  health: {
    buildId: "0.0.1-alpha.59",
    generation: decodeArtifactGeneration("c".repeat(64))!,
  },
  ...overrides,
})

/** One devbox: the unit on disk, the argv the standing process launched
 *  with, and the pid systemd hands the next start. */
const devbox = (input: {
  readonly installed: UnitRungName
  readonly launchedBy: UnitRungName
  readonly buildId?: string
  readonly restartedBuild?: Partial<PersistentRemoteDaemonObservation>
}) => {
  const calls: string[] = []
  let unit = input.installed
  let launchedBy = input.launchedBy
  let pid = 4242
  const standing = () =>
    observation({
      mainPid: String(pid),
      health: { ...observation().health, buildId: input.buildId ?? "0.0.1-alpha.59" },
    })
  const launches = (rung: UnitRungName) => unitRungNamed(rung).launch
  const port: RemoteUserServiceUnitMovePort = {
    identifyInstalled: async () => {
      calls.push("identify")
      return unit
    },
    observeStanding: async (installed, launched) => {
      calls.push(`observe-standing ${installed} launched-by ${launched}`)
      if (installed !== unit || launches(launched) !== launches(launchedBy)) {
        throw new Error("receipt refused")
      }
      return standing()
    },
    proveMacClientClosed: async () => {
      calls.push("prove-mac-closed")
    },
    publishAndReload: async (from, to) => {
      calls.push(`publish ${from} -> ${to}`)
      if (from !== unit) throw new Error("predecessor bytes refused")
      unit = to
    },
    restart: async () => {
      calls.push("restart")
      launchedBy = unit
      pid += 1
    },
    observeMoved: async (rung) => {
      calls.push(`observe ${rung}`)
      if (rung !== unit || launches(rung) !== launches(launchedBy)) {
        throw new Error("receipt refused")
      }
      return standing()
    },
    awaitRestarted: async (rung, previousPid) => {
      calls.push(`await-restarted ${rung} after ${previousPid}`)
      return { ...standing(), ...input.restartedBuild }
    },
  }
  return { calls, port, state: () => ({ unit, launchedBy, pid }) }
}

describe("unit ladder path", () => {
  test("walks up and down one rung at a time", () => {
    expect(unitLadderPath("before-oom-containment-v1", "current")).toEqual([
      "before-station-rename-v1",
      "current",
    ])
    expect(unitLadderPath("current", "before-oom-containment-v1")).toEqual([
      "before-station-rename-v1",
      "before-oom-containment-v1",
    ])
    expect(unitLadderPath("current", "current")).toEqual([])
  })
})

describe("moving a devbox's unit along the ladder", () => {
  test("an argv change restarts the daemon and proves a new process of the same build", async () => {
    const box = devbox({ installed: "before-station-rename-v1", launchedBy: "before-station-rename-v1" })

    const moved = await moveRemoteUserServiceUnit(box.port, "current")

    expect(moved.mainPid).toBe("4243")
    expect(box.state()).toEqual({ unit: "current", launchedBy: "current", pid: 4243 })
    expect(box.calls).toEqual([
      "identify",
      "observe-standing before-station-rename-v1 launched-by before-station-rename-v1",
      "prove-mac-closed",
      "publish before-station-rename-v1 -> before-station-rename-v1",
      "observe before-station-rename-v1",
      "publish before-station-rename-v1 -> current",
      "restart",
      "await-restarted current after 4242",
    ])
  })

  test("argv-identical rungs keep the standing process", async () => {
    const box = devbox({ installed: "before-oom-containment-v1", launchedBy: "before-oom-containment-v1" })

    await moveRemoteUserServiceUnit(box.port, "before-station-rename-v1")

    expect(box.state()).toEqual({ unit: "before-station-rename-v1", launchedBy: "before-oom-containment-v1", pid: 4242 })
    expect(box.calls).not.toContain("restart")
  })

  test("the oldest unit walks every rung and restarts once", async () => {
    const box = devbox({ installed: "before-oom-containment-v1", launchedBy: "before-oom-containment-v1" })

    await moveRemoteUserServiceUnit(box.port, "current")

    expect(box.state()).toEqual({ unit: "current", launchedBy: "current", pid: 4243 })
    expect(box.calls.filter((call) => call.startsWith("publish"))).toEqual([
      "publish before-oom-containment-v1 -> before-oom-containment-v1",
      "publish before-oom-containment-v1 -> before-station-rename-v1",
      "publish before-station-rename-v1 -> current",
    ])
    expect(box.calls.filter((call) => call === "restart")).toHaveLength(1)
  })

  test("the reverse move restores the older unit the same way", async () => {
    const box = devbox({ installed: "current", launchedBy: "current" })

    await moveRemoteUserServiceUnit(box.port, "before-station-rename-v1")

    expect(box.state()).toEqual({ unit: "before-station-rename-v1", launchedBy: "before-station-rename-v1", pid: 4243 })
    expect(box.calls).toContain("publish current -> before-station-rename-v1")
    expect(box.calls).toContain("restart")
  })

  test("a move cut off after publication finishes with a restart", async () => {
    const box = devbox({ installed: "current", launchedBy: "before-station-rename-v1" })

    await moveRemoteUserServiceUnit(box.port, "current")

    expect(box.state()).toEqual({ unit: "current", launchedBy: "current", pid: 4243 })
    expect(box.calls).toEqual([
      "identify",
      "observe-standing current launched-by current",
      "observe-standing current launched-by before-oom-containment-v1",
      "prove-mac-closed",
      "publish current -> current",
      "restart",
      "await-restarted current after 4242",
    ])
  })

  test.each(["0.0.1-alpha.57", "0.1.96"])("a build older than the target's launch floor (%s) is refused before anything moves", async (buildId) => {
    const box = devbox({
      installed: "before-station-rename-v1",
      launchedBy: "before-station-rename-v1",
      buildId,
    })

    await expect(moveRemoteUserServiceUnit(box.port, "current")).rejects.toThrow(
      `The standing build ${buildId} is older than 0.0.1-alpha.59, the oldest build that accepts the current unit's launch; the unit stays before-station-rename-v1.`,
    )
    expect(box.calls).not.toContain("prove-mac-closed")
    expect(box.state().unit).toBe("before-station-rename-v1")
  })

  test("a restart that brings back another build is refused", async () => {
    const box = devbox({
      installed: "before-station-rename-v1",
      launchedBy: "before-station-rename-v1",
      restartedBuild: { health: { ...observation().health, buildId: "0.0.1-alpha.60" } },
    })

    await expect(moveRemoteUserServiceUnit(box.port, "current")).rejects.toThrow(
      "not the build that stood before it",
    )
  })

  test("a standing daemon no rung's argv proves is refused before the Mac boundary", async () => {
    const box = devbox({ installed: "current", launchedBy: "current" })
    const refusing: RemoteUserServiceUnitMovePort = {
      ...box.port,
      observeStanding: async () => {
        throw new Error("receipt refused")
      },
    }

    await expect(moveRemoteUserServiceUnit(refusing, "current")).rejects.toThrow(
      "The daemon standing under the current unit was refused.",
    )
    expect(box.calls).toEqual(["identify"])
  })
})
