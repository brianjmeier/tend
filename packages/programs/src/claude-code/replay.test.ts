import { describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";
import { resolve } from "node:path";

import { FileError } from "../../../world/src/index";
import { realWorld } from "../../../world/src/real";
import { checkTranslation } from "../contract";
import { readRecording, replay, type Scenario } from "../record";
import { CLAUDE_CODE, claudeCode } from "./index";

const RECORDED = resolve(import.meta.dir, "../../fixtures/claude-code");

const NOT_RECORDED =
  "not in fixtures/claude-code: record-lane.ts keeps a recording only on a clean setup signed in to a Claude subscription, and none was";

const SCENARIOS: readonly Scenario[] = [
  "approval-allow",
  "approval-deny",
  "fork",
  "resume",
  "steer",
  "stop-mid-turn",
  "tools-changed",
  "subagent",
  "compaction",
  "steer-two",
  "stop-queued",
  "slash-command",
  "overtaken",
  "overtaken-late",
  "scheduled",
  "scheduled-refused",
];

const world = realWorld();

const held = async (): Promise<readonly string[]> => {
  try {
    return await world.files.list(RECORDED);
  } catch (error) {
    if (error instanceof FileError) return [];
    throw error;
  }
};

const files = await held();

const fileFor = (scenario: Scenario): string | null => {
  const name = `/${scenario.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())}.json`;
  return files.find((file) => file.endsWith(name)) ?? null;
};

const program = claudeCode(world, {
  name: CLAUDE_CODE,
  executable: "/opt/claude/bin/claude",
  homes: "/homes",
  spent: NO_SIGNS,
});

describe("Claude Code's recorded runs", () => {
  for (const scenario of SCENARIOS) {
    const file = fileFor(scenario);
    if (file === null) {
      test.todo(`${scenario}: ${NOT_RECORDED}`, () => {
        throw new Error(NOT_RECORDED);
      });
    } else {
      test(`${scenario} replays into the events its run reported`, async () => {
        const read = readRecording(await world.files.read(file));
        if (read.kind !== "read")
          throw new Error(`${file}: ${JSON.stringify(read)}`);
        expect(read.recording.program).toBe(CLAUDE_CODE);
        expect(read.recording.scenario).toBe(scenario);
        expect(replay(program, read.recording)).toEqual(read.recording.events);
        checkTranslation(program, read.recording);
      });
    }
  }
});
