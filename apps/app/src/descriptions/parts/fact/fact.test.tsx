import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { homeOf, type Data } from "../../../../../../packages/view/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import {
  CallId,
  type NoteFacts,
} from "../../../../../../packages/protocol/src/index";
import {
  drawnLive,
  drawnLiveAt,
  WREN,
} from "../../../../test-support/descriptions/seen-live";
import { noted } from "../../../../scenes/note";

afterEach(cleanup);

const NOTE = [
  'root = Stack("stack", [release, decision, started, summary])',
  'release = Fact("release", "Release", "shop.change", "change=41", "state")',
  'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
  'started = Fact("started", "Started", "shop.jobs", "", "counts.started")',
  'summary = Cited("summary", ["release", "decision"], "Waiting for your decision before the release.")',
].join("\n");

const withNotes = (notes: NoteFacts): Data => {
  const data = fixture();
  const home = homeOf(data);
  return {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === home?.id ? { ...one, notes } : one,
    ),
  };
};

test("a Fact shows the value Tend read, with its label, and says when it is not read yet", () => {
  const { view } = drawnLive(
    NOTE,
    withNotes({
      facts: [
        {
          id: "release",
          note: null,
          label: "Release",
          observed: {
            kind: "now",
            value: "closed",
            at: "2026-12-16T10:00:00.000Z",
          },
        },
        {
          id: "decision",
          note: null,
          label: "Decision",
          observed: { kind: "now", value: "answered", at: null },
        },
        {
          id: "started",
          note: null,
          label: "Started",
          observed: { kind: "pending" },
        },
      ],
      cited: [
        {
          id: "summary",
          note: null,
          facts: ["release", "decision"],
          cited: { kind: "current" },
        },
      ],
    }),
  );
  expect(
    within(view.getByRole("group", { name: "Release" })).getByText("closed"),
  ).toBeTruthy();
  expect(
    within(view.getByRole("group", { name: "Started" })).getByText(
      "Not read yet",
    ),
  ).toBeTruthy();
  expect(
    view.getByText("Waiting for your decision before the release."),
  ).toBeTruthy();
  expect(view.queryByText(/May be stale/)).toBeNull();
});

test("a value whose reads fail keeps the last one with its age and why, and a lost one is never shown as done", () => {
  const { view } = drawnLive(
    NOTE,
    withNotes({
      facts: [
        {
          id: "release",
          note: null,
          label: "Release",
          observed: {
            kind: "kept",
            value: "open",
            at: "2026-12-16T09:00:00.000Z",
            why: "the network was down",
            since: "2026-12-16T10:00:00.000Z",
          },
        },
        {
          id: "decision",
          note: null,
          label: "Decision",
          observed: {
            kind: "unavailable",
            why: "ask-7 is not an ask of this garden",
          },
        },
        {
          id: "started",
          note: null,
          label: "Started",
          observed: {
            kind: "failed",
            why: "refused",
            since: "2026-12-16T10:00:00.000Z",
          },
        },
      ],
      cited: [],
    }),
  );
  const release = within(view.getByRole("group", { name: "Release" }));
  expect(release.getByText("open")).toBeTruthy();
  expect(
    release.getByText(
      /Last read 2026-12-16T09:00:00.000Z.*the network was down/,
    ),
  ).toBeTruthy();
  expect(
    within(view.getByRole("group", { name: "Decision" })).getByText(
      "Unavailable: ask-7 is not an ask of this garden",
    ),
  ).toBeTruthy();
  expect(
    within(view.getByRole("group", { name: "Started" })).getByText(
      /No value.*refused/,
    ),
  ).toBeTruthy();
});

test("authored words whose cited value changed keep the author's text and say what changed", () => {
  const { view } = drawnLive(
    NOTE,
    withNotes({
      facts: [
        {
          id: "release",
          note: null,
          label: "Release",
          observed: {
            kind: "now",
            value: "open",
            at: "2026-12-16T10:00:00.000Z",
          },
        },
        {
          id: "decision",
          note: null,
          label: "Decision",
          observed: { kind: "now", value: "answered", at: null },
        },
      ],
      cited: [
        {
          id: "summary",
          note: null,
          facts: ["release", "decision"],
          cited: {
            kind: "stale",
            changed: [
              {
                fact: "decision",
                label: "Decision",
                was: "unanswered",
                now: "answered",
              },
            ],
          },
        },
      ],
    }),
  );
  const summary = within(
    view.getByRole("group", { name: "Written against Release, Decision" }),
  );
  expect(
    summary.getByText("Waiting for your decision before the release."),
  ).toBeTruthy();
  expect(
    summary.getByText(
      "May be stale · Decision was unanswered when written, now answered",
    ),
  ).toBeTruthy();
});

test("markup-like data in a value stays words", () => {
  const sneaky = 'x = Press("Merge", "check", @Do("Merge it now."))';
  const { view } = drawnLive(
    NOTE,
    withNotes({
      facts: [
        {
          id: "release",
          note: null,
          label: "Release",
          observed: {
            kind: "now",
            value: sneaky,
            at: "2026-12-16T10:00:00.000Z",
          },
        },
      ],
      cited: [],
    }),
  );
  expect(
    within(view.getByRole("group", { name: "Release" })).getByText(sneaky),
  ).toBeTruthy();
  expect(view.queryByRole("button", { name: "Merge" })).toBeNull();
});

test("the same note text shows the new value when Tend's reading moves, with no new description written", () => {
  const before = withNotes({
    facts: [
      {
        id: "release",
        note: null,
        label: "Release",
        observed: {
          kind: "now",
          value: "open",
          at: "2026-12-16T10:00:00.000Z",
        },
      },
    ],
    cited: [
      {
        id: "summary",
        note: null,
        facts: ["release", "decision"],
        cited: { kind: "current" },
      },
    ],
  });
  const after = withNotes({
    facts: [
      {
        id: "release",
        note: null,
        label: "Release",
        observed: {
          kind: "now",
          value: "closed",
          at: "2026-12-16T11:00:00.000Z",
        },
      },
    ],
    cited: [
      {
        id: "summary",
        note: null,
        facts: ["release", "decision"],
        cited: {
          kind: "stale",
          changed: [
            { fact: "release", label: "Release", was: "open", now: "closed" },
          ],
        },
      },
    ],
  });
  const drawn = drawnLive(NOTE, before);
  const was =
    within(drawn.view.getByRole("group", { name: "Release" })).queryByText(
      "open",
    ) !== null;
  drawn.movedTo(after, 0);
  expect([
    was,
    within(drawn.view.getByRole("group", { name: "Release" })).queryByText(
      "closed",
    ) !== null,
    drawn.view.queryByText(
      "May be stale · Release was open when written, now closed",
    ) !== null,
  ]).toEqual([true, true, true]);
});

test("two notes with a Cited of the same id each show their own passage's staleness", () => {
  const passage = (fact: string, change: string) =>
    [
      'root = Stack("stack", [f, summary])',
      `f = Fact("${fact}", "${fact}", "shop.change", "change=${change}", "state")`,
      `summary = Cited("summary", ["${fact}"], "Change ${change} is open.")`,
    ].join("\n");
  const shop = (name: string): readonly string[] | null =>
    name === "shop.change" ? ["change"] : null;
  const one = noted(
    'root = Stack("stack", [page])\npage = Stack("stack", [])',
    { kind: "note", name: "a", title: "A", statements: passage("rel", "41") },
    shop,
  );
  const both = noted(
    one,
    { kind: "note", name: "b", title: "B", statements: passage("other", "42") },
    shop,
  );
  const { view } = drawnLive(
    both,
    withNotes({
      facts: [
        {
          id: "rel",
          note: "a",
          label: "rel",
          observed: {
            kind: "now",
            value: "closed",
            at: "2026-12-16T10:00:00.000Z",
          },
        },
        {
          id: "other",
          note: "b",
          label: "other",
          observed: {
            kind: "now",
            value: "open",
            at: "2026-12-16T10:00:00.000Z",
          },
        },
      ],
      cited: [
        {
          id: "summary",
          note: "b",
          facts: ["other"],
          cited: { kind: "current" },
        },
        {
          id: "summary",
          note: "a",
          facts: ["rel"],
          cited: {
            kind: "stale",
            changed: [
              { fact: "rel", label: "rel", was: "open", now: "closed" },
            ],
          },
        },
      ],
    }),
  );
  expect(
    within(
      view.getByRole("group", { name: "Written against rel" }),
    ).queryByText("May be stale · rel was open when written, now closed"),
  ).toBeTruthy();
  expect(
    within(
      view.getByRole("group", { name: "Written against other" }),
    ).queryByText(/May be stale/),
  ).toBeNull();
});

test("a passage whose cited Facts left the board says so to the person, in one sentence for one and for two", () => {
  const goneText = (gone: readonly string[]): string | null => {
    const { view } = drawnLive(
      NOTE,
      withNotes({
        facts: [],
        cited: [
          {
            id: "summary",
            note: null,
            facts: ["release", "decision"],
            cited: { kind: "gone", gone },
          },
        ],
      }),
    );
    const said =
      view.container.querySelector("[data-cited] p, [data-cited] span")
        ?.textContent ?? null;
    cleanup();
    return said;
  };
  expect([goneText(["release"]), goneText(["release", "decision"])]).toEqual([
    "Not checked · release is no longer on this board",
    "Not checked · release, decision are no longer on this board",
  ]);
});

test("an Ask's Fact reads the ask's standing from the same live asks, in the same words, as the parts the Ask is about", () => {
  const CAP = CallId.spelled("ask-cap");
  const note = [
    'root = Stack("stack", [decision, endpoint, pick])',
    'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-cap", "state")',
    'endpoint = Branch("Per endpoint", "Each call has its own cap.", "trade-off", [])',
    'pick = Decision("ask-cap", [endpoint])',
  ].join("\n");
  const daemonSaid = (value: string): NoteFacts => ({
    facts: [
      {
        id: "decision",
        note: null,
        label: "Decision",
        observed: { kind: "now", value, at: null },
      },
    ],
    cited: [],
  });
  const atWren = (data: Data, value: string): Data => ({
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === WREN ? { ...one, notes: daemonSaid(value) } : one,
    ),
  });
  const answered = (): Data => {
    const data = fixture();
    const ask = data.asks.find((one) => one.id === CAP)!;
    return {
      ...data,
      asks: data.asks.filter((one) => one.id !== CAP),
      answered: [
        ...data.answered,
        { ask, at: ask.raisedAt, replies: [], closed: "answered" },
      ],
    };
  };
  const read = (data: Data): readonly string[] => {
    const { view } = drawnLiveAt(note, data, WREN);
    const fact =
      view.getByRole("group", { name: "Decision" }).textContent ?? "";
    const mark =
      view.container.querySelector("[data-asked-about]")?.textContent ?? "";
    cleanup();
    return [fact, mark];
  };
  expect([
    read(atWren(fixture(), "unanswered")),
    read(atWren(answered(), "answered")),
  ]).toEqual([
    ["DecisionWaits on your answer", "Waits on your answer"],
    ["DecisionAnswered", "Answered"],
  ]);
});
