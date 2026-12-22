import { titled, done, stampOf, type Answer, type Tend } from "tend";

import { byWords, type Hold, type Names } from "./blocks";
import { client } from "../github/client";
import { pullHead } from "../github/pulls";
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

const TITLE_WITHIN_MS = 15_000;

// The card is raised even when GitHub does not answer, as nothing else tells the person that work waits for them.
const calledBy = async (tend: Tend, ref: PrRef): Promise<string> => {
  const read = await client(tend).within(TITLE_WITHIN_MS, (bounded) =>
    pullHead(bounded, ref, ref.number),
  );
  return read.kind === "read" && read.value !== null
    ? titled(read.value.title, named(ref))
    : `a pull request whose title GitHub did not give (${named(ref)})`;
};

// A hold on the person is one card in their garden, where they look, whose Done lifts it; it outlives the Tendy that set it.
export const askHold = async (
  tend: Tend,
  ref: PrRef,
  hold: Hold,
  names: Names,
): Promise<Answer> => {
  if (openCards(tend, ref, hold).length > 0) return done("asked", "already");
  const pull = await calledBy(tend, ref);
  return tend.gardenTrouble({
    key: holdKey(ref, hold),
    holdsUp: `${pull}, which waits for you: ${hold.what}`,
    context: `This holds ${pull} as a draft and out of the merge queue until you say it is done.`,
    questions: [
      {
        question: `Is this done: ${hold.what}?`,
        options: [
          {
            label: DONE,
            consequence: "The pull request stops waiting for you.",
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
