import { expect, test } from "bun:test";

import {
  CALL_KINDS,
  CALL_REGIONS,
  callKindsOf,
  callPlaceOf,
} from "./call-regions";
import { addRegion } from "./garden-template";
import {
  BOARD_CALL_REGIONS,
  BOARD_COMPONENTS,
  CORE_SOURCES,
  own,
  shippedBoard,
} from "./garden-starter-boards";

const CATALOGUE = { sources: CORE_SOURCES, components: {} };

const kindsIn = (id: string): readonly string[] =>
  callKindsOf(BOARD_CALL_REGIONS.find((region) => region.id === id)!.source);

test("each kind of call stands in its own region or in the one that needs you: a look in To look at, the rest in Needs you", () => {
  expect([
    BOARD_CALL_REGIONS.map((region) => [
      region.id,
      region.title,
      region.component,
    ]),
    kindsIn("asks"),
    kindsIn("looks"),
  ]).toEqual([
    [
      ["asks", "Needs you", "needs-you"],
      ["looks", "To look at", "needs-you"],
    ],
    ["answer", "secret", "trouble"],
    ["look"],
  ]);
  expect(
    CALL_KINDS.every((kind) =>
      BOARD_CALL_REGIONS.some((region) =>
        callKindsOf(region.source).includes(kind),
      ),
    ),
  ).toBe(true);
  expect(CALL_REGIONS.look.kind).toBe("own");
});

test("every starter board that shows calls shows each kind once, from the one table", () => {
  const boards = Object.values(BOARD_COMPONENTS).filter((regions) =>
    regions.some((region) => region.component === "needs-you"),
  );
  boards.forEach((regions) =>
    expect(
      regions.filter((region) => region.component === "needs-you"),
    ).toEqual([...BOARD_CALL_REGIONS]),
  );
  expect(boards.length).toBe(5);
});

test("a call region is a source a board takes, and the source kept from before kinds shows every kind", () => {
  expect(
    BOARD_CALL_REGIONS.map(
      (region) =>
        addRegion(shippedBoard("blank").template, region, CATALOGUE).kind,
    ),
  ).toEqual(["template", "template"]);
  expect(callKindsOf(own("garden.asks"))).toEqual(CALL_KINDS);
});

test("a call region naming a kind there is not, or no kind, is refused, naming the kinds and the closest", () => {
  const added = (kinds: string) =>
    addRegion(
      shippedBoard("blank").template,
      {
        id: "looks",
        title: "To look at",
        component: "needs-you",
        source: { name: "garden.calls", params: { kinds } },
      },
      CATALOGUE,
    );
  expect([added("looks"), added("")]).toEqual([
    {
      kind: "refused",
      reasons: [
        'Region "looks": garden.calls shows the kinds answer, secret, look, trouble, written apart by one space. Not a kind: "looks"; the closest is look.',
      ],
    },
    {
      kind: "refused",
      reasons: ['Region "looks": garden.calls needs kinds. Missing: kinds.'],
    },
  ]);
});

test("a call region kept from before signIn went is still taken, and shows the kinds there are", () => {
  const kept = {
    id: "asks",
    title: "Needs you",
    component: "needs-you",
    source: {
      name: "garden.calls",
      params: { kinds: "answer secret signIn trouble" },
    },
  };
  expect([
    addRegion(shippedBoard("blank").template, kept, CATALOGUE).kind,
    callKindsOf(kept.source),
  ]).toEqual(["template", ["answer", "secret", "trouble"]]);
});

test("a region of one kind with a region of its own reads as that region, and any other as Needs you", () => {
  expect([
    callPlaceOf(["look"]).none,
    callPlaceOf(["answer"]).none,
    callPlaceOf(["look", "answer"]).none,
    callPlaceOf([]).none,
  ]).toEqual([
    "Nothing to look at.",
    "Nothing waits on you.",
    "Nothing waits on you.",
    "Nothing waits on you.",
  ]);
});
