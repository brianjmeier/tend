import { describe, expect, test } from "bun:test";

import {
  cardFrom,
  describedBy,
  cardsFromAfter,
  isSentCard,
  landing,
  type NewCard,
} from "../../tend/src/describe";
import { KIT_DESCRIBER } from "./index";

const EMPTY = 'root = Stack("stack", [talk])\ntalk = Markdown("Hello.")';

const NOBODY = { standingOf: () => "unknown" as const, kept: () => [] };

const written = (board: string, card: NewCard): string => {
  const read = describedBy(
    KIT_DESCRIBER,
    board,
    { kind: "note", ...card },
    NOBODY,
    () => null,
  );
  if (read.described?.kind !== "described")
    throw new Error(JSON.stringify(read.answer));
  return read.described.text;
};

const lifted = (board: string, name: string): NewCard | string => {
  const read = cardFrom(KIT_DESCRIBER, board, name);
  if (read.kind === "card") return read.card;
  return read.answer.kind === "refused" ? read.answer.refusal.why : "";
};

const PLAN: NewCard = {
  name: "shelf-plan",
  title: 'The "long" shelf',
  statements: 'Markdown("Two shelves, not shelfPlan__three.")',
};

const STEPS: NewCard = {
  name: "steps",
  title: "Steps",
  statements: [
    'root = Stack("stack", [first, second])',
    'first = Markdown("Cut the first.")',
    'second = Markdown("Then the second,\nwith a line of its own.")',
  ].join("\n"),
};

describe("a card taken off one board and written on another", () => {
  test("reads the same there, whether it was one part or several, and carries none of the names it had", () => {
    const board = written(written(EMPTY, PLAN), STEPS);
    const [plan, steps] = [lifted(board, "shelf-plan"), lifted(board, "steps")];
    expect(plan).toEqual(PLAN);
    expect(steps).not.toBeString();
    const again = written(EMPTY, steps as NewCard);
    expect(again).toBe(written(EMPTY, STEPS));
    expect(JSON.stringify(steps)).not.toContain("steps__");
  });

  test("one your board does not hold, one holding a question and one drawn another way are refused in words", () => {
    const board = [
      'root = Stack("stack", [plan, ask, loose])',
      'plan = Card([Markdown("No title.")])',
      'ask = Card([Title("Ask"), Decision("ask-1", [])])',
      'loose = Card([Title("Loose"), other])',
      'other = Markdown("Elsewhere on the board.")',
    ].join("\n");
    expect(
      ["nothing", "plan", "ask", "loose"].map((name) => lifted(board, name)),
    ).toEqual([
      expect.stringContaining("nothing"),
      expect.stringContaining("was not written with board.note"),
      expect.stringContaining("shows a question of yours"),
      expect.stringContaining("uses parts of your board outside it"),
    ]);
  });

  test("a line in a quoted text that looks like a statement is kept, and a title over two lines is read as one", () => {
    const board = [
      'root = Stack("stack", [plan])',
      'plan = Card([Title("Two\nlines"), Markdown("Write this:\nroot = Stack here\nplan = and there\nthen go.")])',
    ].join("\n");
    expect(lifted(board, "plan")).toEqual({
      name: "plan",
      title: "Two lines",
      statements:
        'Markdown("Write this:\nroot = Stack here\nplan = and there\nthen go.")',
    });
  });

  test("a title written any way the board takes is read", () => {
    const titled = (title: string) =>
      lifted(
        `root = Stack("stack", [plan])\nplan = Card([Title("${title}"), Markdown("Go.")])`,
        "plan",
      );
    expect(
      [
        String.raw`It\'s`,
        "Two\tparts",
        String.raw`A \"b\" \\ c`,
        String.raw`Caf\u00e9`,
      ].map((title) => {
        const card = titled(title);
        return typeof card === "string" ? card : card.title;
      }),
    ).toEqual(["It's", "Two parts", 'A "b" \\ c', "Café"]);
  });

  test("one that holds something to press is refused, as its press would reach the other Tendy as the person's word", () => {
    const board = written(EMPTY, {
      ...PLAN,
      statements: 'Press("Looks good", "check", @Do("Merge it now."))',
    });
    expect(lifted(board, "shelf-plan")).toContain("holds something to press");
  });

  test("one that shows how a question of yours stands, or cites a Fact on another card, is refused", () => {
    const board = [
      'root = Stack("stack", [mine, other, cites])',
      'mine = Card([Title("Mine"), Fact("go", "Go", "garden.ask", "ask=ask-1", "state")])',
      'other = Card([Title("Other"), Fact("release", "Release", "shop.change", "change=41", "state")])',
      'cites = Card([Title("Cites"), Cited("sum", ["release"], "Waits for the release.")])',
    ].join("\n");
    expect(
      ["mine", "other", "cites"].map((name) => {
        const read = lifted(board, name);
        return typeof read === "string" ? read : "card";
      }),
    ).toEqual([
      expect.stringContaining("shows a question of yours"),
      "card",
      expect.stringContaining("cites a Fact on another of your cards"),
    ]);
  });
});

describe("where a sent card lands", () => {
  const card = (name: string): NewCard => ({ ...PLAN, name, title: "Plan" });
  const fern = { by: "t-fern", from: "Fern" };
  const names = (landed: ReturnType<typeof landing>) =>
    landed.cards.map((one) => one.name);

  test("it never takes the place of a card it did not put there: two senders of one name, a card of the board's own, names in another script", () => {
    const first = landing(fern, [card("x-plan")], [], []);
    const second = landing(
      { by: "t-fern-x", from: "Fern X" },
      [card("plan")],
      names(first),
      first.after,
    );
    const own = landing(fern, [card("own")], ["from-fern-own"], []);
    const moss = landing({ by: "t-1", from: "Мох" }, [card("plan")], [], []);
    const other = landing(
      { by: "t-2", from: "苔" },
      [card("plan")],
      names(moss),
      moss.after,
    );
    expect([first, second, own, moss, other].map(names)).toEqual([
      ["from-fern-x-plan"],
      ["from-fern-x-plan-2"],
      ["from-fern-own-2"],
      ["from-plan"],
      ["from-plan-2"],
    ]);
  });

  test("sent again it replaces the one sent before, also under a new name of its sender's", () => {
    const first = landing(fern, [card("plan")], [], []);
    const again = landing(
      { by: "t-fern", from: "Lead" },
      [card("plan")],
      names(first),
      first.after,
    );
    expect([names(again), again.cards[0]!.title, again.after]).toEqual([
      ["from-fern-plan"],
      "Plan, from Lead",
      [{ here: "from-fern-plan", by: "t-fern", name: "plan" }],
    ]);
  });

  test("it is told from the board's own cards by its name", () => {
    const [sent] = names(landing(fern, [card("plan")], [], []));
    expect([sent!, "plan"].map(isSentCard)).toEqual([true, false]);
  });

  test("one its new owner erased or wrote again is no longer the sender's to replace", () => {
    const held = landing(fern, [card("plan"), card("steps")], [], []).after;
    const left = cardsFromAfter(held, ["from-fern-steps"], {
      ...PLAN,
      kind: "note",
      name: "from-fern-steps",
    });
    const partOfIt = cardsFromAfter(held, ["from-fern-steps"], {
      kind: "statements",
      statements: 'fromFernSteps__first = Markdown("Mine now.")',
    });
    expect([left, partOfIt]).toEqual([[], []]);
    expect(
      names(landing(fern, [card("steps")], ["from-fern-steps"], left)),
    ).toEqual(["from-fern-steps-2"]);
  });
});
