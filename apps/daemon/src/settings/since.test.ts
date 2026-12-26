import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type MovedSetting,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { toldSince } from "./since";

const SHED = TendyId.spelled("t-shed");
const FERN = { tendy: TendyId.spelled("t-fern"), name: "Fern" };
const SAFETY: MovedSetting = {
  id: "gate.safety",
  label: "Safety",
  critical: true,
  was: "reviews each call",
  becomes: "lets every call through",
};
const ENDED = done("ended", "t-fern");
const moved = [{ garden: SHED, called: "Shed", changes: [SAFETY] }];

describe("a garden that ended, and another that goes by other settings since", () => {
  test("is told there, and the end is done", async () => {
    const shown: unknown[] = [];
    const answer = await toldSince(ENDED, FERN, moved, async (garden, look) => {
      shown.push([garden, look.context]);
      return done("shown", garden);
    });
    expect(answer).toEqual(ENDED);
    expect(shown).toEqual([
      [SHED, expect.stringContaining("Safety (critical): reviews each call")],
    ]);
  });

  test.each([
    ["is refused", async () => refused("invalid", "no room")],
    [
      "fails",
      async () => {
        throw new Error("the disk is full");
      },
    ],
  ])(
    "where the notice %s, the end is still done and says what changed itself",
    async (_how, show) => {
      const answer = await toldSince(ENDED, FERN, moved, show);
      expect(answer).toMatchObject({
        kind: "done",
        done: {
          ended: "t-fern",
          left: expect.stringContaining(
            "Shed runs under other settings since Fern ended.",
          ),
        },
      });
      expect(JSON.stringify(answer)).toContain("lets every call through");
    },
  );

  test("an end that is refused tells nobody anything", async () => {
    const no = refused("denied", "not yours to end");
    const shown: unknown[] = [];
    expect(
      await toldSince(no, FERN, moved, async (garden) => {
        shown.push(garden);
        return done("shown", garden);
      }),
    ).toEqual(no);
    expect(shown).toEqual([]);
  });
});
