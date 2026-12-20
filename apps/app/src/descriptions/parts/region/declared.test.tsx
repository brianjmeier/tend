import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import {
  ComponentId,
  lockedBoard,
  own,
  TendyId,
  type Region,
} from "../../../../../../packages/protocol/src/index";
import { startingBoard } from "../../../../../../packages/protocol/test-support/garden-boards";
import { fixture, LEASES } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const NOTE = ComponentId.spelled("greeting.note");
const LONE = ComponentId.spelled("greeting.lone");
const WIDE = ComponentId.spelled("greeting.wide");

const NOTE_REGIONS: readonly Region[] = [
  {
    id: "asks",
    title: "Needs you",
    component: "needs-you",
    source: own("garden.asks"),
  },
  {
    id: "leases",
    title: "Leases",
    component: "bound-list",
    source: own(LEASES),
  },
  {
    id: "plan",
    title: null,
    component: "drawn",
    source: { name: "garden.drawing", params: { drawing: "plan" } },
  },
];

const COMPONENTS = [
  { id: NOTE, params: [], regions: NOTE_REGIONS, troubles: [] },
  { id: LONE, params: [], regions: [NOTE_REGIONS[1]!], troubles: [] },
  {
    id: WIDE,
    params: [],
    regions: [{ id: "inner", title: null, component: NOTE }],
    troubles: [],
  },
];

const shows = (
  id: string,
  title: string | null,
  component: ComponentId,
): Region => ({ id, title, component });

const LEASE_ITEMS = {
  from: "databases",
  groups: [{ name: "databases", waits: false }],
  items: [
    {
      id: "l1",
      title: "billing-db",
      end: "2 h",
      word: null,
      tone: "plain",
      press: null,
      group: "databases",
      tags: [],
      progress: null,
    },
  ],
};

const showing = (
  regions: readonly Region[],
  troubles: readonly { readonly region: string; readonly why: string }[],
): Data => {
  const data = fixture();
  return {
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === MOSS
        ? {
            ...each,
            board: lockedBoard({
              id: "garden",
              regions: [...startingBoard("blank").template.regions, ...regions],
            }),
            components: troubles.length === 0 ? COMPONENTS : [],
            troubles,
            readings: [
              {
                source: own(LEASES),
                read: { kind: "read", value: LEASE_ITEMS },
              },
            ],
          }
        : each,
    ),
  } as Data;
};

const drawn = (text: string, data: Data): HTMLElement =>
  drawnLiveAt(text, data, MOSS).view.container;

const partOf = (shown: HTMLElement, id: string): HTMLElement =>
  shown.querySelector(`[data-region-part="${id}"]`) as HTMLElement;

const innerOf = (outer: HTMLElement): readonly HTMLElement[] => [
  ...outer.querySelectorAll<HTMLElement>(
    ":scope [data-component-regions] > [data-region]",
  ),
];

const NOTE_TEXT = 'root = Stack("stack", [Region("note")])';

describe("Region of a region that shows a component a toolkit declared", () => {
  test("draws the component's regions inside it, under its title, in the order the component names them", () => {
    const note = partOf(
      drawn(NOTE_TEXT, showing([shows("note", "Asked of you", NOTE)], [])),
      "note",
    );
    const inner = innerOf(note);
    expect([
      note.getAttribute("data-component"),
      within(note).getAllByRole("heading")[0]!.textContent,
    ]).toEqual(["greeting.note", "Asked of you"]);
    expect(inner.map((one) => one.getAttribute("data-region"))).toEqual([
      "asks",
      "leases",
      "plan",
    ]);
    expect(within(inner[1]!).getByText("billing-db")).toBeTruthy();
  });

  test("a drawing inside it is never drawn: it says a drawing shows on the board's own regions, and there is nothing to press", () => {
    const plan = innerOf(
      partOf(
        drawn(NOTE_TEXT, showing([shows("note", "Asked of you", NOTE)], [])),
        "note",
      ),
    ).find((one) => one.getAttribute("data-region") === "plan")!;
    expect([plan.textContent, plan.querySelectorAll("button").length]).toEqual([
      "plan cannot be drawn: A drawing shows on a board's own regions, not inside a component.",
      0,
    ]);
  });

  test("its own regions are drawn without a border of their own; with more than one region each is titled under its title, and with one only its own title shows", () => {
    const shown = drawn(
      'root = Stack("stack", [Region("note"), Region("lone")])',
      showing(
        [
          shows("note", "Asked of you", NOTE),
          shows("lone", "Asked of you", LONE),
        ],
        [],
      ),
    );
    const headings = (outer: string) =>
      within(partOf(shown, outer))
        .queryAllByRole("heading")
        .map((one) => one.textContent);
    expect(
      innerOf(partOf(shown, "note")).map((one) =>
        one.className.includes("border"),
      ),
    ).toEqual([false, false, false]);
    expect([headings("note"), headings("lone")]).toEqual([
      ["Asked of you", "Needs you", "Leases"],
      ["Asked of you"],
    ]);
  });

  test("shown by a region with no title, a component of one region keeps that region's own title, so it is never left unnamed", () => {
    const lone = partOf(
      drawn(
        'root = Stack("stack", [Region("lone")])',
        showing([shows("lone", null, LONE)], []),
      ),
      "lone",
    );
    expect(
      within(lone)
        .queryAllByRole("heading")
        .map((one) => one.textContent),
    ).toEqual(["Leases"]);
  });

  test("the same small component shown in two places, one inside another, draws its regions in both", () => {
    const shown = drawn(
      'root = Stack("stack", [Region("note"), Region("wide")])',
      showing(
        [
          shows("note", "Asked of you", NOTE),
          shows("wide", "Asked of you", WIDE),
        ],
        [],
      ),
    );
    const nested = innerOf(partOf(shown, "wide"))[0]!;
    expect([
      innerOf(partOf(shown, "note")).map((one) =>
        one.getAttribute("data-region"),
      ),
      [
        ...nested.querySelectorAll("[data-component-regions] > [data-region]"),
      ].map((one) => one.getAttribute("data-region")),
    ]).toEqual([
      ["asks", "leases", "plan"],
      ["asks", "leases", "plan"],
    ]);
  });

  test("one in trouble says why in words in that one region", () => {
    const why =
      "greeting.note is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.";
    const note = partOf(
      drawn(
        NOTE_TEXT,
        showing(
          [shows("note", "Asked of you", NOTE)],
          [{ region: "note", why }],
        ),
      ),
      "note",
    );
    expect([
      within(note).getByRole("alert").textContent,
      note.querySelector("[data-component-regions]"),
    ]).toEqual([`Asked of you cannot be drawn: ${why}`, null]);
  });
});
