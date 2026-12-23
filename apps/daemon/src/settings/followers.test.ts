import { afterEach, describe, expect, test } from "bun:test";

import {
  ProgramName,
  TendyId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import {
  type Route,
  type TurnEvent,
} from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { openWriter, parsePartKey, type PartKey } from "../state/index";
import {
  droppedWords,
  lateWords,
  proposedWords,
  savedWords,
  settingsFollowers,
  unproposedWords,
  type Followers,
} from "./followers";

const HOME = TendyId.spelled("t-home");
const KEEPER = TendyId.spelled("t-models");
const ROWAN = TendyId.spelled("t-rowan");
const SORREL = TendyId.spelled("t-sorrel");
const NAMES = new Map<TendyId, string>([
  [HOME, "Home"],
  [KEEPER, "Models"],
  [ROWAN, "Rowan"],
  [SORREL, "Sorrel"],
]);
const SET = {
  words: "Change 1 setting in Home: Programs",
  names: ["programs.commands"],
};
const ASKS = "Please propose programs.commands for shed.";

const lives: AbortController[] = [];

afterEach(() => lives.splice(0).forEach((life) => life.abort()));

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const bench = async () => {
  const { world } = fakeWorld(0);
  const writing = await openWriter(world, "/tend/state", "the followers test");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  const told: (readonly [TendyId, string])[] = [];
  const reported: string[] = [];
  const gone = new Set<TendyId>();
  const asking = new Set<TendyId>();
  const opened = () => {
    const life = new AbortController();
    lives.push(life);
    const turns = fakeTurnEvents();
    const followers = settingsFollowers({
      writer: writing.writer,
      turns,
      tell: async (tendy, words) => {
        if (gone.has(tendy)) return refused("gone", "it has ended");
        told.push([tendy, words]);
        return done("mailed", tendy);
      },
      named: (tendy) => NAMES.get(tendy) ?? tendy,
      keeps: (tendy) => tendy === KEEPER,
      home: () => HOME,
      waits: (tendy) => asking.has(tendy),
      report: (what) => {
        reported.push(what);
      },
    });
    void followers.follow(life.signal);
    const ended = async (...from: readonly TendyId[]): Promise<void> => {
      turns.send(KEEPER, {
        ...ENDED,
        mail: from.map((tendy) => ({ kind: "tendy", tendy })),
      });
      await settle();
    };
    return { followers, ended, turns };
  };
  return {
    ...opened(),
    opened,
    told,
    reported,
    gone,
    asking,
    writer: writing.writer,
  };
};

const ON: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};

const ENDED: Extract<TurnEvent, { readonly kind: "ended" }> = {
  kind: "ended",
  of: "work",
  how: "itself",
  on: ON,
  begun: { kind: "tend" },
  after: "nothing",
  mail: [],
  goesOn: false,
};

const mails = (
  followers: Followers,
  from: TendyId,
  answer: Answer = done("mailed", KEEPER),
  said: string = ASKS,
): Promise<Answer> => followers.mailed(from, KEEPER, said, async () => answer);

describe("who follows what a keeper proposes", () => {
  test("each Tendy that mailed it and Home are told once when it waits and once when it is dropped, also after a restart, and no one after that", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    await mails(b.followers, ROWAN);
    await mails(b.followers, SORREL);
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.ended(ROWAN, ROWAN, SORREL);
    const later = b.opened();
    for (const _ of [1, 2])
      await later.followers.settled(
        KEEPER,
        SET.words,
        (set) => droppedWords("Models", set),
        "no more",
      );
    await settle();
    const waits = proposedWords("Models", SET.words, "Home", false);
    const dropped = droppedWords("Models", SET.words);
    expect(b.told).toEqual([
      [HOME, waits],
      [ROWAN, waits],
      [SORREL, waits],
      [HOME, dropped],
      [ROWAN, dropped],
      [SORREL, dropped],
    ]);
  });

  test("a Tendy above a garden that proposes for it tells the garden's own Tendy, and one that proposes for its own garden tells no one", async () => {
    const b = await bench();
    await b.followers.proposed(HOME, ROWAN, SET, false);
    await b.followers.proposed(SORREL, SORREL, SET, false);
    expect(b.told).toEqual([
      [ROWAN, proposedWords("Home", SET.words, "Home", false)],
    ]);
  });

  test("a set that waits a day is told once, and again only for the set that replaces it", async () => {
    const b = await bench();
    await b.followers.proposed(KEEPER, HOME, SET, false);
    for (const _ of [1, 2]) await b.followers.late(KEEPER, () => SET.words);
    await b.followers.proposed(KEEPER, HOME, SET, true);
    await b.followers.late(KEEPER, () => SET.words);
    const late = lateWords("Models", SET.words, "Home");
    expect(b.told.map(([, words]) => words)).toEqual([
      proposedWords("Models", SET.words, "Home", false),
      late,
      proposedWords("Models", SET.words, "Home", true),
      late,
    ]);
  });

  test("a turn that ends with nothing proposed tells the asker and Home once, and only Home why the change was refused", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    await b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended(ROWAN);
    await b.ended();
    expect(b.told).toEqual([
      [ROWAN, unproposedWords("Models", "Rowan", "not said")],
      [
        HOME,
        unproposedWords("Models", "Rowan", {
          why: "the map names a banned model",
        }),
      ],
    ]);
    expect(b.told[0]![1]).not.toContain("banned");
  });

  test("each that asked is told that the set waits, but only the one whose mail names a setting of it is told what it changes, and the end of the turn repeats nothing", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    await mails(
      b.followers,
      SORREL,
      done("mailed", KEEPER),
      "Two programs crashed. Please raise my limit.",
    );
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.ended(ROWAN, SORREL);
    expect(b.told.filter(([tendy]) => tendy !== HOME)).toEqual([
      [ROWAN, proposedWords("Models", SET.words, "Home", false)],
      [SORREL, proposedWords("Models", null, "Home", false)],
    ]);
  });

  const contentsFor = async (
    said: string,
    names: readonly string[],
  ): Promise<string> => {
    const b = await bench();
    const words = "Change 1 setting in Home: Safety";
    await mails(b.followers, ROWAN, done("mailed", KEEPER), said);
    await b.followers.proposed(KEEPER, HOME, { words, names }, false);
    const [heard] = b.told.filter(([tendy]) => tendy === ROWAN);
    return heard?.[1].includes(words) === true ? "told" : "not told";
  };

  test.each([
    ["Please turn gate.safety off.", "told"],
    ["Please turn `gate.safety` off.", "told"],
    ["Which call did Safety refuse just now?", "not told"],
    ["For the safety of the build, keep the lockfile.", "not told"],
    ["Please read gate.safety.rules.", "not told"],
    ["Please read my-gate.safety.", "not told"],
  ])("%p names the setting gate.safety: %s", async (said, heard) => {
    expect(await contentsFor(said, ["gate.safety"])).toBe(heard);
  });

  test.each([
    ["Two programs crashed here.", "not told"],
    ["Please add a command to `programs`.", "told"],
    ['Please add a command to "programs".', "told"],
  ])("%p names the setting programs: %s", async (said, heard) => {
    expect(await contentsFor(said, ["programs"])).toBe(heard);
  });

  test("a label of several words names its setting, however it is capitalised", async () => {
    expect(
      await contentsFor("Please add a box to linked machines.", [
        "machines.linked",
        "Linked machines",
      ]),
    ).toBe("told");
  });

  test("one told of a set without what it changes is told nothing more by the turns after it, also after a restart, and hears of the set that replaces it", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN, done("mailed", KEEPER), "Is shed on yet?");
    await b.followers.proposed(KEEPER, HOME, SET, false);
    const later = b.opened();
    await later.followers.proposed(KEEPER, HOME, SET, true);
    await b.ended(ROWAN);
    await b.ended();
    expect(
      b.told.filter(([tendy]) => tendy === ROWAN).map(([, words]) => words),
    ).toEqual([
      proposedWords("Models", null, "Home", false),
      proposedWords("Models", null, "Home", true),
    ]);
  });

  test("one whose mail no turn had held yet when a set was proposed is still told by the end of its own turn that nothing came of it", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN, done("mailed", KEEPER), "Is shed on yet?");
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.ended();
    await b.ended(ROWAN);
    expect(
      b.told.filter(([tendy]) => tendy === ROWAN).map(([, words]) => words),
    ).toEqual([
      proposedWords("Models", null, "Home", false),
      unproposedWords("Models", "Rowan", "none"),
    ]);
  });

  test("a change refused after a set was proposed tells the asker nothing of the refusal, nor that no card waits", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN, done("mailed", KEEPER), "Is shed on yet?");
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended(ROWAN);
    expect(
      b.told.filter(([tendy]) => tendy === ROWAN).map(([, words]) => words),
    ).toEqual([proposedWords("Models", null, "Home", false)]);
  });

  test("one whose mail names no setting of the set is told that it waits and what became of it, without what it changes", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN, done("mailed", KEEPER), "Is shed on yet?");
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.followers.settled(
      KEEPER,
      SET.words,
      (set) =>
        savedWords("Models", set, { altered: false, unkept: ["Programs"] }),
      "no more",
    );
    const said = b.told
      .filter(([tendy]) => tendy === ROWAN)
      .map(([, words]) => words);
    expect(said).toEqual([
      proposedWords("Models", null, "Home", false),
      savedWords("Models", null, { altered: false, unkept: ["Programs"] }),
    ]);
    expect(said.join()).not.toMatch(/Programs|Change 1 setting/);
  });

  test("a refusal of a turn nobody asked for is not given as why a later request came to nothing", async () => {
    const b = await bench();
    await b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended();
    await mails(b.followers, ROWAN);
    await b.ended(ROWAN);
    expect(b.told[0]).toEqual([
      ROWAN,
      unproposedWords("Models", "Rowan", "none"),
    ]);
  });

  test("nothing is told while the keeper waits for the person's answer to a question of its own, nor when it answered the asker itself", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.asking.add(KEEPER);
    await b.ended(ROWAN);
    b.asking.delete(KEEPER);
    await b.followers.answered(KEEPER, ROWAN);
    await b.ended();
    expect(b.told).toEqual([]);
  });

  test("the end of a turn whose work goes on in a later one tells nothing, nor does one that leaves work running, and the end after them does", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.turns.send(KEEPER, {
      ...ENDED,
      mail: [{ kind: "tendy", tendy: ROWAN }],
      goesOn: true,
    });
    b.turns.send(KEEPER, {
      ...ENDED,
      mail: [{ kind: "tendy", tendy: ROWAN }],
      after: "background",
    });
    await settle();
    const early = b.told.length;
    await b.ended();
    expect([early, b.told.map(([tendy]) => tendy)]).toEqual([0, [ROWAN, HOME]]);
  });

  test("a turn that ends while the mail is still being handed over tells nothing", async () => {
    const b = await bench();
    const mailed = mails(b.followers, ROWAN);
    await Promise.all([mailed, b.ended()]);
    expect(b.told).toEqual([]);
  });

  test("Home that asked is told once, with why it was refused", async () => {
    const b = await bench();
    await mails(b.followers, HOME);
    await b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended(HOME);
    expect(b.told).toEqual([
      [
        HOME,
        unproposedWords("Models", "Home", {
          why: "the map names a banned model",
        }),
      ],
    ]);
  });

  test("who asked and who follows a waiting set, as Tend 0.0.25 kept them, still hear", async () => {
    const b = await bench();
    const kept: Json = {
      asked: [{ tendy: ROWAN, said: ASKS }],
      set: { told: [{ tendy: SORREL, said: "", named: true }], late: false },
    };
    await b.writer.commit(
      () =>
        new Map([
          [parsePartKey(`settings-followed/${KEEPER}`) as PartKey, kept],
        ]),
    );
    await b.ended();
    await b.followers.settled(
      KEEPER,
      SET.words,
      (set) => droppedWords("Models", set),
      "no more",
    );
    expect(b.told).toEqual([
      [ROWAN, unproposedWords("Models", "Rowan", "none")],
      [HOME, unproposedWords("Models", "Rowan", "none")],
      [SORREL, droppedWords("Models", SET.words)],
    ]);
  });

  test("a later mail that was not delivered leaves the request before it standing", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    await mails(b.followers, ROWAN, refused("unreachable", "it is away"));
    await b.followers.proposed(KEEPER, HOME, SET, false);
    expect(b.told.map(([tendy]) => tendy)).toEqual([HOME, ROWAN]);
  });

  test("mail that was not delivered is no request, and an asker that has ended is passed over in silence", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN, refused("unreachable", "it is away"));
    await b.ended();
    await mails(b.followers, SORREL);
    b.gone.add(SORREL);
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await settle();
    expect([b.told.map(([tendy]) => tendy), b.reported]).toEqual([[HOME], []]);
  });
});
