import { afterEach, describe, expect, test } from "bun:test";

import {
  ProgramName,
  TendyId,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import {
  type Begun,
  type Route,
  type TurnEvent,
} from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import {
  droppedWords,
  lateWords,
  otherProposedWords,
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
  names: ["programs.commands", "Programs"],
};
const ASKS = "Please propose programs for shed.";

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
  const working = new Set<TendyId>();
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
      works: (tendy) => working.has(tendy),
      report: (what) => {
        reported.push(what);
      },
    });
    void followers.follow(life.signal);
    const endedEarlier = async (): Promise<void> => {
      turns.send(KEEPER, ENDED);
      await settle();
    };
    const starts = (begun: Begun): void =>
      turns.send(KEEPER, { kind: "started", of: "work", begun });
    const ended = (): Promise<void> => {
      starts({ kind: "tendy", tendy: ROWAN });
      return endedEarlier();
    };
    return { followers, ended, endedEarlier, starts };
  };
  return { ...opened(), opened, told, reported, gone, asking, working };
};

const ON: Route = {
  program: ProgramName.spelled("stand-in"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};

const ENDED: TurnEvent = {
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
    await b.ended();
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
    b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended();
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

  test("of two that asked, only the one whose mail names what the set changes is told of it, and the other hears that settings its mail does not name were proposed", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    await mails(
      b.followers,
      SORREL,
      done("mailed", KEEPER),
      "Please raise my reprogramsize limit.",
    );
    await b.followers.proposed(KEEPER, HOME, SET, false);
    await b.ended();
    expect(b.told.filter(([tendy]) => tendy !== HOME)).toEqual([
      [ROWAN, proposedWords("Models", SET.words, "Home", false)],
      [SORREL, otherProposedWords("Models")],
    ]);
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
    b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended();
    await mails(b.followers, ROWAN);
    await b.ended();
    expect(b.told[0]).toEqual([
      ROWAN,
      unproposedWords("Models", "Rowan", "none"),
    ]);
  });

  test("nothing is told while the keeper waits for the person's answer to a question of its own, nor when it answered the asker itself", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.asking.add(KEEPER);
    await b.ended();
    b.asking.delete(KEEPER);
    b.followers.answered(KEEPER, ROWAN);
    await b.ended();
    expect(b.told).toEqual([]);
  });

  test("the end of an earlier turn, heard after the mail that came at rest, tells nothing, and the end of the turn that read it does", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.starts({ kind: "person" });
    await b.endedEarlier();
    const early = b.told.length;
    await b.ended();
    expect([early, b.told.map(([tendy]) => tendy)]).toEqual([0, [ROWAN, HOME]]);
  });

  test("mail that waited and is read by a turn someone else began is answered for too", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.starts({ kind: "person" });
    await b.endedEarlier();
    b.starts({ kind: "person" });
    await b.endedEarlier();
    expect(b.told.map(([tendy]) => tendy)).toEqual([ROWAN, HOME]);
  });

  test("a turn that ends while the mail is still being handed over tells nothing", async () => {
    const b = await bench();
    b.working.add(KEEPER);
    await b.followers.mailed(ROWAN, KEEPER, ASKS, async () => {
      await b.endedEarlier();
      return done("mailed", KEEPER);
    });
    expect(b.told).toEqual([]);
  });

  test("mail into a turn under way is answered for when that turn ends", async () => {
    const b = await bench();
    b.working.add(KEEPER);
    await mails(b.followers, ROWAN);
    await b.endedEarlier();
    expect(b.told.map(([tendy]) => tendy)).toEqual([ROWAN, HOME]);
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
