import { done, stampOf, type Answer, type Tend } from "tend";

import { byWords, isHold, type Hold, type Names } from "./blocks";
import type { PrRef } from "./reads";
import { named } from "./send";

const DAY_MS = 24 * 60 * 60_000;

export const holdKey = (ref: PrRef, hold: Hold): string =>
  `hold:${ref.owner}/${ref.repo}#${ref.number}:${hold.what}`;

export const DONE = "Done";

const openCards = (tend: Tend, ref: PrRef, hold: Hold) => {
  const read = tend.asksOpen();
  const key = holdKey(ref, hold);
  return read.kind === "asks" ? read.asks.filter((one) => one.key === key) : [];
};

// A hold on the person is one card in their garden, where they look, whose Done lifts it; it outlives the Tendy that set it.
export const askHold = async (
  tend: Tend,
  ref: PrRef,
  hold: Hold,
  names: Names,
): Promise<Answer> => {
  if (openCards(tend, ref, hold).length > 0) return done("asked", "already");
  return tend.gardenTrouble({
    key: holdKey(ref, hold),
    holdsUp: `${named(ref)}, which waits for you: ${hold.what}`,
    context: `${named(ref)} stays a draft and out of the merge queue until you say this is done.`,
    questions: [
      {
        question: `Is this done: ${hold.what}?`,
        options: [
          {
            label: DONE,
            consequence: `${named(ref)} stops waiting for you.`,
            lean: true,
            whole: null,
            call: {
              tool: "pr.unblock",
              input: { ...ref, by: byWords(hold, names) },
            },
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "nothing" },
    answerBy: stampOf(tend.world.clock.now() + DAY_MS),
  });
};

export const LIFTED_ELSEWHERE = "the hold was lifted without this card";

// However a hold is lifted, its card goes with it, so the person is never asked about a hold that is gone.
export const closeHold = async (
  tend: Tend,
  ref: PrRef,
  hold: Hold,
): Promise<void> => {
  for (const one of openCards(tend, ref, hold))
    await (tend.caller.kind === "person"
      ? tend.withdraw(one.ask, LIFTED_ELSEWHERE)
      : tend.close(one.ask, LIFTED_ELSEWHERE, null));
};

export { isHold };
