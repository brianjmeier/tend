import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { WALKTHROUGH_SCENARIOS } from "./walkthroughs";

test("repeat replays each saved answer, fails on any miss and rejects mixed prompts", () => {
  const scenario = WALKTHROUGH_SCENARIOS.find((s) => !s.expectNote)!;
  const dir = mkdtempSync(join(tmpdir(), "walkthrough-replay-"));
  const save = (round: number, chatReply: string, guidance = "first") =>
    writeFileSync(
      join(dir, `run-${round}.${scenario.id}.candidate.json`),
      JSON.stringify({
        variant: "candidate",
        model: "example",
        readerModel: "reader",
        config: "full",
        guidance,
        record: {
          scenario,
          attempts: [],
          finalBoardText: "",
          chatReply,
          openedSkill: false,
          calledKit: false,
        },
      }),
    );
  const replay = () =>
    Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "run.ts"),
        "--candidate",
        "--id",
        scenario.id,
        "--repeat",
        "2",
        "--replay",
        dir,
        "--model",
        "example",
        "--reader",
        "reader",
      ],
      { env: { PATH: dir } },
    );
  try {
    save(1, scenario.expectedReply!);
    save(2, "wrong");
    const missed = replay();
    expect(missed.exitCode).toBe(1);
    expect(missed.stdout.toString()).toContain(
      "Missed at least once: " + scenario.id,
    );
    save(2, scenario.expectedReply!);
    expect(replay().exitCode).toBe(0);
    save(2, scenario.expectedReply!, "another prompt");
    const mixed = replay();
    expect(mixed.exitCode).not.toBe(0);
    expect(mixed.stderr.toString()).toContain("Different saved guidance");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
