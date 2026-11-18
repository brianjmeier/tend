import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { realWorld } from "../../../world/src/real"
import { fakeWorld, FAKE_START } from "../../../world/src/fake"
import { readRustRecording } from "../../fixtures/rust-recording"
import { checkTranslation } from "../contract"
import { replay, type Difference, type Recording } from "../record"
import { PI, pi } from "./index"

const RECORDED = resolve(import.meta.dir, "../../fixtures/pi")

const DIFFERENCES: readonly Difference[] = []

const world = realWorld()

const recordings = async (): Promise<readonly Recording[]> => {
  const files = await world.files.list(RECORDED)
  return Promise.all(files.map(async (file) => {
    const read = readRustRecording(await world.files.read(file))
    if (read.kind !== "read") throw new Error(`${file}: ${JSON.stringify(read)}`)
    return read.recording
  }))
}

const program = pi(fakeWorld(FAKE_START).world, { name: PI, executable: "/opt/pi/bin/pi", homes: "/homes", passes: [] })

describe("Pi's recorded runs", () => {
  test("every recorded scenario of Pi 1.4.0 replays into its expected events, each message read on its own", async () => {
    const recorded = await recordings()
    expect(recorded.map((recording) => recording.scenario).sort()).toEqual(["approval-allow", "approval-deny", "fork", "resume", "steer", "stop-mid-turn"])
    for (const recording of recorded) {
      expect(recording.program).toBe(PI)
      expect([recording.scenario, replay(program, recording)]).toEqual([recording.scenario, recording.events])
      checkTranslation(program, recording)
    }
    expect(DIFFERENCES).toEqual([])
  })
})
