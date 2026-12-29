import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { FAKE_START, fakeWorld } from "../../../world/src/fake";
import { realWorld } from "../../../world/src/real";
import { checkTranslation } from "../contract";
import { readRecording, replay } from "../record";
import { NO_SIGNS } from "../spent";
import { CLAUDE_CODE, claudeCode } from "./index";

const directory = resolve(import.meta.dir, "../../fixtures/claude-code");
const { files } = realWorld();
const recordings = new Set(
  [
    "steerTwo",
    "stopQueued",
    "slashCommand",
    "overtaken",
    "overtakenLate",
    "scheduled",
    "scheduledRefused",
  ].map((name) => `${directory}/${name}.json`),
);
for (const path of await files.list(directory))
  if (path.endsWith(".json")) recordings.add(path);

describe("Claude Code's recorded runs", () => {
  for (const path of recordings) {
    test(`${path.slice(directory.length + 1)} replays into the events its run reported`, async () => {
      const read = readRecording(await files.read(path));
      if (read.kind !== "read")
        throw new Error(`${path}: ${JSON.stringify(read)}`);
      const { recording } = read;
      expect(recording.program).toBe(CLAUDE_CODE);
      const name = recording.scenario.replace(/-(\w)/g, (_, letter: string) =>
        letter.toUpperCase(),
      );
      expect(path).toBe(`${directory}/${name}.json`);
      const program = claudeCode(fakeWorld(FAKE_START).world, {
        name: CLAUDE_CODE,
        executable: "/opt/claude/bin/claude",
        homes: "/homes",
        spent: NO_SIGNS,
      });
      expect(replay(program, recording)).toEqual(recording.events);
      checkTranslation(program, recording);
    });
  }
});
