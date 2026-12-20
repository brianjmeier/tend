import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";

import {
  TendyId,
  type Json,
  type SourceRead,
} from "../../../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  LEASES_VALUE,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveCalling,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const LEASES = { name: "databases.leases", params: {} };

const homeReading = (data: Data, value: Json): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) =>
    tendy.parent === null
      ? {
          ...tendy,
          readings: [
            {
              source: LEASES,
              every: 60_000,
              read: {
                at: "2026-11-11T11:30:00.000Z",
                kind: "read" as const,
                value,
              },
            },
          ],
        }
      : tendy,
  ),
});

const unpressed = (data: Data): Data => {
  const value = LEASES_VALUE as {
    readonly from: string;
    readonly groups: Json;
    readonly items: readonly Record<string, Json>[];
  };
  return homeReading(data, {
    from: value.from,
    groups: value.groups,
    items: value.items.map((item) => ({ ...item, press: null })),
  });
};

test("Listed draws the rows a toolkit publishes for that region under the region's title, each whole on one line: the Tendy it is about, its state, where it is reached, then what it needs", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    unpressed(fixture()),
  );
  expect(view.getByRole("heading", { name: "Databases" })).toBeTruthy();
  expect(
    [...view.container.querySelectorAll("[data-list-row]")].map(
      (row) => row.textContent,
    ),
  ).toEqual([
    "Mossready127.0.0.1:54322database only",
    "FernWaiting for room: 8 of 8 are runningdatabase, API and sign-in",
  ]);
});

test("Listed says beside its title how many rows it holds, the same count as the rows it draws", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    unpressed(fixture()),
  );
  const heading = view.getByRole("heading", { name: "Databases" });
  expect([
    heading.nextElementSibling?.textContent,
    view.container.querySelectorAll("[data-list-row]").length,
  ]).toEqual(["2", 2]);
});

test("a list's source is not named again when its toolkit's name is the list's title, and is named by that name when it is not", () => {
  const same = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    unpressed(fixture()),
  ).view;
  const sameSaid = same.container.querySelector("section")?.textContent ?? "";
  cleanup();
  const value = LEASES_VALUE as {
    readonly groups: Json;
    readonly items: readonly Record<string, Json>[];
  };
  const other = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    homeReading(fixture(), {
      from: "Pull requests",
      groups: value.groups,
      items: value.items.map((item) => ({ ...item, press: null })),
    }),
  ).view;
  expect([
    sameSaid.split("Databases").length - 1,
    sameSaid.includes("from"),
    other.getByText("from Pull requests") !== null,
  ]).toEqual([1, false, true]);
});

test("pressing the Tendy a row is about opens that Tendy", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    unpressed(fixture()),
  );
  fireEvent.click(view.getByRole("button", { name: "Fern" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-fern") },
    },
  ]);
});

test("Listed shows its empty count once, keeping the refresh action", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    homeReading(fixture(), { from: "Databases", groups: [], items: [] }),
  );
  expect([
    view.queryByRole("heading", { name: "Databases" }) === null,
    view.queryByText("Nothing is listed here yet.") === null,
    view.queryByRole("button", { name: "Again" }) === null,
  ]).toEqual([false, true, false]);
});

test("an empty list is one quiet line, its title and a readable count, with no words that nothing is listed; a list with rows keeps its title's weight", () => {
  const classesOf = (view: ReturnType<typeof drawnLive>["view"]) => {
    const heading = view.getByRole("heading", { name: "Databases" });
    const seen = [
      heading.classList.contains("font-medium"),
      heading.nextElementSibling!.textContent,
      heading.nextElementSibling!.classList.contains("text-meta"),
    ];
    cleanup();
    return seen;
  };
  expect([
    classesOf(
      drawnLive(
        'root = Stack("stack", [Listed("databases")])',
        homeReading(fixture(), { from: "Databases", groups: [], items: [] }),
      ).view,
    ),
    classesOf(
      drawnLive(
        'root = Stack("stack", [Listed("databases")])',
        unpressed(fixture()),
      ).view,
    ),
  ]).toEqual([
    [true, "0", true],
    [false, "2", true],
  ]);
});

test("Listed of a region whose toolkit says its list is not here draws nothing at all", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    homeReading(fixture(), { from: "Databases", kind: "not here" }),
  );
  expect(view.container.textContent).toBe("");
});

test("Listed of a region the garden lacks yet draws nothing", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("landable")])',
    fixture(),
  );
  expect(view.container.textContent).toBe("");
});

const MINUTE = 60_000;

const stamp = (ms: number): string => new Date(ms).toISOString();

const withRead = (data: Data, read: SourceRead | null): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) =>
    tendy.parent === null
      ? {
          ...tendy,
          readings:
            read === null ? [] : [{ source: LEASES, every: MINUTE, read }],
        }
      : tendy,
  ),
});

const ROWS = { from: "Databases", groups: [], items: [] };

const ageOf = (view: ReturnType<typeof drawnLive>["view"]): string | null =>
  view.container.querySelector("[data-rows-age]")?.textContent ?? null;

const unheardSince = (data: Data, lastConnected: string | null): Data => ({
  ...data,
  machines: [
    {
      kind: "here",
      machine: "local",
      newHome: { kind: "offered" },
      unreached: null,
    },
    {
      kind: "notConnected",
      machine: "devbox",
      lastConnected,
      reach: { kind: "trying" },
      redials: true,
    },
  ],
  tendies: data.tendies.map((tendy) =>
    tendy.parent === null ? { ...tendy, machine: "devbox" } : tendy,
  ),
});

test("a list whose machine is heard says nothing of its age, however long ago its rows changed", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    withRead(fixture(), {
      kind: "read",
      value: ROWS,
      at: stamp(FIXTURE_NOW - 30 * MINUTE),
    }),
  );
  expect(ageOf(view)).toBeNull();
});

test("a list whose machine has not answered for more than twice its every names the machine and since when, in the person's clock, and claims no read time", () => {
  const read: SourceRead = {
    kind: "read",
    value: ROWS,
    at: stamp(FIXTURE_NOW - 30 * MINUTE),
  };
  const within = ageOf(
    drawnLive(
      'root = Stack("stack", [Listed("databases")])',
      unheardSince(withRead(fixture(), read), stamp(FIXTURE_NOW - 2 * MINUTE)),
    ).view,
  );
  cleanup();
  const past = ageOf(
    drawnLive(
      'root = Stack("stack", [Listed("databases")])',
      unheardSince(withRead(fixture(), read), stamp(FIXTURE_NOW - 3 * MINUTE)),
    ).view,
  );
  cleanup();
  const never = ageOf(
    drawnLive(
      'root = Stack("stack", [Listed("databases")])',
      unheardSince(withRead(fixture(), read), null),
    ).view,
  );
  expect([within, past, never]).toEqual([
    null,
    "devbox has not answered since 11:27 AM.",
    "devbox has not answered yet.",
  ]);
});

test("a list whose read failed keeps its rows and says when it last read and since when it could not, in the source's own words", () => {
  const value = LEASES_VALUE as {
    readonly from: string;
    readonly groups: Json;
    readonly items: readonly Record<string, Json>[];
  };
  const kept: SourceRead = {
    kind: "kept",
    value: {
      from: value.from,
      groups: value.groups,
      items: value.items.map((item) => ({ ...item, press: null })),
    },
    at: "2026-11-11T11:02:00.000Z",
    why: "the shelf is locked",
    since: "2026-11-11T11:20:00.000Z",
    rests: null,
  };
  const { view } = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    withRead(fixture(), kept),
  );
  expect([
    ageOf(view),
    view.container.querySelectorAll("[data-list-row]").length,
  ]).toEqual([
    "Read 11:02 AM. Could not read since 11:20 AM: the shelf is locked",
    2,
  ]);
});

test("a list that never read says so in words, and nothing as if it were read and empty; one whose every read failed draws its heading and says it has not read and why", () => {
  const never = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    withRead(fixture(), null),
  ).view;
  const neverSaid = [
    never.queryByText("Nothing has arrived here yet.") !== null,
    never.queryByText("Nothing is listed here yet."),
  ];
  cleanup();
  const failed = drawnLive(
    'root = Stack("stack", [Listed("databases")])',
    withRead(fixture(), {
      kind: "failed",
      why: "the shelf is locked",
      since: "2026-11-11T11:20:00.000Z",
      rests: null,
    }),
  ).view;
  expect([
    ...neverSaid,
    ageOf(failed),
    failed.getByRole("heading", { name: "Databases" }) !== null,
  ]).toEqual([
    true,
    null,
    "Not read yet. Could not read since 11:20 AM: the shelf is locked",
    true,
  ]);
});

test("Again on the list's head asks its source to be read now, and under a rest says until when, in the person's clock, and reads nothing", async () => {
  const asked: Json[] = [];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "boards.again": (input: Json) => (
        asked.push(input),
        answered({ kind: "resting", until: "2026-11-11T11:40:00.000Z" })
      ),
    },
  });
  const { view } = drawnLiveCalling(
    'root = Stack("stack", [Listed("databases")])',
    withRead(fixture(), { kind: "read", value: ROWS, at: stamp(FIXTURE_NOW) }),
    client.call,
  );
  fireEvent.click(view.getByRole("button", { name: "Again" }));
  await waitFor(() =>
    expect(view.container.querySelector("[data-again-said]")?.textContent).toBe(
      "Databases asked to rest until 11:40 AM; it reads again by itself then.",
    ),
  );
  expect(asked).toEqual([{ board: { kind: "home" }, source: LEASES }]);
});
