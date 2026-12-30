import { describe, expect, test } from "bun:test";

import { actsFor, defineRole, getTendy, type TendyId } from "tend";
import { gardenDescribedBy, type Garden } from "tend/testing";
import { KIT_DESCRIBER } from "../../packages/kit/src/index";

import { RegionId, startedBy } from "../../packages/protocol/src/index";
import github from "../github/index";
import { submittedReview, ok, signedIn } from "../github/fixtures";
import memory from "../memory/index";
import pr from "../pr/index";
import review from "../review/index";
import type { Script } from "../../packages/world/src/fake";
import {
  drafting,
  lastReader,
  reviewersIn,
  reviewsIn,
  REVIEWING,
  localSettings,
  settingsFor,
  leave,
  asksForChanges,
  lettersTo,
  readerStarts,
  roundLetter,
  COMMENTS,
  FILES,
  headOf,
  idOf,
  KIM,
  LINK,
  leadOn,
  lookerOn,
  opened,
  refusal,
  REPOSITORY,
  REVIEWS,
  reviewsSent,
  ROLES,
  shownAt,
  shownAtWith,
  heldInput,
  EXAMPLE_CHANGE,
  EXAMPLE_RISKS,
} from "./fixtures";
import reviewers, {
  AUTO_REVIEW,
  CLOSED_ENDS,
  GUARDIANS,
  LOOK_MS,
  TAKE_MS,
  WATCH,
} from "./index";
import {
  adrWhy,
  askedWords,
  uncarriedWords,
  HELD_FOR_THE_PERSON,
  endedFirstWords,
  guardsWords,
  hereWords,
  lostWords,
  noWorktreeWords,
  refusedRowWords,
  refusedStartWords,
  reviewedAbout,
  staleWords,
  LOOKOUT_ENDS,
  waitsWords,
  wouldGuardWords,
} from "./words";

const builder = defineRole({
  id: "builder",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});

const bystander = defineRole({
  id: "bystander",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "none",
  palette: "role-3",
  offeredFirst: false,
});

const REFUSED_WHY =
  "a Tendy wearing bystander holds none of its program's own tools, so it starts, or changes a Tendy to, only a role that also holds none, and reviewer holds them";

type GuardianRole = "builder" | "bystander";

type Carried = "both" | "none";

type Worktree = {
  readonly folder: string;
  readonly branch: string;
  readonly changed: string;
};

const bytes = (said: string): Uint8Array => new TextEncoder().encode(said);

const ends = (stdout: string): Script => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code: 0 },
    stdout: bytes(stdout),
    stderr: new Uint8Array(),
  },
});

const REFRESHED_MS = 5_000;

const REASON = "1 file it changes: src/kettle.ts";

type Guarding = "off" | "show" | "hand";

const scripted = (g: Garden, one: Worktree): void => {
  g.world.processes.scriptArgs(
    "git",
    ["-C", one.folder, "for-each-ref"],
    ends("refs/remotes/origin-head\n"),
  );
  g.world.processes.scriptArgs(
    "git",
    ["-C", one.folder, "rev-parse"],
    ends(`${one.branch}\n`),
  );
  g.world.processes.scriptArgs(
    "git",
    ["-C", one.folder, "remote"],
    ends(`${REPOSITORY}.git\n`),
  );
  g.world.processes.scriptArgs(
    "git",
    ["-C", one.folder, "diff"],
    ends(one.changed),
  );
  g.world.processes.scriptArgs("git", ["-C", one.folder, "ls-files"], ends(""));
};

const plantedAs = async (
  guarding: Guarding,
  role: GuardianRole,
  carried: Carried,
  settings = localSettings,
) => {
  const g: Garden = gardenDescribedBy(
    {
      toolkits: [...REVIEWING, github, pr, review, memory, settings],
      roles: [leadOn("reviewers.desk"), ...ROLES, builder, bystander],
    },
    KIT_DESCRIBER,
  );
  signedIn(g.world.processes, "t0ken");
  g.clone(REPOSITORY);
  g.choose(AUTO_REVIEW, "o/r");
  g.choose(WATCH, true);
  g.choose(GUARDIANS, guarding);
  const keeper = g.wear("lead");
  expect((await keeper.chooseRepository("own", REPOSITORY)).kind).toBe("done");
  const lookout = startedBy(
    await keeper.start({
      role: "lead",
      parent: actsFor(keeper.caller),
      name: "Watch",
      brief: "Watch the pull requests.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  )!;
  reviewsIn(g, lookout, "lead");
  for (const toolkit of ["pr", "github"])
    expect(g.carry(lookout, "lead", toolkit).kind).toBe("done");
  const fern = idOf(g.wear(role));
  g.chooseIn(fern, WATCH, false);
  g.roster.put({
    ...getTendy(g.roster.roster(), fern)!,
    name: "Fern",
    worktree: "/w/fern",
  });
  for (const toolkit of ["reviewers", "pr"])
    expect(g.carry(fern, role, toolkit).kind).toBe("done");
  expect(carried === "both" ? reviewersIn(g, fern) : []).toEqual(
    carried === "both" ? ["done", "done"] : [],
  );
  expect((await g.tendOf(fern).chooseRepository("own", REPOSITORY)).kind).toBe(
    "done",
  );
  scripted(g, {
    folder: "/w/fern",
    branch: "fern/kettle",
    changed: "src/kettle.ts\nsrc/other.ts\n",
  });
  const looker = lookerOn(g);
  const files = () =>
    g.world.http.respond(
      "GET",
      FILES,
      ok([
        {
          filename: "src/kettle.ts",
          status: "modified",
          additions: 1,
          deletions: 1,
          changes: 2,
          patch: "@@ -1 +1 @@\n-cold\n+hot\n",
        },
      ]),
    );
  const parentOf = (tendy: string): string | null =>
    getTendy(g.roster.roster(), tendy as TendyId)?.parent ?? null;
  const row = async (): Promise<{
    readonly word: string | null;
    readonly opens: string | null;
    readonly group: string | null;
  }> => {
    await g.advance(REFRESHED_MS);
    const shown = g.reading(lookout, "reviewers.pulls", {});
    const items =
      shown !== null && shown.kind === "read"
        ? (
            shown.value as unknown as {
              readonly items: readonly {
                readonly word: string | null;
                readonly opens: string | null;
                readonly group: string | null;
              }[];
            }
          ).items
        : [];
    const [first] = items;
    return first === undefined
      ? { word: null, opens: null, group: null }
      : { word: first.word, opens: first.opens, group: first.group };
  };
  const takes = (on: boolean): void =>
    g.setListeners(g.home, on ? "on" : "off");
  const asks = async (): Promise<readonly string[]> =>
    (await g.keys("reviewers")).filter((key) => key.startsWith("ask "));
  return {
    g,
    keeper: idOf(keeper),
    lookout,
    fern,
    files,
    parentOf,
    row,
    takes,
    asks,
    ...looker,
  };
};

const plantedWith = (guarding: Guarding) =>
  plantedAs(guarding, "builder", "both");

const handedOver = async (settings = localSettings) => {
  const planting = await plantedAs("hand", "builder", "both", settings);
  planting.files();
  await planting.look([opened(7, 1, KIM)]);
  planting.detailed(opened(7, 1, KIM));
  await planting.g.advance(TAKE_MS);
  await planting.g.acted();
  const [first] = planting.starts();
  if (first === undefined) throw new Error("no Reviewer started");
  return {
    ...planting,
    reviewer: first.tendy,
    as: planting.g.tendOf(first.tendy),
  };
};

describe("the Lookout looks only where Watch is on", () => {
  test("with Watch off the listener asks nothing of GitHub and starts nothing", async () => {
    const { g, look, starts } = await plantedWith("off");
    g.choose(WATCH, false);
    await look([opened(7, 1, KIM)]);
    expect([g.world.http.sent().length, starts()]).toEqual([0, []] as never);
  });
});

describe("with guardians shown, the pick is on the row and the review is read here", () => {
  test("guardians are off until the person turns them on, so a garden that sets nothing up reads nothing of who works on what", () => {
    expect(
      reviewers.settings.find((one) => one.id === GUARDIANS)?.default,
    ).toBe("off");
  });

  test("the Tendy that changes the pull request's files would guard it, and its Reviewer starts in the Lookout's garden", async () => {
    const { files, lookStarting, starts, parentOf, lookout, row } =
      await plantedWith("show");
    files();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      starts().map((one) => parentOf(one.tendy)),
      (await row()).word,
    ]).toEqual([[lookout], wouldGuardWords("Fern", REASON)]);
  });

  test("with two Tendies changing the same file, the one whose garden kept more memories of it would guard it", async () => {
    const { g, fern, files, lookStarting, row } = await plantedWith("show");
    const ash = idOf(g.wear("builder"));
    g.roster.put({
      ...getTendy(g.roster.roster(), ash)!,
      name: "Ash",
      worktree: "/w/ash",
    });
    expect(g.carry(ash, "builder", "reviewers").kind).toBe("done");
    scripted(g, {
      folder: "/w/ash",
      branch: "ash/kettle",
      changed: "src/kettle.ts\n",
    });
    const kept = await g.tendOf(fern as TendyId).call("memory.keep", {
      about: "The kettle boils dry when left on",
      words: "Guard the timer in src/kettle.ts.",
      paths: ["src/kettle.ts"],
    });
    files();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([kept.kind, (await row()).word]).toEqual([
      "done",
      wouldGuardWords("Fern", `${REASON}; 1 memory of its garden about them`),
    ]);
  });

  test("with guardians off, nothing is read of who works on what, and the row says nothing of guardians", async () => {
    const { g, files, lookStarting, starts, parentOf, lookout, row } =
      await plantedWith("off");
    files();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      starts().map((one) => parentOf(one.tendy)),
      (await row()).word,
      g.record().ranOn,
      g.world.processes.ran().filter((one) => one.args.includes("/w/fern"))
        .length,
    ]).toEqual([[lookout], null, [], 0] as never);
  });
});

describe("with guardians handed, the guardian's garden takes the review", () => {
  test("the Lookout keeps an ask and starts nothing; the guardian's take starts one Reviewer inside its own garden, once", async () => {
    const planting = await plantedWith("hand");
    planting.files();
    const { g, look, detailed, starts, parentOf, fern, row, takes } = planting;
    await g.advance(7 * TAKE_MS);
    takes(false);
    await look([opened(7, 1, KIM)]);
    const asked = [starts().length, await row()];
    takes(true);
    detailed(opened(7, 1, KIM));
    await look([opened(7, 1, KIM)]);
    expect([
      asked,
      starts().map((one) => [parentOf(one.tendy), one.once]),
      (await row()).word,
    ]).toEqual([
      [
        0,
        { word: askedWords("Fern", REASON), opens: fern, group: "Being read" },
      ],
      [[fern, `${LINK}#1`]],
      guardsWords("Fern", REASON),
    ] as never);
  });

  test("a guardian cannot post on the last look's permission after revocation", async () => {
    const { g, as, lookout } = await handedOver();
    g.chooseIn(lookout, AUTO_REVIEW, "off");
    for (let read = 0; read < 3; read++) shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 91, LINK),
    );
    const posted = await leave(g, as, 1, "approve", "Ran the kettle tests.");
    expect(reviewsSent(g)).toEqual([]);
    expect(posted.kind).toBe("refused");
  });

  for (const setting of [WATCH, AUTO_REVIEW, "repository", "inherited watch"]) {
    test(`the guardian cannot rely on a previous look after ${setting} changes`, async () => {
      let changed = "";
      const { g, as, lookout, look } = await handedOver(
        settingsFor((garden, id, original) => {
          if (
            garden === changed &&
            setting === "inherited watch" &&
            id === WATCH
          )
            return { here: null, now: true };
          const now =
            garden === changed && id === setting
              ? setting === "repository"
                ? "https://github.com/o/other"
                : false
              : original;
          return { here: now, now };
        }),
      );
      changed = lookout;
      if (setting === WATCH || setting === "inherited watch") {
        await g.advance(LOOK_MS);
        await g.acted();
      } else await look([opened(7, 1, KIM)]);
      for (let read = 0; read < 3; read++) shownAt(g, 1, "OPEN");
      g.world.http.respond(
        "POST",
        REVIEWS,
        submittedReview("APPROVED", 91, LINK),
      );
      const posted = await leave(g, as, 1, "approve", "Ran the kettle tests.");
      expect(reviewsSent(g)).toEqual([]);
      expect(posted.kind).toBe("refused");
      if (setting !== "repository")
        expect(refusal(posted)).toStartWith("invalid:");
    });
  }

  const decisions = settingsFor((_garden, id, now) => {
    const value = id === "pr.adrLabel" ? "decision" : now;
    return { here: value, now: value };
  });

  const askedByHand = async () => {
    const planting = await plantedAs("hand", "builder", "both", decisions);
    const { g, lookout, detailed, files } = planting;
    detailed(opened(7, 1, KIM));
    await g.advance(TAKE_MS);
    const asked = await g.pressOn(lookout, {
      region: RegionId.spelled("manual"),
      at: 0,
      label: "Review PR",
      tool: "reviewers.request",
      input: { pr: "#7" },
    });
    expect(refusal(asked)).toBe("done");
    files();
    for (let read = 0; read < 2; read++) detailed(opened(7, 1, KIM));
    await g.advance(2 * TAKE_MS);
    await g.acted();
    const reviewer = planting.starts()[0]!.tendy;
    return { ...planting, as: g.tendOf(reviewer) };
  };

  for (const [how, started] of [
    ["a look", () => handedOver(decisions)],
    ["the person's request before the first look", askedByHand],
  ] as const)
    test(`a guardian's Reviewer started by ${how} posts nothing once the Lookout's own label for decision records comes`, async () => {
      const { g, as } = await started();
      shownAtWith(g, 1, { labels: { nodes: [{ name: "decision" }] } });
      const posted = await leave(g, as, 1, "approve", "Fine.");
      expect([refusal(posted), reviewsSent(g)]).toEqual([
        `invalid: ${waitsWords(adrWhy("decision"))}`,
        [],
      ] as never);
    });

  test("the guardian's Reviewer reads the work, a reader beside it in the guardian's garden checks its finding, the review posts on GitHub, and a memory of it is kept in the Reviewer's own hand", async () => {
    const { g, as, reviewer, fern, files, parentOf } = await handedOver();
    files();
    const posted = await asksForChanges(
      g,
      as,
      "abc1234\nsrc/kettle.ts:1 boils dry.",
    );
    const recalled = await as.call("memory.recall", {
      about: "",
      touching: [],
    });
    const kept =
      recalled.kind === "done"
        ? (recalled.done["inFull"] as readonly {
            readonly about: string;
            readonly words: string;
            readonly paths: readonly string[];
            readonly by: string;
          }[])
        : [];
    expect([readerStarts(g).map((one) => one.by), parentOf(reviewer)]).toEqual([
      [{ kind: "tendy", tendy: reviewer }],
      fern,
    ] as never);
    expect([refusal(posted), reviewsSent(g)]).toEqual([
      "done",
      [
        [
          "REQUEST_CHANGES",
          headOf(g, 7, 1),
          "abc1234\nsrc/kettle.ts:1 boils dry.",
        ],
      ],
    ] as never);
    expect(
      kept.map((one) => [one.about, one.words, one.paths, one.by]),
    ).toEqual([
      [
        reviewedAbout(LINK, "changes"),
        "abc1234\nsrc/kettle.ts:1 boils dry.",
        ["src/kettle.ts"],
        getTendy(g.roster.roster(), reviewer as TendyId)!.name,
      ],
    ]);
  });

  test("an approval its Reviewer holds is kept for the person, whose press on that Reviewer's board posts it; the Reviewer stays for the person to talk to", async () => {
    const { g, as, reviewer, look } = await handedOver();
    await as.call("review-approval.hold", {
      reasons: ["critical code"],
      risks: EXAMPLE_RISKS,
      explain: EXAMPLE_CHANGE,
    });
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
    );
    const kept = await leave(g, as, 1, "approve", "Ran the kettle tests.");
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      REVIEWS,
      submittedReview("APPROVED", 40, `${LINK}#pullrequestreview-40`),
    );
    await g.advance(REFRESHED_MS);
    const pressed = await g.pressOn(reviewer as TendyId, {
      region: RegionId.spelled("held"),
      at: 0,
      label: "Approve it",
      tool: "reviewers.approve",
      input: heldInput(g, reviewer),
    });
    const recalled = await as.call("memory.recall", {
      about: "",
      touching: [],
    });
    const memories =
      recalled.kind === "done"
        ? (
            recalled.done["inFull"] as readonly { readonly about: string }[]
          ).map((one) => one.about)
        : [];
    await look([opened(7, 1, KIM)]);
    expect([
      refusal(kept),
      refusal(pressed),
      reviewsSent(g).map(([event]) => event),
      g
        .record()
        .ends.filter((one) => one.tendy === reviewer)
        .map((one) => one.why),
      memories,
    ]).toEqual([
      "done",
      "done",
      ["APPROVE"],
      [],
      [reviewedAbout(LINK, HELD_FOR_THE_PERSON)],
    ] as never);
  });

  test("a moved head goes to the guardian's living Reviewer as its next round, and no Reviewer starts under the Lookout", async () => {
    const { g, lookStarting, starts, reviewer } = await handedOver();
    const seen = await lookStarting([opened(7, 2, KIM)], [opened(7, 2, KIM)]);
    await g.advance(TAKE_MS);
    const took = await g.acted();
    expect(
      [...seen, ...took].filter((x) => x.outcome.kind === "failed"),
    ).toEqual([]);
    expect(g.standsAt(reviewer)).toBe(headOf(g, 7, 2));
    expect([starts().map((one) => one.tendy), lettersTo(g, reviewer)]).toEqual([
      [reviewer],
      [roundLetter(g, 2, 2)],
    ] as never);
  });

  test("closing a guarded pull request during a draft check releases both the Reader and Reviewer", async () => {
    const { g, as, look, reviewer } = await handedOver();
    expect(
      (await drafting(g, as, "changes", "Fix it.\nsrc/kettle.ts:1 boils dry."))
        .kind,
    ).toBe("done");
    const reader = lastReader(g);
    await look([{ ...opened(7, 1, KIM), state: "CLOSED" }]);
    await g.advance(TAKE_MS);
    await g.acted();
    await g.advance(TAKE_MS);
    await g.acted();
    expect([
      getTendy(g.roster.roster(), reader),
      getTendy(g.roster.roster(), reviewer),
      reviewsSent(g),
    ]).toEqual([null, null, []] as never);
  });

  test("once the pull request closes, the Lookout forgets it and the guardian's take ends its Reviewer", async () => {
    const { g, look, reviewer } = await handedOver();
    const outcome = await look([{ ...opened(7, 1, KIM), state: "CLOSED" }]);
    await g.advance(TAKE_MS);
    await g.acted();
    expect([
      outcome.filter((one) => JSON.stringify(one).includes("failed")).length,
      g
        .record()
        .ends.filter((one) => one.tendy === reviewer)
        .map((one) => one.why),
    ]).toEqual([0, [CLOSED_ENDS]] as never);
  });

  test("once the Lookout ends, the guardian's take ends its Reviewer with words that say so", async () => {
    const { g, keeper, lookout, reviewer } = await handedOver();
    await g.leave(lookout, { kind: "tendy", tendy: keeper });
    await g.advance(TAKE_MS);
    await g.acted();
    expect(
      g
        .record()
        .ends.filter((one) => one.tendy === reviewer)
        .map((one) => one.why),
    ).toEqual([LOOKOUT_ENDS]);
  });
});

describe("the guardian's claim and the Lookout's fallback never both start a Reviewer", () => {
  const askedWhileAway = async () => {
    const planting = await plantedWith("hand");
    planting.files();
    await planting.g.advance(4 * TAKE_MS);
    planting.takes(false);
    await planting.look([opened(7, 1, KIM)]);
    return planting;
  };

  test("a queued guardian starts no Reviewer after the watch is disabled", async () => {
    const { g, lookout, detailed, takes, asks, starts } =
      await askedWhileAway();
    expect(await asks()).toHaveLength(1);
    g.chooseIn(lookout, WATCH, false);
    detailed(opened(7, 1, KIM));
    takes(true);
    await g.advance(TAKE_MS);
    await g.acted();
    expect(starts()).toHaveLength(0);
    expect(await asks()).toEqual([]);
  });

  test("a guardian that claims the ask before the Lookout looks again takes it, and the Lookout then starts none", async () => {
    const {
      g,
      keeper,
      fern,
      look,
      detailed,
      starts,
      parentOf,
      takes,
      asks,
      row,
    } = await askedWhileAway();
    g.setListeners(keeper, "off");
    await g.advance(21 * TAKE_MS);
    g.setListeners(keeper, "on");
    detailed(opened(7, 1, KIM));
    takes(true);
    await g.advance(TAKE_MS);
    await g.acted();
    await look([opened(7, 1, KIM)]);
    expect([
      starts().map((one) => parentOf(one.tendy)),
      await asks(),
      (await row()).word,
    ]).toEqual([[fern], [], guardsWords("Fern", REASON)] as never);
  });

  test("the Lookout that falls back before the guardian claims reads it here, and the guardian's take then starts none and drops the ask", async () => {
    const { g, look, lookStarting, starts, parentOf, lookout, takes, asks } =
      await askedWhileAway();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    const fellBack = starts().map((one) => parentOf(one.tendy));
    takes(true);
    await g.advance(TAKE_MS);
    await g.acted();
    expect([
      fellBack,
      starts().map((one) => parentOf(one.tendy)),
      await asks(),
    ]).toEqual([[lookout], [lookout], []] as never);
  });
});

describe("when the guardian's garden does not take it, the Lookout reads it here, saying why on the row", () => {
  test("with no Tendy working on the repository, it is read here", async () => {
    const { g, fern, files, lookStarting, starts, parentOf, lookout, row } =
      await plantedWith("hand");
    g.roster.put({
      ...getTendy(g.roster.roster(), fern as TendyId)!,
      worktree: null,
    });
    files();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      starts().map((one) => parentOf(one.tendy)),
      (await row()).word,
    ]).toEqual([[lookout], hereWords(noWorktreeWords("o/r"))]);
  });

  const untaken = async () => {
    const planting = await plantedWith("hand");
    planting.files();
    await planting.g.advance(4 * TAKE_MS);
    planting.takes(false);
    await planting.look([opened(7, 1, KIM)]);
    return planting;
  };

  test("an ask whose guardian's take stopped running is withdrawn once its take mark is stale, and its Reviewer starts here", async () => {
    const { lookStarting, starts, lookout, row } = await untaken();
    const waiting = [starts().length, (await row()).word];
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      waiting,
      starts().map((one) => one.by),
      (await row()).word,
    ]).toEqual([
      [0, askedWords("Fern", REASON)],
      [{ kind: "tendy", tendy: lookout }],
      hereWords(staleWords("Fern")),
    ] as never);
  });

  test("a guardian whose start of a Reviewer is refused keeps the refusal on the ask, and the Lookout reads it here at its next look", async () => {
    const {
      g,
      files,
      look,
      lookStarting,
      detailed,
      starts,
      parentOf,
      lookout,
      row,
      asks,
    } = await plantedAs("hand", "bystander", "both");
    files();
    await look([opened(7, 1, KIM)]);
    detailed(opened(7, 1, KIM));
    await g.advance(TAKE_MS);
    await g.acted();
    const refusedThere = [starts().length, (await row()).word, await asks()];
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      refusedThere,
      starts().map((one) => parentOf(one.tendy)),
      (await row()).word,
    ]).toEqual([
      [0, refusedRowWords("Fern", REFUSED_WHY), []],
      [lookout],
      hereWords(refusedStartWords("Fern", REFUSED_WHY)),
    ] as never);
  });

  test("a guardian whose garden's Reviewer carries no Review approval is never handed a review, and the row says which carries to add and where", async () => {
    const { g, files, lookStarting, starts, parentOf, lookout, row, asks } =
      await plantedAs("hand", "builder", "none");
    files();
    await g.advance(TAKE_MS);
    await g.acted();
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    const missing = [{ role: "reviewer", name: "Review approval" }];
    expect([
      starts().map((one) => parentOf(one.tendy)),
      await asks(),
      (await row()).word,
    ]).toEqual([
      [lookout],
      [],
      hereWords(uncarriedWords("Fern", missing)),
    ] as never);
  });

  test("a guardian that ended before it took the ask leaves it to the Lookout at the next look", async () => {
    const { g, fern, lookStarting, starts, parentOf, lookout, row } =
      await untaken();
    await g.leave(fern as TendyId, { kind: "tendy", tendy: g.home });
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    expect([
      starts().map((one) => parentOf(one.tendy)),
      (await row()).word,
    ]).toEqual([[lookout], hereWords(endedFirstWords("Fern"))]);
  });

  test("a guardian's Reviewer that ended with no review posted is followed by one here", async () => {
    const { g, fern, look, lookStarting, starts, lookout, reviewer, row } =
      await handedOver();
    await g.leave(reviewer as TendyId, {
      kind: "tendy",
      tendy: fern as TendyId,
    });
    await lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
    await look([opened(7, 1, KIM)]);
    expect([starts().map((one) => one.by), (await row()).word]).toEqual([
      [
        { kind: "tendy", tendy: fern },
        { kind: "tendy", tendy: lookout },
      ],
      hereWords(lostWords("Fern")),
    ] as never);
  });
});
