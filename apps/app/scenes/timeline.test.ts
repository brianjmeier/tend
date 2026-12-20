import { describe, expect, test } from "bun:test";

import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/fake";
import { played, type Stage, type Step } from "./timeline";

const NO_STAGE: Stage = {
  show: () => {},
  tell: () => {},
  press: () => {},
  bring: () => {},
};

const stepsInto = (heard: string[]): readonly Step[] => [
  { at: 100, play: () => void heard.push("first") },
  { at: 900, play: () => void heard.push("second") },
];

describe("a scene's timeline", () => {
  test("each step plays at its time and not before", () => {
    const heard: string[] = [];
    const clock = manualClock(FIXTURE_NOW);
    played(stepsInto(heard), NO_STAGE, clock, false);
    clock.advance(99);
    const early = [...heard];
    clock.advance(1);
    const atFirst = [...heard];
    clock.advance(800);
    expect([early, atFirst, heard]).toEqual([
      [],
      ["first"],
      ["first", "second"],
    ]);
  });

  test("hurrying plays every step left at once, and none of them twice", () => {
    const heard: string[] = [];
    const clock = manualClock(FIXTURE_NOW);
    const playing = played(stepsInto(heard), NO_STAGE, clock, false);
    clock.advance(100);
    playing.hurried();
    clock.advance(1000);
    playing.hurried();
    expect(heard).toEqual(["first", "second"]);
  });

  test("under reduced motion every step plays at once, before any time passes", () => {
    const heard: string[] = [];
    const clock = manualClock(FIXTURE_NOW);
    played(stepsInto(heard), NO_STAGE, clock, true);
    const now = [...heard];
    clock.advance(1000);
    expect([now, heard]).toEqual([
      ["first", "second"],
      ["first", "second"],
    ]);
  });
});
