import { expect, test } from "bun:test";

import {
  lockedBoard,
  RESOURCES_REGION,
} from "../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { exportBoard } from "./export";

test("leases are read for an export only when the board shows Resources", async () => {
  const data = fixture();
  const home = data.tendies.find((one) => one.parent === null)!;
  const readsFor = async (shown: typeof data): Promise<number> => {
    let reads = 0;
    const answer = await exportBoard(
      fakeWorld(FIXTURE_NOW).world,
      "/exports",
      shown,
      () => null,
      async () => null,
      async () => {
        reads += 1;
        return [];
      },
      home.id,
      "html",
      { kind: "some", elements: ["nothing by this name"] },
      new AbortController().signal,
    );
    expect(answer.kind).toBe("refused");
    return reads;
  };
  const showing = {
    ...data,
    tendies: data.tendies.map((one) =>
      one === home
        ? {
            ...one,
            board: lockedBoard({
              id: "board.home",
              regions: [RESOURCES_REGION],
            }),
          }
        : one,
    ),
  };
  expect([await readsFor(data), await readsFor(showing)]).toEqual([0, 1]);
});
