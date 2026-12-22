import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import { done, refusal, refused } from "../../../../packages/tend/src/answers";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Offered } from "../../../../packages/tend/src/offer";
import { toolkitOffers } from "./toolkits";

const FERN = TendyId.spelled("t-fern");
const SHED = ToolkitId.spelled("shed");

const CLEAR: Offered = {
  question: "Clear the shelf?",
  yes: {
    label: "Clear it",
    consequence: "The shelf is cleared.",
    call: { tool: "shed.clear", input: { shelf: "top" } },
  },
  no: {
    label: "Leave it",
    consequence: "The shelf stays.",
    call: { tool: "shed.leave", input: { shelf: "top" } },
  },
};

type Pressed = {
  readonly garden: TendyId;
  readonly toolkit: ToolkitId;
  readonly call: string;
  readonly input: Json;
};

const bench = (answer: Answer) => {
  const pressed: Pressed[] = [];
  const changed: TendyId[] = [];
  const offers = toolkitOffers({
    pick: async (garden, toolkit, call) => {
      pressed.push({ garden, toolkit, call: call.tool, input: call.input });
      return answer;
    },
    alive: (tendy) => tendy === FERN,
    changed: async (tendy) => {
      changed.push(tendy);
    },
  });
  const questions = async (): Promise<readonly string[]> =>
    (await offers.source(FERN)).map((one) => one.question);
  return { offers, pressed, changed, questions };
};

describe("choices a toolkit offers the person", () => {
  test("are shown in the Tendy's name once, however often the same choices are offered again", async () => {
    const b = bench(done("cleared", true));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    await b.offers.offer(SHED, FERN, [CLEAR]);
    expect([await b.questions(), b.changed]).toEqual([
      [CLEAR.question],
      [FERN],
    ]);
  });

  test("run the picked option's tool as the person in that Tendy's garden, and are gone once it is done", async () => {
    const b = bench(done("cleared", true));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    const [choice] = await b.offers.source(FERN);
    const answer = await choice!.decide(true, [], "");
    expect([answer, b.pressed, await b.questions()]).toEqual([
      { kind: "decided", said: [] },
      [
        {
          garden: FERN,
          toolkit: SHED,
          call: "shed.clear",
          input: { shelf: "top" },
        },
      ],
      [],
    ]);
  });

  test("the other option runs its own tool and is gone", async () => {
    const b = bench(done("left", true));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    const [choice] = await b.offers.source(FERN);
    await choice!.decide(false, [], "");
    expect([b.pressed, await b.questions()]).toEqual([
      [
        {
          garden: FERN,
          toolkit: SHED,
          call: "shed.leave",
          input: { shelf: "top" },
        },
      ],
      [],
    ]);
  });

  test("a refused tool keeps the choice for the person to answer again", async () => {
    const b = bench(refused("invalid", "the shelf is locked"));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    const [choice] = await b.offers.source(FERN);
    const answer = await choice!.decide(true, [], "");
    expect([answer, await b.questions()]).toEqual([
      { kind: "refused", refusal: refusal("invalid", "the shelf is locked") },
      [CLEAR.question],
    ]);
  });

  test("offering none takes the toolkit's choices away", async () => {
    const b = bench(done("cleared", true));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    await b.offers.offer(SHED, FERN, []);
    expect([await b.questions(), b.changed]).toEqual([[], [FERN, FERN]]);
  });

  test("a choice of a Tendy that ended is dropped without running anything", async () => {
    const b = bench(done("cleared", true));
    const ENDED = TendyId.spelled("t-gone");
    await b.offers.offer(SHED, ENDED, [CLEAR]);
    const [choice] = await b.offers.source(ENDED);
    const answer = await choice!.decide(false, [], "");
    expect([answer, b.pressed, b.offers.offered(SHED, ENDED)]).toEqual([
      { kind: "decided", said: [] },
      [],
      [],
    ]);
  });

  test("are what the toolkit reads back as offered, and nothing tells the Tendy's agent of them", async () => {
    const b = bench(done("cleared", true));
    await b.offers.offer(SHED, FERN, [CLEAR]);
    expect([
      b.offers.offered(SHED, FERN),
      (await b.offers.source(FERN)).map((one) => one.tells),
    ]).toEqual([[CLEAR], [false]]);
  });
});
