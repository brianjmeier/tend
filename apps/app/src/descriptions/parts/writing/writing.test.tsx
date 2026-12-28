import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  TendyId,
  type Answer,
} from "../../../../../../packages/protocol/src/index";
import { done, refused } from "../../../../../../packages/tend/src/answers";
import { draftsIn, fixture } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { answersOn } from "../../../answers";
import {
  drawnLiveAsking,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const WILLOW = TendyId.spelled("t-dusk-otter");

const writingOf = (title: string, why: string, what: string): string =>
  `Writing(${JSON.stringify(title)}, "What is wrong?", ${JSON.stringify([
    ["Why", "Who meets it?", why],
    ["What", "What should be true?", what],
  ])})`;

const boardOf = (title: string, why: string, what: string): string =>
  [
    'root = Stack("stack", [ticket])',
    `ticket = Card([Title("Ticket"), ${writingOf(title, why, what)}])`,
  ].join("\n");

const holding = (data: Data, text: string): Data => ({
  ...data,
  descriptions: [
    ...data.descriptions.filter((one) => one.tendy !== WILLOW),
    { tendy: WILLOW, text, kit: 1 },
  ],
});

const BLANK = boardOf("", "", "");

const CLOCK = boardOf("The clock is off", "Anyone who travels.", "");

const drawnWriting = (text: string, answer: Answer) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendies.card": () => answered(answer),
      "tendies.begin": () => answered(done("begun", WILLOW)),
    },
  });
  const drawn = drawnLiveAsking(
    text,
    holding(draftsIn(fixture()), text),
    WILLOW,
    client.call,
  );
  const box = (name: string) =>
    drawn.view.getByRole("textbox", { name }) as HTMLTextAreaElement;
  const cards = () =>
    client.calls
      .filter((call) => call.name === "tendies.card")
      .map((call) => call.input);
  const redrawn = (next: string) =>
    drawn.showing(next, holding(draftsIn(fixture()), next));
  return { ...drawn, client, box, cards, redrawn };
};

describe("a Writing on a draft", () => {
  test("the person writes it in place, and it is kept whole once they pause", async () => {
    const { box, cards, clock } = drawnWriting(
      BLANK,
      done("described", WILLOW),
    );
    const typing = (name: string, value: string) =>
      fireEvent.change(box(name), { target: { value } });
    typing("Title", "The clock");
    typing("Title", "The clock is off");
    typing("Why", 'Anyone who "travels".\nTwice.');
    const early = cards().length;
    await act(async () => clock.advance(600));
    expect([early, cards()]).toEqual([
      0,
      [
        {
          tendy: WILLOW,
          name: "ticket",
          title: "Ticket",
          statements: writingOf(
            "The clock is off",
            'Anyone who "travels".\nTwice.',
            "",
          ),
        },
      ],
    ]);
  });

  test("leaving a text keeps it at once, and once more only when it changed again", async () => {
    const { box, cards, clock } = drawnWriting(
      CLOCK,
      done("described", WILLOW),
    );
    fireEvent.change(box("What"), { target: { value: "It follows." } });
    await act(async () => void fireEvent.blur(box("What")));
    await act(async () => void fireEvent.blur(box("Why")));
    await act(async () => clock.advance(5_000));
    expect(cards()).toHaveLength(1);
  });

  test("Begin waits until what was written last is kept", async () => {
    const kept = Promise.withResolvers<void>();
    const names: string[] = [];
    const answers = answersOn((async (name: string) => {
      names.push(name);
      if (name === "tendies.card") await kept.promise;
      return done("described", WILLOW);
    }) as never);
    const card = {
      kind: "writeCard",
      tendy: WILLOW,
      name: "ticket",
      title: "Ticket",
      statements: writingOf("One", "", ""),
    } as const;
    const all = [
      answers.writeCard(card),
      answers.writeCard(card),
      answers.beginTendy({ kind: "beginTendy", tendy: WILLOW }),
    ];
    await Promise.resolve();
    const before = [...names];
    kept.resolve();
    await Promise.all(all);
    expect([before, names]).toEqual([
      ["tendies.card"],
      ["tendies.card", "tendies.card", "tendies.begin"],
    ]);
  });

  test("what is written while Begin waits is what it begins on, also when the one before was not kept", async () => {
    const sent: string[] = [];
    const first = Promise.withResolvers<void>();
    const answers = answersOn((async (
      name: string,
      input: { readonly statements?: string },
    ) => {
      sent.push(input.statements ?? name);
      if (sent.length > 1) return done("begun", WILLOW);
      await first.promise;
      return refused("unreachable", "the disk is full");
    }) as never);
    const write = (title: string) =>
      answers.writeCard({
        kind: "writeCard",
        tendy: WILLOW,
        name: "ticket",
        title: "Ticket",
        statements: title,
      });
    const older = write("older");
    const beginning = answers.beginTendy({ kind: "beginTendy", tendy: WILLOW });
    const newer = write("newer");
    first.resolve();
    await Promise.all([older, newer, beginning]);
    expect(sent).toEqual(["older", "newer", "tendies.begin"]);
  });

  test("what is written while Begin keeps the one before again is what it begins on", async () => {
    const sent: string[] = [];
    const retried = Promise.withResolvers<void>();
    const retrying = Promise.withResolvers<void>();
    const answers = answersOn((async (
      name: string,
      input: { readonly statements?: string },
    ) => {
      sent.push(input.statements ?? name);
      if (sent.length === 1) return refused("unreachable", "the disk is full");
      if (sent.length === 2) {
        retrying.resolve();
        await retried.promise;
      }
      return done("begun", WILLOW);
    }) as never);
    const write = (title: string) =>
      answers.writeCard({
        kind: "writeCard",
        tendy: WILLOW,
        name: "ticket",
        title: "Ticket",
        statements: title,
      });
    await write("older");
    const beginning = answers.beginTendy({ kind: "beginTendy", tendy: WILLOW });
    await retrying.promise;
    const newer = write("newer");
    retried.resolve();
    await Promise.all([newer, beginning]);
    expect(sent).toEqual(["older", "older", "newer", "tendies.begin"]);
  });

  test("Begin first keeps what could not be kept, and says why instead while it still cannot", async () => {
    const names: string[] = [];
    let full = true;
    const answers = answersOn((async (name: string) => {
      names.push(name);
      return name === "tendies.card" && full
        ? refused("unreachable", "the disk is full")
        : done("begun", WILLOW);
    }) as never);
    await answers.writeCard({
      kind: "writeCard",
      tendy: WILLOW,
      name: "ticket",
      title: "Ticket",
      statements: writingOf("One", "", ""),
    });
    const begin = () =>
      answers.beginTendy({ kind: "beginTendy", tendy: WILLOW });
    const tries = [await begin(), await begin()];
    const before = names.splice(0);
    full = false;
    const begun = await begin();
    expect([tries, new Set(before), begun.kind, names]).toEqual([
      [
        { kind: "refused", why: "the disk is full" },
        { kind: "refused", why: "the disk is full" },
      ],
      new Set(["tendies.card"]),
      "sent",
      ["tendies.card", "tendies.begin"],
    ]);
  });

  test("what another window writes beside it is shown and kept", async () => {
    const drawn = drawnWriting(CLOCK, done("described", WILLOW));
    const { box, cards, clock } = drawn;
    fireEvent.change(box("What"), { target: { value: "It follows." } });
    await act(async () => clock.advance(600));
    const both = boardOf(
      "The clock is late",
      "Anyone who travels.",
      "It follows.",
    );
    drawn.redrawn(both);
    const title = box("Title").value;
    fireEvent.change(box("Why"), { target: { value: "Travellers." } });
    await act(async () => clock.advance(600));
    expect([title, cards().at(-1)]).toEqual([
      "The clock is late",
      expect.objectContaining({
        statements: writingOf(
          "The clock is late",
          "Travellers.",
          "It follows.",
        ),
      }),
    ]);
  });

  test("two that read the same are only read, so neither is written into the other", () => {
    const text = [
      'root = Stack("stack", [one, two])',
      `one = Card([Title("One"), ${writingOf("", "", "")}])`,
      `two = Card([Title("Two"), ${writingOf("", "", "")}])`,
    ].join("\n");
    const { view } = drawnLiveAt(
      text,
      holding(draftsIn(fixture()), text),
      WILLOW,
    );
    expect(view.queryAllByRole("textbox")).toHaveLength(0);
  });

  test("one that is not kept says why, and its words stay in the text", async () => {
    const { box, view } = drawnWriting(
      CLOCK,
      refused("invalid", "Willow has begun"),
    );
    fireEvent.change(box("Title"), { target: { value: "The clock is late" } });
    await act(async () => void fireEvent.blur(box("Title")));
    expect([view.getByRole("alert").textContent, box("Title").value]).toEqual([
      "Willow has begun",
      "The clock is late",
    ]);
  });

  test("once its garden has begun it is read, with no text to write and nothing said of what was left empty", () => {
    const { view } = drawnLiveAt(CLOCK, holding(fixture(), CLOCK), WILLOW);
    expect([
      view.queryAllByRole("textbox").length,
      view.getAllByRole("heading", { level: 4 }).map((one) => one.textContent),
    ]).toEqual([0, ["Why"]]);
  });

  test("its card on the board above shows the title, and Begin is off while nothing is written", () => {
    const beginOf = (text: string) => {
      const { view } = drawnLiveAt(
        'root = Stack("stack", [Tendies("Working here")])',
        holding(draftsIn(fixture()), text),
        TendyId.spelled("t-moss"),
      );
      const begin = view.getByRole("button", {
        name: "Begin Willow",
      }) as HTMLButtonElement;
      const title = begin
        .closest("article")!
        .querySelector("[data-written-title]")?.textContent;
      view.unmount();
      return [begin.disabled, title];
    };
    expect([beginOf(BLANK), beginOf(CLOCK)]).toEqual([
      [true, undefined],
      [false, "The clock is off"],
    ]);
  });
});
