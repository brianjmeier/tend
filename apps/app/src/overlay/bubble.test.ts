import { describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  REMINDER_BEGINS,
  SayId,
  TendyId,
  type Hand,
  type MailAbout,
  type Row,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import {
  dismissed,
  latestNews,
  latestReply,
  readUpTo,
  toldOf,
  UNKNOWN,
  type Replies,
} from "./bubble";

const AT = "2026-12-18T10:00:00.000Z";

const rowOf = (n: number, row: TranscriptRow): Row => ({ n, at: AT, row });

const agent = (n: number, words: string): Row =>
  rowOf(n, { kind: "agent", words, ended: { kind: "whole" } });

const person = (n: number, words: string): Row =>
  rowOf(n, {
    kind: "person",
    words,
    id: null,
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  });

const read = (n: number, words: string): Replies => ({
  kind: "read",
  latest: { n, words },
});

describe("Home's reply beside Tendy", () => {
  test("only a person's turn can speak beside Tendy, even if a screen answer repeats the same words", () => {
    const question = person(1, "why?");
    const reply = agent(2, "  The build failed. ");
    const screen = rowOf(3, {
      kind: "screen",
      app: "Terminal",
      title: "build",
      text: "error",
      files: [],
    });
    expect(latestReply([reply])).toBeNull();
    expect(latestReply([question, reply, agent(3, "  ")])).toEqual({
      n: 2,
      words: "The build failed.",
    });
    expect(
      latestReply([question, reply, person(3, "again?"), agent(4, " ")]),
    ).toBeNull();
    expect(
      latestReply([question, reply, screen, agent(4, "The build failed.")]),
    ).toEqual({ n: 2, words: "The build failed." });
    expect(latestReply([screen, agent(4, "The build failed.")])).toBeNull();
    expect(
      latestReply([
        question,
        reply,
        rowOf(3, { kind: "turn", edge: "opened" }),
        agent(4, "other"),
      ]),
    ).toBeNull();
    expect(
      latestReply([
        screen,
        person(4, "why?"),
        agent(5, "First"),
        agent(6, "More"),
        rowOf(7, { kind: "turn", edge: "ended" }),
      ]),
    ).toEqual({ n: 6, words: "More" });
  });

  test("a screen change that reaches Home straight after its reply does not take the reply away unread", () => {
    const opened = (n: number) => rowOf(n, { kind: "turn", edge: "opened" });
    const ended = (n: number) => rowOf(n, { kind: "turn", edge: "ended" });
    const screen = (n: number) =>
      rowOf(n, {
        kind: "screen",
        app: "Terminal",
        title: "build",
        text: "error",
        files: [],
      });
    const answered = [
      opened(0),
      person(1, "why?"),
      agent(2, "The build failed."),
      ended(3),
    ];
    const reply = { n: 2, words: "The build failed." };
    expect([
      latestReply([...answered, opened(4), screen(5)]),
      latestReply([
        ...answered,
        opened(4),
        screen(5),
        agent(6, "It is red."),
        ended(7),
        opened(8),
        screen(9),
        ended(10),
      ]),
      latestReply([...answered, opened(4), agent(5, "Mail."), ended(6)]),
    ]).toEqual([reply, reply, null]);
  });

  test("what the screen showed beside the person's own words leaves the answer to them the reply", () => {
    const screen = rowOf(2, {
      kind: "screen",
      app: "Terminal",
      title: "build",
      text: "error",
      files: [],
    });
    expect(
      latestReply([
        rowOf(0, { kind: "turn", edge: "opened" }),
        person(1, "why?"),
        screen,
        agent(3, "The build failed."),
        rowOf(4, { kind: "turn", edge: "ended" }),
      ]),
    ).toEqual({ n: 3, words: "The build failed." });
  });

  test("what Home said before the overlay first read its talk is taken as read, so nothing old pops up", () => {
    const upTo = readUpTo(UNKNOWN, read(7, "old"), false);
    expect([
      upTo,
      toldOf(upTo, read(7, "old"), false),
      readUpTo(UNKNOWN, { kind: "reading" }, false),
    ]).toEqual([{ kind: "read", n: 7 }, null, UNKNOWN]);
  });

  test("a newer reply shows while the chat is closed and stays until read, even Home's very first row", () => {
    const upTo = readUpTo(UNKNOWN, { kind: "read", latest: null }, false);
    const later = readUpTo(upTo, read(0, "Fixed it."), false);
    expect([later, toldOf(later, read(0, "Fixed it."), false)]).toEqual([
      { kind: "read", n: -1 },
      { n: 0, words: "Fixed it." },
    ]);
  });

  test("opening the chat reads it and hides the bubble; with the chat open no bubble shows", () => {
    const upTo = readUpTo({ kind: "read", n: 1 }, read(3, "Fixed it."), true);
    expect([
      upTo,
      toldOf(upTo, read(3, "Fixed it."), true),
      toldOf(upTo, read(3, "Fixed it."), false),
    ]).toEqual([{ kind: "read", n: 3 }, null, null]);
  });

  test("dismissing reads that reply, and the next one shows again", () => {
    const upTo = dismissed(
      { kind: "read", n: 1 },
      { n: 3, words: "Fixed it." },
    );
    expect([
      toldOf(upTo, read(3, "Fixed it."), false),
      toldOf(upTo, read(5, "Tests pass."), false),
    ]).toEqual([null, { n: 5, words: "Tests pass." }]);
  });
});

describe("what Home says later about what was asked over the other windows", () => {
  const opened = (n: number) => rowOf(n, { kind: "turn", edge: "opened" });
  const ended = (n: number) => rowOf(n, { kind: "turn", edge: "ended" });
  const letter = (n: number) =>
    rowOf(n, {
      kind: "mail",
      from: { kind: "tendy", tendy: TendyId.spelled("t-perilla") },
      words: "The page is live.",
      about: { kind: "nothing" },
    });
  const screen = (n: number) =>
    rowOf(n, {
      kind: "screen",
      app: "Google Chrome",
      title: "Shop",
      text: "",
      files: [],
    });
  const HERE = SayId.spelled("say-here");
  const askedAs = (n: number, id: SayId, words: string) =>
    rowOf(n, {
      kind: "person",
      words,
      id,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    });
  const asked = [
    opened(0),
    askedAs(1, HERE, "Tell me when it is live."),
    screen(2),
    agent(3, "Perilla is on it."),
    ended(4),
  ];
  const news = (rows: readonly Row[]) => latestNews(rows, (id) => id === HERE);

  test("a Tendy's mail wakes Home, and what Home says at the end of that turn is news", () => {
    const woken = [...asked, opened(5), letter(6)];
    const LIVE = { n: 8, words: "It is live." };
    expect([
      news(asked),
      news(woken),
      news([...woken, agent(7, "Let me check."), agent(8, "It is live.")]),
      news([
        ...woken,
        agent(7, "Let me check."),
        agent(8, "It is live."),
        ended(9),
      ]),
    ]).toEqual([
      { n: 3, words: "Perilla is on it." },
      { n: 3, words: "Perilla is on it." },
      { n: 3, words: "Perilla is on it." },
      LIVE,
    ]);
  });

  const mailed = (n: number, from: Hand, words: string, about: MailAbout) =>
    rowOf(n, { kind: "mail", from, words, about });
  const TEND: Hand = { kind: "tend" };
  const wokenBy = (...mail: Row[]) =>
    news([...asked, opened(5), ...mail, agent(8, "It is live."), ended(9)]);
  const LIVE_NOW = { n: 8, words: "It is live." };
  const BEFORE = { n: 3, words: "Perilla is on it." };

  test("Tend's reminder of Home's own work is no news, and takes none away from what came with it", () => {
    const reminder = (n: number) =>
      mailed(
        n,
        TEND,
        `${REMINDER_BEGINS} and this is still owed: the page`,
        ABOUT_NOTHING,
      );
    expect([
      wokenBy(reminder(6)),
      wokenBy(letter(6), reminder(7)),
      wokenBy(reminder(6), letter(7)),
    ]).toEqual([BEFORE, LIVE_NOW, LIVE_NOW]);
  });

  test("a listener that Home set itself, a Tendy that finished and the person's answer to a card are news, however late", () => {
    const HOME = TendyId.spelled("t-home");
    expect([
      wokenBy(
        mailed(6, { kind: "tendy", tendy: HOME }, "The page answers.", {
          kind: "code",
          code: { kind: "written" },
          told: "mail",
        }),
      ),
      wokenBy(
        mailed(
          6,
          TEND,
          "Perilla finished: done: the page is up.",
          ABOUT_NOTHING,
        ),
      ),
      wokenBy(
        rowOf(6, { kind: "answer", picks: [] }),
        mailed(7, TEND, "[tend answer]", { kind: "answer" }),
      ),
    ]).toEqual([LIVE_NOW, LIVE_NOW, LIVE_NOW]);
  });

  test("a turn that ends with no words, was stopped, or was woken by the screen alone brings no news and takes none away", () => {
    const live = [
      ...asked,
      opened(5),
      letter(6),
      agent(7, "It is live."),
      ended(8),
    ];
    const LIVE = { n: 7, words: "It is live." };
    expect([
      news([...live, opened(9), letter(10), ended(11)]),
      news([
        ...live,
        opened(9),
        letter(10),
        agent(11, "And"),
        rowOf(12, { kind: "turn", edge: "stopped" }),
      ]),
      news([
        ...live,
        opened(9),
        screen(10),
        agent(11, "It is red."),
        ended(12),
      ]),
    ]).toEqual([LIVE, LIVE, LIVE]);
  });

  test("words typed in Tend's own window, or a conversation started over, end the news", () => {
    const after = [opened(8), letter(9), agent(10, "It is live."), ended(11)];
    expect([
      news([
        ...asked,
        opened(5),
        askedAs(6, SayId.spelled("say-window"), "Never mind."),
        ended(7),
        ...after,
      ]),
      news([...asked, rowOf(5, { kind: "startedOver" }), ...after]),
      news(after),
    ]).toEqual([null, null, null]);
  });

  test("an answer to a card in between keeps the news, and what Home says to it is news too", () => {
    const answered = [
      ...asked,
      opened(5),
      rowOf(6, { kind: "answer", picks: [] }),
      agent(7, "Then it goes on."),
      ended(8),
    ];
    expect(news(answered)).toEqual({ n: 7, words: "Then it goes on." });
  });
});
