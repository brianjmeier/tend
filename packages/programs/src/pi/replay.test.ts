import { describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";
import { resolve } from "node:path";

import { realWorld } from "../../../world/src/real";
import { fakeWorld, FAKE_START } from "../../../world/src/fake";
import { readRustRecording } from "../../fixtures/rust-recording";
import { checkTranslation } from "../contract";
import { difference, replay, type Difference, type Recording } from "../record";
import type { ProgramEvent } from "../index";
import { PI, pi } from "./index";

const RECORDED = resolve(import.meta.dir, "../../fixtures/pi");

const UNRECORDED: readonly ProgramEvent["kind"][] = [
  "tool-input",
  "tool-output",
];

const DIFFERENCES: readonly Difference[] = (
  ["approval-allow", "approval-deny", "steer"] as const
).map((scenario) =>
  difference(
    PI,
    scenario,
    "each tool's arguments and its output, so far and whole",
    "the recording's events were written by the adapter before it read them from Pi's tool frames, which carry them",
  ),
);

const recordedOf = (
  recording: Recording,
  events: readonly ProgramEvent[],
): readonly ProgramEvent[] =>
  DIFFERENCES.some((accepted) => accepted.scenario === recording.scenario)
    ? events.filter((event) => !UNRECORDED.includes(event.kind))
    : events;

const world = realWorld();

const recordings = async (): Promise<readonly Recording[]> => {
  const files = await world.files.list(RECORDED);
  return Promise.all(
    files.map(async (file) => {
      const read = readRustRecording(await world.files.read(file));
      if (read.kind !== "read")
        throw new Error(`${file}: ${JSON.stringify(read)}`);
      return read.recording;
    }),
  );
};

const program = pi(fakeWorld(FAKE_START).world, {
  name: PI,
  api: async () => null,
  executable: "/opt/pi/bin/pi",
  homes: "/homes",
  spent: NO_SIGNS,
});

describe("Pi's recorded runs", () => {
  test("every recorded scenario of Pi 1.4.0 replays into its expected events, each message read on its own", async () => {
    const recorded = await recordings();
    expect(recorded.map((recording) => recording.scenario).sort()).toEqual([
      "approval-allow",
      "approval-deny",
      "fork",
      "resume",
      "steer",
      "stop-mid-turn",
    ]);
    for (const recording of recorded) {
      expect(recording.program).toBe(PI);
      expect([
        recording.scenario,
        recordedOf(recording, replay(program, recording)),
      ]).toEqual([recording.scenario, recording.events]);
      checkTranslation(program, recording);
    }
    expect(DIFFERENCES.map((accepted) => accepted.scenario)).toEqual(
      recorded
        .filter((recording) =>
          replay(program, recording).some((event) =>
            UNRECORDED.includes(event.kind),
          ),
        )
        .map((recording) => recording.scenario)
        .sort(),
    );
  });
});
