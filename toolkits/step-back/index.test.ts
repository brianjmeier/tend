import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  done,
  type Answer,
  type Outcome,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { gardenDescribedBy, type Garden } from "tend/testing";

import { staticNote } from "../../packages/kit/src/index";
import { questionsOf, startedBy } from "../../packages/protocol/src/index";
import fixerRole from "../../roles/fixer/index";
import board from "../board/index";
import gardenToolkit from "../garden/index";
import github from "../github/index";
import {
  answer,
  detailOf,
  head,
  pull,
  onGitHub,
  startOf,
  TEND,
  GRAPHQL,
  drive,
} from "../github/fixtures";
import messages from "../messages/index";
import pr from "../pr/index";
import branch from "../branch/index";
import tendyToolkit from "../tendy/index";
import agent from "../../roles/agent/index";
import stepBack, {
  consideringWords,
  EMPTY_REASON,
  heldWords,
  letterOf,
  LOOK_MS,
  NOTHING_TO_CONSIDER,
  carriedWords,
  noteNameOf,
  proposalTrouble,
  ROUNDS,
  unwaitedWords,
} from "./index";

const nameOf = (line: string): string => line.slice(0, line.indexOf(" = "));

const statementsIn = (text: string): readonly string[] =>
  text.split("\n").filter((line) => line.includes(" = "));

const BY_LINE: Parameters<typeof gardenDescribedBy>[1] = {
  merged: (kept, statements) => {
    const sent = statementsIn(statements);
    const merged = sent.reduce(
      (now, line) =>
        line.endsWith(" = null")
          ? now.filter((one) => nameOf(one) !== nameOf(line))
          : [...now.filter((one) => nameOf(one) !== nameOf(line)), line],
      statementsIn(kept),
    );
    return {
      kind: "described",
      text: merged.join("\n"),
      kit: 1,
      statements: sent.map(nameOf),
      dropped: [],
    };
  },
  pressesIn: () => [],
  tendiesIn: () => [],
  factsIn: () => ({ facts: [], cited: [], refusals: [] }),
  noteHolding: () => null,
  staticNote,
  prepareNote: (statement, _helpers, title, statements) => ({
    kind: "prepared",
    card: `${statement} = Card([Title(${JSON.stringify(title)}), ${statements}])`,
    helpers: "",
  }),
  drawnAsksIn: () => ({ kind: "drawn", asks: [] }),
  askedIn: () => [],
  boundIn: (statements) => statements,
  valueChars: 100_000,
  kit: 1,
};

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const LEAD = role("lead", []);

const FIXER = role("fixer", [
  "pr.take",
  "pr.tended",
  "pr.view",
  "pr.leave",
  "branch.push",
]);

const PUSHER = role("pusher", ["branch.push"]);

const ONE = { owner: "o", repo: "r", number: 1 };

const LINK = "https://github.com/o/r/pull/1";

const PULL = { ...ONE, link: LINK };

const TWO = { owner: "o", repo: "r", number: 2 };

const LINK_TWO = "https://github.com/o/r/pull/2";

const PUSH = { branch: "robin/pr-1", lease: { kind: "fastForward" } };

const PROPOSAL =
  "Each finding is a missing check on the shelf's lid.\nKeep the lid's state in one place, and the checks go away.";

const REASON =
  "The three findings are a typo in a message, a missing test and a renamed variable: nothing in common, so no design ends them.";

const ONE_CAUSE =
  "Each finding is the shelf's lid checked in a new place: one cause the fixes leave standing.";

const changesAskedAt = (n: number, id: string, commit: number) => ({
  id,
  author: { __typename: "User", login: "ana" },
  authorAssociation: "MEMBER",
  state: "CHANGES_REQUESTED",
  body: "",
  commit: { oid: head(n, commit) },
});

const reviewedOn = (n: number, commits: readonly number[]) =>
  detailOf(
    {
      ...pull(n, Math.max(...commits)),
      reviews: startOf(
        commits.map((commit, at) => changesAskedAt(n, `R${n}${at}`, commit)),
      ),
    },
    { login: TEND },
  );

const reviewedAt = (commits: readonly number[]) => reviewedOn(1, commits);

const blockedOn = (n: number, commits: number) =>
  reviewedOn(
    n,
    Array.from({ length: commits }, (_, at) => at + 1),
  );

const blockedAt = (commits: number) => blockedOn(1, commits);

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

const HELD = `step-back refused branch.push: ${heldWords(LINK, 3)}`;

const CONSIDERING = `step-back refused branch.push: ${consideringWords(LINK, 3)}`;

const LEGACY = {
  pull: PULL,
  rounds: 3,
  advisor: null,
  proposal: null,
  asked: false,
};

const plantLegacy = async (tend: Tend): Promise<Answer> => {
  await tend.store.put(`${idOf(tend)} ${LINK}`, LEGACY);
  return done("planted", true);
};

const PLANTING = {
  ...stepBack,
  tools: {
    ...stepBack.tools,
    plant: {
      says: "Keeps a hold as step-back kept it before it asked the Fixer.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: plantLegacy,
    },
  },
} as Toolkit;

const plantedWith = async (
  fixer: typeof FIXER,
  kit: Toolkit,
  carried: boolean,
  reads: number,
) => {
  const g: Garden = gardenDescribedBy(
    {
      toolkits: [
        kit,
        pr,
        github,
        branch,
        gardenToolkit,
        tendyToolkit,
        messages,
        board,
      ],
      roles: [LEAD, fixer, PUSHER, agent],
    },
    BY_LINE,
  );
  onGitHub(g.world, "t0ken");
  const lead = g.wear("lead");
  if (carried)
    expect(g.carry(idOf(lead), "fixer", "step-back").kind).toBe("done");
  const started = startedBy(
    await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Fix what the shelf's pull request owes.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  if (started === null) throw new Error("the lead started no fixer");
  g.worktree(started, "git@github.com:o/r.git");
  answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
  expect((await g.tendOf(started).call("pr.take", ONE)).kind).toBe("done");
  const queued = (shown: ReturnType<typeof detailOf>): void => {
    for (const _ of Array.from({ length: reads })) answer(g.world.http, shown);
  };
  const lookAt = async (
    shown: ReturnType<typeof detailOf>,
  ): Promise<Outcome | null> => {
    queued(shown);
    await g.advance(LOOK_MS);
    const acts = await g.acted();
    return (
      acts
        .filter(
          (one) =>
            one.listener === "look" &&
            one.for.kind === "tendy" &&
            one.for.tendy === started,
        )
        .at(-1)?.outcome ?? null
    );
  };
  const look = (commits: number): Promise<Outcome | null> =>
    lookAt(blockedAt(commits));
  const pushed = (): Promise<Answer> =>
    g.tendOf(started).call("branch.push", PUSH);
  const considered = (
    take: "step back" | "carry on",
    why: string,
  ): Promise<Answer> =>
    g.tendOf(started).call("step-back.consider", { pull: LINK, take, why });
  const advisors = () =>
    g.record().starts.filter((one) => one.role === "agent");
  const entryOf = (tendy: TendyId) =>
    g.roster.roster().entries.find((each) => each.id === tendy) ?? null;
  const proposeAs = (tendy: TendyId, words: string): Promise<Answer> =>
    g.tendOf(tendy).call("garden.leaveResult", { outcome: "proposed", words });
  const lastAdvisor = (): TendyId => advisors().at(-1)!.tendy;
  const asks = () => g.record().asks.filter((one) => one.from === started);
  const letters = (): readonly string[] =>
    g
      .record()
      .mails.filter((mail) => mail.to === started)
      .map((mail) => mail.body);
  const boardText = (): string => {
    const shown = g.described(started);
    return shown.kind === "described" ? shown.text : "";
  };
  const steppedBack = async (commits: number): Promise<Answer> => {
    await look(commits);
    return considered("step back", ONE_CAUSE);
  };
  return {
    g,
    lead,
    started,
    queued,
    look,
    lookAt,
    pushed,
    considered,
    steppedBack,
    advisors,
    entryOf,
    proposeAs,
    lastAdvisor,
    asks,
    letters,
    boardText,
  };
};

const planted = (carried: boolean) => plantedWith(FIXER, stepBack, carried, 2);

describe("step-back, carried by the Fixers of a garden", () => {
  test("at two commits that drew a blocking review nothing is asked, and the Fixer's push goes through", async () => {
    const { look, advisors, letters, pushed, g } = await planted(true);
    await look(2);
    await look(2);
    expect([
      advisors(),
      letters(),
      (await pushed()).kind,
      g.record().pushes.length,
    ]).toEqual([[], [], "done", 1]);
  });

  test("commits are counted, not reviews: three blocking reviews on two commits ask nothing", async () => {
    const { lookAt, advisors, letters } = await planted(true);
    await lookAt(reviewedAt([1, 1, 2]));
    await lookAt(reviewedAt([1, 1, 2]));
    expect([advisors(), letters()]).toEqual([[], []]);
  });

  test("at three the Fixer is told once, in a letter, what was counted and the one tool that answers; its push is refused in words naming that tool from that look; no advisor starts, and later looks and a fourth round tell it nothing more", async () => {
    const { look, pushed, advisors, letters, asks } = await planted(true);
    await look(3);
    const atOnce = whyOf(await pushed());
    await look(3);
    await look(4);
    expect([letters(), atOnce, advisors(), asks()]).toEqual([
      [letterOf(LINK, 3, 6)],
      CONSIDERING,
      [],
      [],
    ] as never);
    expect(
      [letterOf(LINK, 3, 6), CONSIDERING].map((words) =>
        words.includes("step-back.consider"),
      ),
    ).toEqual([true, true]);
  });

  test("a GitHub that answers too late is one the next look may reach, not something somebody must act on", async () => {
    const { g } = await planted(true);
    const before = (await g.acted()).length;
    g.world.http.respondNever("POST", GRAPHQL);
    await g.advance(LOOK_MS);
    await drive(g, g.acted(), 500, 40_000);
    const failed = (await g.acted())
      .slice(before)
      .flatMap(({ outcome }) =>
        outcome.kind === "failed" ? [outcome.refusal.kind.kind] : [],
      );
    expect(failed).toEqual(["unreachable"]);
  });

  test("two looks at once tell the Fixer once", async () => {
    const { g, queued, letters } = await planted(true);
    queued(blockedAt(3));
    queued(blockedAt(3));
    await Promise.all([g.advance(LOOK_MS), g.advance(LOOK_MS)]);
    await g.acted();
    expect(letters()).toEqual([letterOf(LINK, 3, 6)]);
  });

  test("a letter that fails to be sent leaves the push waiting on the answer, and the next look sends it once", async () => {
    const { g, look, pushed, letters } = await planted(true);
    g.breakOnce("mail", 0);
    const failed = await look(3);
    const unsent = [failed?.kind, letters().length, whyOf(await pushed())];
    await look(3);
    await look(3);
    expect([unsent, letters()]).toEqual([
      ["failed", 0, CONSIDERING],
      [letterOf(LINK, 3, 6)],
    ] as never);
  });

  test("an advisor can illustrate its proposal and answer a comment on its board", async () => {
    const { g, steppedBack, lastAdvisor, entryOf } = await planted(true);
    await steppedBack(3);
    const who = lastAdvisor();
    const holds = g.holds(entryOf(who)!);
    const held = holds.tools.map((one) => one.call);
    expect(holds.skills.map((one) => String(one.name))).toContain("advising");
    const statements =
      'Graph("Lid", [["pin", "Hinge", "", "", ""], ["lid", "Lid", "", "", ""]], [["pin", "lid", "holds"]])';
    const drawn = await g.tendOf(who).call("board.note", {
      name: "design",
      title: "Where the lid fits",
      statements,
    });
    const read = await g.tendOf(who).call("board.description", {});
    expect(
      read.kind === "done" && JSON.stringify(read.done).includes("Hinge"),
    ).toBe(true);
    expect(drawn.kind).toBe("done");
    expect(held).toEqual(
      expect.arrayContaining([
        "board.threads",
        "board.reply",
        "board.resolve",
        "board.show",
        "board.add",
        "board.component",
      ]),
    );
  });

  test("step back starts one advisor inside the Fixer's own garden, telling the Fixer when it finishes, in a role that picks no step-back tool, and the push is held until its proposal is put; later looks and a fourth round start no other", async () => {
    const { started, look, steppedBack, pushed, advisors, entryOf } =
      await planted(true);
    const answered = await steppedBack(3);
    const atOnce = whyOf(await pushed());
    await look(3);
    await look(4);
    expect([
      answered.kind,
      atOnce,
      advisors().map((start) => [
        entryOf(start.tendy)?.role,
        entryOf(start.tendy)?.parent,
        start.place,
        start.tells,
        start.by,
      ]),
    ]).toEqual([
      "done",
      HELD,
      [
        [
          "agent",
          started,
          "inside",
          "starter",
          { kind: "tendy", tendy: started },
        ],
      ],
    ] as never);
    expect([
      agent.tools.filter((one) => String(one).startsWith("step-back.")),
      Object.keys(stepBack.tools),
    ]).toEqual([[], ["consider"]] as never);
  });

  test(`the number is the setting ${ROUNDS}: at 4, three commits ask nothing and the fourth tells the Fixer once`, async () => {
    const { g, look, letters } = await planted(true);
    g.choose(ROUNDS, 4);
    await look(3);
    const atThree = letters().length;
    await look(4);
    expect([atThree, letters()]).toEqual([0, [letterOf(LINK, 4, 8)]] as never);
  });

  test("carry on lets the push through at once, starts no advisor and asks the person nothing, and shows on the Fixer's own board the pull request, the count and its reason in its own words", async () => {
    const { g, look, considered, pushed, advisors, asks, letters, boardText } =
      await planted(true);
    await look(3);
    const answered = await considered("carry on", REASON);
    expect([
      answered,
      (await pushed()).kind,
      g.record().pushes.length,
      advisors(),
      asks(),
      letters().length,
    ]).toEqual([
      done("carriedOn", carriedWords(LINK, 6, noteNameOf(PULL))),
      "done",
      1,
      [],
      [],
      1,
    ] as never);
    expect(carriedWords(LINK, 6, noteNameOf(PULL))).toContain(
      `take the note \`${noteNameOf(PULL)}\` off with \`board.erase\` once ${LINK} is merged or closed`,
    );
    expect([
      boardText().includes(LINK),
      boardText().includes("3 commits"),
      boardText().includes(REASON),
    ]).toEqual([true, true, true]);
  });

  test("a Fixer that carried on at three is asked again at six and not before, once, and its pushes wait again", async () => {
    const { look, considered, pushed, letters } = await planted(true);
    await look(3);
    await considered("carry on", REASON);
    await look(4);
    await look(5);
    const before = [letters().length, (await pushed()).kind];
    await look(6);
    await look(6);
    expect([before, letters(), whyOf(await pushed())]).toEqual([
      [1, "done"],
      [letterOf(LINK, 3, 6), letterOf(LINK, 6, 9)],
      `step-back refused branch.push: ${consideringWords(LINK, 6)}`,
    ] as never);
  });

  test("a reason that is empty once trimmed is refused in words, and the push still waits on the answer", async () => {
    const { look, considered, pushed, advisors } = await planted(true);
    await look(3);
    const empty = await considered("carry on", "  \n ");
    const stepping = await considered("step back", "");
    expect([
      whyOf(empty),
      whyOf(stepping),
      advisors(),
      whyOf(await pushed()),
    ]).toEqual([EMPTY_REASON, EMPTY_REASON, [], CONSIDERING] as never);
  });

  test("called with nothing to consider, before the count and after an answer, it says so in words", async () => {
    const { look, considered } = await planted(true);
    const before = await considered("carry on", REASON);
    await look(3);
    await considered("carry on", REASON);
    const after = await considered("step back", REASON);
    expect([whyOf(before), whyOf(after)]).toEqual([
      NOTHING_TO_CONSIDER,
      NOTHING_TO_CONSIDER,
    ]);
  });

  test("called for a pull request that does not wait on it, it names the one that does", async () => {
    const { g, started, look } = await planted(true);
    await look(3);
    const other = await g.tendOf(started).call("step-back.consider", {
      pull: "https://github.com/o/r/pull/9",
      take: "carry on",
      why: REASON,
    });
    expect(whyOf(other)).toBe(
      unwaitedWords("https://github.com/o/r/pull/9", [LINK]),
    );
  });

  test("once a pull request it carried on with is no longer held, what was kept for it is dropped and nothing is mailed: the note stays the Fixer's own, in words that stay true", async () => {
    const { g, started, look, considered, letters, boardText } =
      await planted(true);
    await look(3);
    await considered("carry on", REASON);
    expect(
      (await g.tendOf(started).call("pr.leave", { ...ONE, why: "It landed." }))
        .kind,
    ).toBe("done");
    await look(6);
    await look(6);
    expect([
      letters().length,
      await g.keys("step-back"),
      boardText().includes(REASON),
      /\b(is|are|waits?|will|asked again)\b/.test(
        boardText()
          .split("\n")
          .find((line) => line.includes(REASON))
          ?.replace(REASON, "") ?? "",
      ),
    ]).toEqual([1, [], true, false] as never);
  });

  test("two pull requests waiting at once are answered apart: one stepped back, one carried on, and the push refusal names the one that still waits", async () => {
    const { g, started, queued, pushed, letters } = await planted(true);
    answer(g.world.http, detailOf(pull(2, 1), { login: TEND }));
    expect((await g.tendOf(started).call("pr.take", TWO)).kind).toBe("done");
    queued(blockedAt(3));
    queued(blockedOn(2, 3));
    await g.advance(LOOK_MS);
    await g.acted();
    expect(letters()).toEqual([letterOf(LINK, 3, 6), letterOf(LINK_TWO, 3, 6)]);
    const first = await g.tendOf(started).call("step-back.consider", {
      pull: LINK,
      take: "step back",
      why: ONE_CAUSE,
    });
    const afterFirst = whyOf(await pushed());
    const second = await g.tendOf(started).call("step-back.consider", {
      pull: LINK_TWO,
      take: "carry on",
      why: REASON,
    });
    expect([
      letters(),
      first.kind,
      afterFirst,
      second.kind,
      whyOf(await pushed()),
    ]).toEqual([
      [letterOf(LINK, 3, 6), letterOf(LINK_TWO, 3, 6)],
      "done",
      `step-back refused branch.push: ${consideringWords(LINK_TWO, 3)}`,
      "done",
      HELD,
    ] as never);
  });

  test("two pull requests stepped back at once put two proposals to the person, though both are asked under one key", async () => {
    const { g, started, queued, asks, advisors, proposeAs } =
      await planted(true);
    answer(g.world.http, detailOf(pull(2, 1), { login: TEND }));
    expect((await g.tendOf(started).call("pr.take", TWO)).kind).toBe("done");
    queued(blockedAt(3));
    queued(blockedOn(2, 3));
    await g.advance(LOOK_MS);
    await g.acted();
    await g.tendOf(started).call("step-back.consider", {
      pull: LINK,
      take: "step back",
      why: ONE_CAUSE,
    });
    await g.tendOf(started).call("step-back.consider", {
      pull: LINK_TWO,
      take: "step back",
      why: ONE_CAUSE,
    });
    for (const one of advisors()) await proposeAs(one.tendy, PROPOSAL);
    queued(blockedAt(3));
    queued(blockedOn(2, 3));
    await g.advance(LOOK_MS);
    await g.acted();
    expect([
      advisors().length,
      asks().map((one) =>
        [LINK, LINK_TWO].filter((link) => one.context.includes(link)),
      ),
    ]).toEqual([2, [[LINK], [LINK_TWO]]]);
  });

  test("the Fixer's push is refused in words while no proposal is in; once the advisor leaves its proposal as its result and the Fixer's next look has put it to the person, the same push goes through. That the very call refused is asked again, not remembered, is the daemon's: the contract row 'a refusal that rests on what it read is weighed again on the very same call' proves it", async () => {
    const { look, steppedBack, pushed, lastAdvisor, asks, proposeAs, g } =
      await planted(true);
    await steppedBack(3);
    const refused = await pushed();
    const proposed = await proposeAs(lastAdvisor(), PROPOSAL);
    const beforeAsked = [whyOf(await pushed()), asks().length];
    await look(3);
    expect([
      whyOf(refused),
      proposed.kind,
      beforeAsked,
      asks().length,
      (await pushed()).kind,
      g.record().pushes.length,
    ]).toEqual([HELD, "done", [HELD, 0], 1, "done", 1]);
  });

  test("a hold kept before the Fixer was asked, with no advisor yet, loads as advising: the push stays held, the next look starts its advisor and tells nothing, and its proposal is put to the person as before", async () => {
    const {
      started,
      look,
      pushed,
      advisors,
      lastAdvisor,
      asks,
      letters,
      proposeAs,
      g,
    } = await plantedWith(
      role("fixer", [...FIXER.tools, "step-back.plant"]),
      PLANTING,
      true,
      2,
    );
    await g.tendOf(started).call("step-back.plant", {});
    const loaded = whyOf(await pushed());
    await look(3);
    await proposeAs(lastAdvisor(), PROPOSAL);
    await look(3);
    expect([
      loaded,
      advisors().length,
      letters(),
      asks().length,
      (await pushed()).kind,
    ]).toEqual([HELD, 1, [], 1, "done"] as never);
  });

  test("the proposal is put to the person once, as the Fixer's question: here, later, or wider, with the advisor's words quoted; two looks at once ask once, the advisor then ends, and later looks ask nothing more", async () => {
    const {
      g,
      started,
      queued,
      look,
      steppedBack,
      advisors,
      lastAdvisor,
      asks,
      proposeAs,
    } = await planted(true);
    await steppedBack(3);
    await proposeAs(lastAdvisor(), PROPOSAL);
    queued(blockedAt(4));
    queued(blockedAt(4));
    await Promise.all([g.advance(LOOK_MS), g.advance(LOOK_MS)]);
    await look(5);
    await look(5);
    const name = g.roster
      .roster()
      .entries.find((one) => one.id === started)!.name;
    const expected = proposalTrouble(
      name,
      { link: LINK, title: "PR 1" },
      3,
      PROPOSAL,
      0,
    );
    expect([
      asks().map((one) => [
        one.context,
        questionsOf(one)[0]!.options.map((option) => option.label),
      ]),
      g.record().ends.map((one) => one.tendy),
      advisors().length,
    ]).toEqual([
      [[expected.context, ["Here", "Later", "Wider"]]],
      [advisors()[0]!.tendy],
      1,
    ]);
    expect(expected.context).toContain(
      "> Each finding is a missing check on the shelf's lid.\n> Keep the lid's state in one place",
    );
  });

  test("a result whose words are empty once trimmed is no proposal: nothing is asked, the push stays held and the advisor stays; the result it leaves after, with words, is put to the person", async () => {
    const { g, look, steppedBack, pushed, lastAdvisor, asks, proposeAs } =
      await planted(true);
    await steppedBack(3);
    const advising = lastAdvisor();
    await proposeAs(advising, "  \n ");
    await look(3);
    const empty = [
      asks().length,
      whyOf(await pushed()),
      g.record().ends.length,
    ];
    await proposeAs(advising, PROPOSAL);
    await look(3);
    expect([empty, asks().length, (await pushed()).kind]).toEqual([
      [0, HELD, 0],
      1,
      "done",
    ] as never);
  });

  for (const ending of [
    "the Fixer ends its advisor with garden.end",
    "the person ends the advisor",
  ] as const)
    test(`nothing the held Fixer can call lifts the hold: when ${ending}, the push stays refused, carry on is refused, and the next look starts exactly one new advisor`, async () => {
      const {
        g,
        started,
        look,
        steppedBack,
        pushed,
        advisors,
        entryOf,
        considered,
      } = await planted(true);
      await steppedBack(3);
      const first = advisors()[0]!.tendy;
      const before = whyOf(await pushed());
      if (ending === "the Fixer ends its advisor with garden.end")
        expect(
          (
            await g
              .tendOf(started)
              .call("garden.end", { of: first, why: "done with it" })
          ).kind,
        ).toBe("done");
      else await g.leave(first, { kind: "person" });
      const whileGone = whyOf(await pushed());
      const carried = await considered("carry on", REASON);
      await look(3);
      await look(3);
      const replaced = advisors()
        .slice(1)
        .map((start) => entryOf(start.tendy)?.parent);
      expect([
        before,
        entryOf(first),
        whileGone,
        whyOf(carried),
        replaced,
        whyOf(await pushed()),
      ]).toEqual([
        HELD,
        null,
        HELD,
        NOTHING_TO_CONSIDER,
        [started],
        HELD,
      ] as never);
    });

  test("the hold stays through a restart, the setting raised past the count, and the Fixer changing its role", async () => {
    const { g, started, steppedBack, pushed } = await planted(true);
    await steppedBack(3);
    g.restart();
    const restarted = whyOf(await pushed());
    g.choose(ROUNDS, 10);
    const raised = whyOf(await pushed());
    expect((await g.tendOf(started).takeRole("pusher")).kind).toBe("done");
    expect([restarted, raised, whyOf(await pushed())]).toEqual([
      HELD,
      HELD,
      HELD,
    ]);
  });

  test("a hold that fails to be kept tells nothing and holds nothing yet; the next look keeps it, tells the Fixer once, and the push waits on its answer", async () => {
    const { g, look, pushed, letters } = await planted(true);
    g.breakOnce({ keep: "step-back" }, 0);
    const lost = await look(3);
    const unkept = [
      lost?.kind,
      letters().length,
      (await g.keys("step-back")).length,
      (await pushed()).kind,
    ];
    await look(3);
    expect([unkept, letters(), whyOf(await pushed())]).toEqual([
      ["failed", 0, 0, "done"],
      [letterOf(LINK, 3, 6)],
      CONSIDERING,
    ] as never);
  });

  test("an advisor started whose name fails to be written in the hold leaves the push held; the next look writes the same advisor in, starts no other, and its proposal is put to the person", async () => {
    const {
      g,
      look,
      considered,
      pushed,
      advisors,
      lastAdvisor,
      asks,
      proposeAs,
    } = await planted(true);
    await look(3);
    g.breakOnce({ keep: "step-back" }, 1);
    const unfilled = await considered("step back", ONE_CAUSE);
    const atOnce = [advisors().length, whyOf(await pushed())];
    await look(3);
    await proposeAs(lastAdvisor(), PROPOSAL);
    await look(3);
    expect([
      unfilled.kind,
      atOnce,
      advisors().length,
      asks().length,
      (await pushed()).kind,
    ]).toEqual(["refused", [1, HELD], 1, 1, "done"] as never);
  });

  test("the Fixer's own agent taking the advisor's key first leaves the push held, and the step back and each look after it answer in words that say the key is taken", async () => {
    const { g, started, look, considered, pushed, advisors, asks, proposeAs } =
      await planted(true);
    const taken = await g.tendOf(started).call("garden.start", {
      role: "agent",
      parent: started,
      name: "Propose nothing",
      brief: "Propose nothing.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: `advisor for ${LINK}`,
    });
    await look(3);
    const stepping = await considered("step back", ONE_CAUSE);
    const next = await look(3);
    const whyFailed = (outcome: Outcome | null): string =>
      outcome?.kind === "failed" ? outcome.refusal.why : String(outcome?.kind);
    const keyTaken = `the push of ${LINK} stays held, and its advisor did not start under the key advisor for ${LINK}: the key advisor for ${LINK} already stands for another start`;
    await proposeAs(advisors()[0]!.tendy, PROPOSAL);
    await look(3);
    expect([
      taken.kind,
      whyOf(await pushed()),
      advisors().length,
      asks(),
      stepping.kind,
      next?.kind,
    ]).toEqual(["done", HELD, 1, [], "refused", "failed"] as never);
    expect([
      whyOf(stepping).startsWith(keyTaken),
      whyFailed(next).startsWith(keyTaken),
    ]).toEqual([true, true]);
  });

  test("a Fixer in a garden that does not carry step-back is never refused or told, however many commits drew a blocking review", async () => {
    const { g, look, advisors, letters, pushed } = await planted(false);
    await look(3);
    await look(6);
    expect([
      advisors(),
      letters(),
      (await pushed()).kind,
      g.record().pushes.length,
    ]).toEqual([[], [], "done", 1]);
  });

  for (const answered of [
    "waits on its answer",
    "carried on",
    "stepped back",
  ] as const)
    test(`what it keeps for a Fixer that ${answered} ends with that Fixer`, async () => {
      const { g, started, look, considered } = await planted(true);
      await look(3);
      if (answered === "carried on") await considered("carry on", REASON);
      if (answered === "stepped back") await considered("step back", ONE_CAUSE);
      const kept = (await g.keys("step-back")).length;
      await g.leave(started, { kind: "person" });
      expect([kept, await g.keys("step-back")]).toEqual([1, []]);
    });

  test("carried by the stock Fixer, its listener runs as it and tells it, and its supervisor holds that Fixer's push", async () => {
    const { look, advisors, letters, pushed } = await plantedWith(
      fixerRole,
      stepBack,
      true,
      12,
    );
    await look(3);
    expect([
      advisors().length,
      letters().filter((one) => one.includes("step-back")),
      whyOf(await pushed()),
    ]).toEqual([0, [letterOf(LINK, 3, 6)], CONSIDERING] as never);
  });
});
