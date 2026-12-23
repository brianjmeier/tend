import { describe, expect, test } from "bun:test";

import type {
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";
import {
  dismissed,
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
