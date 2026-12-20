import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { realWorld } from "../../world/src/real";
import { readRustRecording } from "./rust-recording";

const world = realWorld();

const STOPPED = resolve(import.meta.dir, "pi/stopMidTurn.json");

describe("a recording the Rust recorder wrote", () => {
  test("reads into the program, its scenario in this tree's spelling, its lanes and its events", async () => {
    const read = readRustRecording(await world.files.read(STOPPED));
    if (read.kind !== "read") throw new Error(JSON.stringify(read));
    expect([
      read.recording.program,
      read.recording.version,
      read.recording.scenario,
    ]).toEqual(["pi", "1.4.0", "stop-mid-turn"]);
    expect(read.recording.traffic[0]?.kind).toBe("sent");
    expect(read.recording.events).toEqual([
      { kind: "turn-started" },
      { kind: "usage", inputTokens: 0, outputTokens: 0 },
      { kind: "turn-ended" },
    ]);
  });

  test("is refused as edited when what it holds is not what was recorded, and as malformed when it is not JSON", async () => {
    const text = new TextDecoder().decode(await world.files.read(STOPPED));
    const edited = readRustRecording(
      new TextEncoder().encode(
        text.replace("Count from one to forty", "Count from one to fifty"),
      ),
    );
    expect(edited.kind).toBe("edited");
    expect(readRustRecording(new TextEncoder().encode("{")).kind).toBe(
      "malformed",
    );
  });
});
