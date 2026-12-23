import { afterEach, describe, expect, test } from "bun:test";

import {
  ProgramName,
  TendyId,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { fakeTurnEvents } from "../../../../packages/programs/src/fake";
import {
  type Route,
  type TurnEvent,
} from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import {
  droppedWords,
  lateWords,
  proposedWords,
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
const SET = "Change 1 setting in Home: Programs";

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
    const ended = async (): Promise<void> => {
      turns.send(KEEPER, ENDED);
      await settle();
    };
    return { followers, ended };
  };
  return { ...opened(), opened, told, reported, gone, asking };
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
};

const mails = (
  followers: Followers,
  from: TendyId,
  answer: Answer = done("mailed", KEEPER),
): Promise<Answer> => followers.mailed(from, KEEPER, async () => answer);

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
        droppedWords("Models", SET),
        "no more",
      );
    await settle();
    const waits = proposedWords("Models", SET, "Home", false);
    const dropped = droppedWords("Models", SET);
    expect(b.told).toEqual([
      [ROWAN, waits],
      [SORREL, waits],
      [HOME, waits],
      [ROWAN, dropped],
      [SORREL, dropped],
      [HOME, dropped],
    ]);
  });

  test("a Tendy above a garden that proposes for it tells the garden's own Tendy, and one that proposes for its own garden tells no one", async () => {
    const b = await bench();
    await b.followers.proposed(HOME, ROWAN, SET, false);
    await b.followers.proposed(SORREL, SORREL, SET, false);
    expect(b.told).toEqual([
      [ROWAN, proposedWords("Home", SET, "Home", false)],
    ]);
  });

  test("a set that waits a day is told once, and again only for the set that replaces it", async () => {
    const b = await bench();
    await b.followers.proposed(KEEPER, HOME, SET, false);
    for (const _ of [1, 2]) await b.followers.late(KEEPER, () => SET);
    await b.followers.proposed(KEEPER, HOME, SET, true);
    await b.followers.late(KEEPER, () => SET);
    const late = lateWords("Models", SET, "Home");
    expect(b.told.map(([, words]) => words)).toEqual([
      proposedWords("Models", SET, "Home", false),
      late,
      proposedWords("Models", SET, "Home", true),
      late,
    ]);
  });

  test("a turn that ends with nothing proposed tells the asker and Home once, with why the change was refused", async () => {
    const b = await bench();
    await mails(b.followers, ROWAN);
    b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended();
    await b.ended();
    const words = unproposedWords(
      "Models",
      "Rowan",
      "the map names a banned model",
    );
    expect(b.told).toEqual([
      [ROWAN, words],
      [HOME, words],
    ]);
  });

  test("a refusal of a turn nobody asked for is not given as why a later request came to nothing", async () => {
    const b = await bench();
    b.followers.refused(KEEPER, "the map names a banned model");
    await b.ended();
    await mails(b.followers, ROWAN);
    await b.ended();
    expect(b.told[0]).toEqual([
      ROWAN,
      unproposedWords("Models", "Rowan", null),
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
