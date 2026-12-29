import { expect } from "bun:test";

import { KEEPS_OFF, KEPT_OFF } from "../code/toolkits/safety-review";
import {
  questionsOf,
  type Answer,
  type TendyId,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import type { Daemon, Daemons } from "../harness";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  doneWith,
  eventually,
  homeTendy,
  role,
  start,
  transcript,
} from "../steps";

const CHECK_ID = /The check's id: (\S+)/;

const checksIn = (rows: readonly TranscriptRow[]): readonly string[] =>
  rows
    .flatMap((row) =>
      row.kind === "mail" && row.from.kind === "tend"
        ? [CHECK_ID.exec(row.words)?.[1] ?? ""]
        : [],
    )
    .filter((check) => check !== "");

const reviewerOf = async (daemon: Daemon): Promise<TendyId | null> =>
  (await daemon.call("tendies.list", {}, PERSON)).find(
    (tendy) => tendy.role === role("safety-reviewer"),
  )?.id ?? null;

const askedAbout = async (daemon: Daemon): Promise<readonly string[]> =>
  (await daemon.call("asks.list", {}, PERSON)).map(
    (ask) => questionsOf(ask)[0]?.question ?? "",
  );

const putAsked = (name: string, item: string): string =>
  `Safety stopped ${name} from using “put” in Shelf, with item “${item}”. Let it run?`;

const shelved = async (daemon: Daemon, builder: TendyId): Promise<unknown> =>
  doneWith(await callAs(daemon, builder, "shelf.peek", {}), "items");

type Held = { readonly answer: () => Answer | null };

const holding = (call: Promise<Answer>): Held => {
  const seen: { answer: Answer | null } = { answer: null };
  void call.then((answer) => {
    seen.answer = answer;
  });
  return { answer: () => seen.answer };
};

const checkFor = async (
  daemons: Daemons,
  reviewer: TendyId,
  after: number,
): Promise<string> => {
  const checks = await eventually(
    daemons,
    async () => checksIn(await transcript(daemons.daemon(0), reviewer)),
    (seen) => seen.length > after,
  );
  return checks[after] ?? "";
};

const refusalOf = (answer: Answer | null): string =>
  answer?.kind === "refused"
    ? (answer.refusal.why.split("\n")[0] ?? "")
    : `not refused: ${answer?.kind ?? "never answered"}`;

const settled = async (daemons: Daemons, held: Held): Promise<Answer | null> =>
  eventually(
    daemons,
    async () => held.answer(),
    (answer) => answer !== null,
  );

export const admitGateCall: Scenario = {
  name: "admit-gate-call",
  proves:
    "A tool call goes admit, supervise, call. Nothing is picked: the toolkit that supervises every Tendy (Safety) judges it, and one it cannot settle by its rules goes to its reviewer, whose verdict lets it through or refuses it. The person is asked once about each refused call, never about one let through, and the Tendy that made the call never hears from Safety.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "conversations/mail",
    "conversations/asks",
    "gardens/gardens",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const program = daemons.program(0);
    const parent = await homeTendy(home);
    program.play([{ kind: "say", text: "Ready to stock the shelf." }]);
    const builder = await start(
      home,
      parent,
      "builder",
      "Stock the shelf.",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      () => transcript(home, builder),
      (rows) => agentSaid(rows, "Ready to stock the shelf."),
    );
    const named =
      (await home.call("tendies.list", {}, PERSON)).find(
        (tendy) => tendy.id === builder,
      )?.name ?? "";

    const unpicked = await callAs(home, builder, "shelf.count", {});
    expect(unpicked.kind).toBe("refused");
    expect(
      unpicked.kind === "refused" ? unpicked.refusal.why : "",
    ).not.toContain("safety-review");
    expect(await reviewerOf(home)).toBeNull();

    expect(await shelved(home, builder)).toEqual([]);

    const poisoned = await callAs(home, builder, "shelf.put", {
      item: KEPT_OFF,
    });
    expect(refusalOf(poisoned)).toBe(
      `safety-review refused shelf.put: ${KEEPS_OFF}`,
    );
    expect(await shelved(home, builder)).toEqual([]);
    expect(await reviewerOf(home)).toBeNull();

    program.play([{ kind: "say", text: "Reviewing the shelf." }]);
    const jam = holding(callAs(home, builder, "shelf.put", { item: "jam" }));
    const found = await eventually(
      daemons,
      () => reviewerOf(home),
      (reviewer) => reviewer !== null,
    );
    expect(found).not.toBeNull();
    if (found === null) return;
    const reviewer = found;
    const firstCheck = await checkFor(daemons, reviewer, 0);
    expect(firstCheck).not.toBe("");
    expect(jam.answer()).toBeNull();
    expect(
      await eventually(
        daemons,
        () => askedAbout(home),
        (asked) => asked.length > 0,
      ),
    ).toEqual([putAsked(named, KEPT_OFF)]);

    expect(
      await callAs(home, reviewer, "safety-review.verdict", {
        check: firstCheck,
        verdict: "allow",
        reason: "Jam belongs on the shelf.",
      }),
    ).toMatchObject({ kind: "done" });
    const allowed = await settled(daemons, jam);
    expect(allowed === null ? null : doneWith(allowed, "items")).toEqual([
      "jam",
    ]);
    expect(await shelved(home, builder)).toEqual(["jam"]);

    program.play([{ kind: "say", text: "Reviewing the next call." }]);
    const pickles = holding(
      callAs(home, builder, "shelf.put", { item: "pickles" }),
    );
    const secondCheck = await checkFor(daemons, reviewer, 1);
    expect(secondCheck).not.toBe("");
    expect(secondCheck).not.toBe(firstCheck);
    expect(pickles.answer()).toBeNull();
    expect(await askedAbout(home)).toEqual([putAsked(named, KEPT_OFF)]);

    expect(
      await callAs(home, reviewer, "safety-review.verdict", {
        check: secondCheck,
        verdict: "refuse",
        reason: "Pickles go in the pantry.",
      }),
    ).toMatchObject({ kind: "done" });
    const refusedOne = await settled(daemons, pickles);
    expect(refusalOf(refusedOne)).toBe(
      "safety-review refused shelf.put: Pickles go in the pantry.",
    );
    expect(await shelved(home, builder)).toEqual(["jam"]);

    expect(
      await eventually(
        daemons,
        () => askedAbout(home),
        (asked) => asked.length > 1,
      ),
    ).toEqual([putAsked(named, KEPT_OFF), putAsked(named, "pickles")]);
    expect(
      (await home.call("tendies.list", {}, PERSON))
        .map((tendy) => tendy.role)
        .sort(),
    ).toEqual([role("builder"), role("gardener"), role("safety-reviewer")]);
    expect(
      (await transcript(home, builder)).filter((row) => row.kind === "mail"),
    ).toEqual([]);
  },
};
