import { describe, expect, test } from "bun:test";

import type { Json, Tend, TendyId } from "../../../../packages/tend/src/index";
import fixer from "../../../../roles/fixer/index";
import { OWED_LOOK_MS } from "../../../../roles/fixer/index";
import gardener from "../../../../roles/gardener/index";
import reader from "../../../../roles/reader/index";
import {
  answer,
  detailOf,
  head,
  pull,
  signedIn,
  startOf,
  TEND,
  type Answered,
} from "../../../../toolkits/github/fixtures";
import github from "../../../../toolkits/github/index";
import messages from "../../../../toolkits/messages/index";
import pr from "../../../../toolkits/pr/index";
import { READ_WITHIN_MS } from "../../../../toolkits/pr/owes";
import readingToolkit from "../../../../toolkits/reading/index";
import { readingDaemon } from "./test-support/bench";

const inAFolder = { kind: "folder" } as const;

const LINK = "https://github.com/o/r/pull/1";

const SINCE_HEAD = "2026-01-05T00:00:00Z";

const said = (
  id: string,
  login: string,
  kind: "User" | "Bot",
  body: string,
): Json => ({
  id,
  author: { __typename: kind, login },
  body,
  createdAt: SINCE_HEAD,
});

type Shown = {
  readonly comments: readonly Json[];
  readonly threads: boolean;
  readonly ci: string;
  readonly reviews: readonly Json[];
};

const QUIET: Shown = {
  comments: [],
  threads: true,
  ci: "SUCCESS",
  reviews: [],
};

const shown = (one: Shown): Answered =>
  detailOf(
    {
      ...pull(1, 1),
      reviews: startOf(one.reviews),
      commits: {
        nodes: [
          {
            commit: {
              committedDate: "2026-01-04T00:00:00Z",
              statusCheckRollup: { state: one.ci },
            },
          },
        ],
      },
      comments: { nodes: one.comments },
      ...(one.threads ? {} : { reviewThreads: { nodes: [] } }),
    },
    { login: TEND },
  );

const reading = async () => {
  const b = await readingDaemon(
    [github, pr, readingToolkit, messages],
    [gardener, { ...fixer, worksIn: inAFolder }, reader],
  );
  signedIn(b.processes, "t0ken");
  b.choose("pr.readFirst", true);
  const fixing = await b.wear("fixer");
  if (fixing.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const me = fixing.caller.who.tendy;
  await fixing.call("pr.take", { owner: "o", repo: "r", number: 1 });
  const look = async (now: Shown): Promise<void> => {
    answer(b.http, shown(now));
    await b.advance(OWED_LOOK_MS);
    await b.acted();
  };
  const lookNew = async (now: Shown): Promise<void> => {
    answer(b.http, shown(now));
    await look(now);
  };
  const entries = async () => (await b.tendOf(b.home)).roster().entries;
  const readers = async (): Promise<readonly TendyId[]> =>
    (await entries())
      .filter((one) => one.role === "reader")
      .map((one) => one.id);
  const turnsOf = async (tendy: TendyId): Promise<number> =>
    (await entries()).find((one) => one.id === tendy)?.turns ?? 0;
  const judge = async (
    now: Shown,
    verdicts: readonly (readonly [string, string, string])[],
  ): Promise<void> => {
    const by: Tend = await b.tendOf((await readers())[0]!);
    await by.call("reading.waiting", {});
    answer(b.http, shown(now));
    const judged = await by.call("reading.answer", {
      answers: verdicts.map(([item, verdict, why]) => ({
        item,
        answer: { verdict, why },
      })),
    });
    const kept =
      judged.kind === "done"
        ? (
            judged.done as unknown as {
              readonly answered: readonly { readonly kind: string }[];
            }
          ).answered
        : [];
    if (
      kept.length !== verdicts.length ||
      kept.some((one) => one.kind !== "kept")
    )
      throw new Error(`the verdicts were not kept: ${JSON.stringify(judged)}`);
  };
  return { b, me, look, lookNew, readers, turnsOf, judge };
};

describe("on the daemon, a Fixer whose garden reads first is woken only for what asks it for work", () => {
  test("a finding read as needing nothing wakes no Fixer and queues one fyi, read once at the head of the turn something else wakes it for", async () => {
    const { b, me, look, lookNew, readers, turnsOf, judge } = await reading();
    await lookNew(QUIET);
    await judge(QUIET, [["thread:T1", "nothing", "It thanks the author."]]);
    await look(QUIET);
    await look(QUIET);
    const quiet = [
      await b.letters(me),
      await turnsOf(me),
      b.delivered().filter((text) => text.includes("read as needing nothing:")),
    ];
    await look({ ...QUIET, ci: "FAILURE" });
    await look({ ...QUIET, ci: "FAILURE" });
    const woken = b
      .delivered()
      .filter((text) => text.includes("read as needing nothing:"));
    expect([
      quiet,
      (await readers()).length,
      woken.length,
      woken[0]?.includes("CI fails at the head"),
      woken[0]?.includes("> It thanks the author."),
    ]).toEqual([[[], 0, []], 0, 1, true, true]);
  });

  test("needs-change and needs-answer wake the Fixer with the reader's sentence", async () => {
    const asks = {
      ...QUIET,
      comments: [said("C7", "olive", "User", "Could the docs say how?")],
    };
    const { b, me, look, lookNew, judge, turnsOf } = await reading();
    await lookNew(asks);
    await judge(asks, [
      ["comment:C7", "needs-answer", "It asks whether the docs say how."],
      ["thread:T1", "needs-change", "It asks why the loop is there."],
    ]);
    await look(asks);
    await look(asks);
    const letter = (await b.letters(me)).join("\n");
    expect([
      letter.includes("answer, owed to @olive"),
      letter.includes("> It asks whether the docs say how."),
      letter.includes("fix, owed to @ana"),
      letter.includes("> It asks why the loop is there."),
      (await turnsOf(me)) > 0,
    ]).toEqual([true, true, true, true, true]);
  });

  test("what code decides starts no reader and wakes no Fixer: the author's own words, Tend's, a bot's, and a body of hidden markers only", async () => {
    const decided = {
      ...QUIET,
      threads: false,
      comments: [
        said("C1", "robin", "User", "I pushed the fix."),
        said("C2", TEND, "User", "Tend took it."),
        said("C3", "review-bot", "Bot", "Review in progress."),
        said("C4", "olive", "User", "<!-- held by o/shed -->"),
      ],
    };
    const { b, me, look, readers } = await reading();
    await look(decided);
    await look(decided);
    expect([
      await b.started("reader"),
      await readers(),
      await b.letters(me),
    ]).toEqual([0, [], []]);
  });

  test("a reader whose model refuses ends its turn with the finding unjudged, and the Fixer is owed it at the next look, saying why it could not be read", async () => {
    const { b, me, look, lookNew } = await reading();
    b.play([{ kind: "refused", refusal: { kind: "overloaded" } }]);
    await lookNew(QUIET);
    await look(QUIET);
    await look(QUIET);
    expect(await b.letters(me)).toEqual([
      `Your pull request ${LINK} at 0000000 owes:\n- answer, owed to @ana: @ana's thread is unresolved; could not be read: its Reader ended its turn without answering what it was shown`,
    ]);
  });

  test("a review that asks for changes at the head reaches the Fixer at once, and read as asking for nothing it is owed no longer", async () => {
    const changes = {
      ...QUIET,
      threads: false,
      reviews: [
        {
          id: "R7",
          author: { __typename: "User", login: "olive" },
          authorAssociation: "MEMBER",
          state: "CHANGES_REQUESTED",
          body: "I hold the merge until I have decided.",
          commit: { oid: head(1, 1) },
        },
      ],
    };
    const { b, me, look, lookNew, readers, judge } = await reading();
    await lookNew(changes);
    const letters = await b.letters(me);
    await judge(changes, [["change:R7", "nothing", "It only holds it."]]);
    await look(changes);
    answer(b.http, shown(changes));
    const owed = await (
      await b.tendOf(me)
    ).call("pr.owes", { owner: "o", repo: "r", number: 1 });
    expect([letters, (await readers()).length, owed]).toMatchObject([
      [
        `Your pull request ${LINK} at 0000000 owes:\n- fix, owed to @olive: @olive requested changes at the head`,
      ],
      0,
      {
        done: {
          owed: { kind: "nothing" },
          standing: [],
          waits: expect.arrayContaining([
            expect.objectContaining({
              who: "reviewer",
              short: "changes asked",
            }),
          ]),
        },
      },
    ]);
  });

  test("a hold its reviewer rewrites long after it was read reaches the Fixer again and is read again", async () => {
    const asking = (body: string) => ({
      ...QUIET,
      threads: false,
      reviews: [
        {
          id: "R7",
          author: { __typename: "User", login: "olive" },
          authorAssociation: "MEMBER",
          state: "CHANGES_REQUESTED",
          body,
          commit: { oid: head(1, 1) },
        },
      ],
    });
    const held = asking("I hold the merge until I have decided.");
    const { b, me, look, lookNew, readers, judge } = await reading();
    await lookNew(held);
    await judge(held, [["change:R7", "nothing", "It only holds it."]]);
    for (let past = 0; past <= READ_WITHIN_MS; past += OWED_LOOK_MS)
      await look(held);
    const before = [(await b.letters(me)).length, (await readers()).length];
    const rewritten = asking("Rename the lock.");
    await lookNew(rewritten);
    await lookNew(rewritten);
    const owes = (await b.letters(me)).filter((one) =>
      one.startsWith("Your pull request"),
    );
    expect([before, owes.length, (await readers()).length]).toEqual([
      [1, 0],
      2,
      1,
    ]);
  });
});
