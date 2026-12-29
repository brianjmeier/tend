import {
  done,
  isRecord,
  PublishedName,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import type { Garden } from "tend/testing";

import review from "./index";

export const pressAsReviewer = (
  g: Garden,
  from: Toolkit,
  by: TendyId,
  call: { readonly tool: string; readonly input: Json },
): Promise<Answer> => {
  const chip = { words: "Review", tone: "plain" } as const;
  const card = 'root = Title("Review")';
  const url = "https://example.test/changes/1";
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...from,
      words: [
        {
          name: PublishedName.spelled("change"),
          pattern: /change-1/g,
          follows: null,
          nextInput: null,
          read: async () => ({ chip, card, url }),
          detail: async () => ({
            provider: "Changes",
            reference: "change-1",
            title: "Review",
            subtitle: "",
            status: chip,
            card,
            url,
            revision: "1",
            actions: [
              {
                label: "Review",
                confirm: "Review?",
                prompt: null,
                call,
                then: [],
                by,
              },
            ],
          }),
        },
      ],
    },
  });
  return g.pressWord(g.home, "change-1", "Review", null);
};

type Assigns = typeof review.tools.assign.call;

/** Review whose assign is done another way. */
export const assigningWith = (assigns: Assigns): typeof review =>
  ({
    ...review,
    tools: {
      ...review.tools,
      assign: { ...review.tools.assign, call: assigns },
    },
  }) as typeof review;

/** Review on a machine so slow that Tend cuts each assign while the Reviewer's checkout moves. */
export const CUT_WHILE_MOVING = assigningWith((tend, input) =>
  review.tools.assign.call(
    {
      ...tend,
      moveReading: () =>
        new Promise((go) => {
          tend.signal.addEventListener("abort", () =>
            go(refused("gone", "the call ended")),
          );
        }),
    },
    input,
  ),
);

const closedOnceKept = (store: Tend["store"]): Tend["store"] => {
  const seen = { kept: false };
  return {
    ...store,
    transact: async (change) => {
      if (seen.kept) return { kind: "closed" };
      seen.kept = true;
      return store.transact(change);
    },
  };
};

/** Review as versions before letters were kept left a next round: kept and answered for, while its Reviewer no longer stands by and got no letter. */
export const LEFT_UNTOLD = assigningWith(async (tend, input) => {
  await review.tools.assign.call(
    {
      ...tend,
      store: closedOnceKept(tend.store),
      moveReading: async () => refused("gone", "the call ended"),
    },
    input,
  );
  await tend.store.remove(`letter/${input.key}`);
  const kept = await tend.store.get(`assigned/${input.key}`);
  if (!isRecord(kept)) throw new Error("no round was kept");
  await tend.unpromise(kept.reviewer as TendyId, "next-head", null);
  return done("reviewer", kept.reviewer as TendyId);
});

/** Review as versions before a Reviewer's wait was promised left one that posted: its review kept, and nothing said to wait for. */
export const POSTED_UNPROMISED = {
  ...review,
  tools: {
    ...review.tools,
    post: {
      ...review.tools.post,
      call: (tend, input) =>
        review.tools.post.call(
          { ...tend, promise: async (_to, key) => done("promised", key) },
          input,
        ),
    },
  },
} as typeof review;

/** Review where saying what a Reviewer waits for stands still until it is let go. */
export const WAITS_SLOWLY = (still: () => Promise<void>): typeof review => ({
  ...review,
  tools: {
    ...review.tools,
    follow: {
      ...review.tools.follow,
      call: (tend, input) =>
        review.tools.follow.call(
          {
            ...tend,
            promise: async (...given) => {
              await still();
              return tend.promise(...given);
            },
          },
          input,
        ),
    },
  },
});

/** Review where a letter to a standing Reviewer never gets its answer. */
export const LETTERS_HANG = assigningWith((tend, input) =>
  review.tools.assign.call(
    { ...tend, assign: () => new Promise(() => {}) },
    input,
  ),
);

/** Review once Tend has started again: what it stored is there, and what it held in memory is gone. */
export const startedAgain = (): typeof review => {
  const worlds: { now: Tend["world"] | null } = { now: null };
  const fresh = (tend: Tend): Tend => {
    worlds.now ??= { ...tend.world };
    return { ...tend, world: worlds.now };
  };
  const { assign, deliver } = review.tools;
  return {
    ...review,
    tools: {
      ...review.tools,
      assign: {
        ...assign,
        call: (tend, input) => assign.call(fresh(tend), input),
      },
      deliver: {
        ...deliver,
        call: (tend, input) => deliver.call(fresh(tend), input),
      },
    },
  } as typeof review;
};
