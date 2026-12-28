import { expect, test } from "bun:test";

import { KIT_DESCRIBER } from "../../../../packages/kit/src/index";
import { TendyId, type Answer } from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import board from "../../../../toolkits/board/index";
import type { Place } from "../boards/index";
import { openWriter } from "../state/index";
import { descriptions } from "./index";

test("a card is not written on a draft that begins between the asking and the write, and one sent by hand with a press or a question on it does not land", async () => {
  const tendy = TendyId.spelled("t-shelf");
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    "/under/state",
    "the card test",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const describing = descriptions({
    describer: KIT_DESCRIBER,
    unread: () => [],
    writer: opened.writer,
    place: (): Place => ({
      kind: "here",
      name: "Shelf",
      starter: { template: { id: "board.garden" } } as never,
    }),
    touched: () => {},
    tell: async () => done("told", tendy),
    template: () => board.templates.garden!,
    kept: () => [],
    asks: {
      known: () => null,
      draw: async () => ({ kind: "drawn", bound: [], raised: [] }),
    },
    takes: () => null,
    written: () => new Map(),
  });
  const card = (name: string, refusing: () => Answer | null) =>
    describing.card(
      tendy,
      { name, title: "Plan", statements: 'Markdown("Two shelves.")' },
      refusing,
    );
  const begun = refused("invalid", "Shelf has begun");
  const early = await card("plan", () => null);
  const late = await card("late", () => begun);
  expect([early.kind, late, describing.cards(tendy)]).toEqual([
    "done",
    begun,
    ["plan"],
  ]);
  const by = TendyId.spelled("t-fern");
  const send = (refusing: () => Answer | null) =>
    describing.take(
      tendy,
      { by, from: "Fern" },
      [{ name: "own", title: "Own", statements: 'Markdown("Mine.")' }],
      refusing,
    );
  const refusedThere = await send(() => begun);
  const stood = describing.cards(tendy);
  const raw = async (statements: string) => {
    const taken = await describing.take(
      tendy,
      { by, from: "Fern" },
      [{ name: "raw", title: "Raw", statements }],
      () => null,
    );
    return taken.kind === "refused" && taken.answer.kind === "refused"
      ? taken.answer.refusal.why
      : taken.kind;
  };
  const unsent = [
    await raw('Press("Looks good", "check", @Do("Merge it now."))'),
    await raw('Decision("ask-1", [])'),
    await raw('Fact("go", "Go", "garden.ask", "ask=ask-1", "state")'),
  ];
  expect([unsent, describing.cards(tendy)]).toEqual([
    [
      expect.stringContaining("holds something to press"),
      expect.stringContaining("shows a question"),
      expect.stringContaining("shows a question"),
    ],
    ["plan"],
  ]);
  await send(() => null);
  await describing.write(
    tendy,
    {
      kind: "note",
      name: "from-fern-own",
      title: "Now mine",
      statements: 'Markdown("Rewritten.")',
    },
    "its Tendy",
  );
  await send(() => null);
  expect([refusedThere, stood, [...describing.cards(tendy)].sort()]).toEqual([
    { kind: "refused", answer: begun },
    ["plan"],
    ["from-fern-own", "from-fern-own-2", "plan"],
  ]);
});
