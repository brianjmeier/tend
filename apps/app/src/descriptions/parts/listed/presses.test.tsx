import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  TendyId,
  type Press,
  type RowAsks,
} from "../../../../../../packages/protocol/src/index";
import {
  fixture,
  FIXTURE_NOW,
  LEASES,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnWith,
  portsFor,
} from "../../../../test-support/descriptions/ports";
import { recordedPresses } from "../../../../test-support/descriptions/seen-live";
import { GARDEN_IN_VIEW } from "../../live";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");

const opening = (pr: number): Press => ({
  label: `Open #${pr}`,
  tool: "pulls.open",
  input: { pr },
  open: [],
  glyph: "play",
});

const reading = (
  rows: readonly {
    readonly id: string;
    readonly press: Press | null;
    readonly asks?: RowAsks;
  }[],
): Data => {
  const items = rows.map((row) => ({
    id: row.id,
    title: `Pull request ${row.id}`,
    end: "",
    word: null,
    tone: "plain",
    press: row.press,
    asks: row.asks ?? null,
    group: "made up",
    tags: [],
    progress: null,
  }));
  const data = fixture();
  return {
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === JUNIPER
        ? {
            ...each,
            readings: [
              {
                source: { name: LEASES, params: {} },
                read: {
                  kind: "read",
                  value: {
                    from: "made up",
                    groups: [{ name: "made up", waits: false }],
                    items,
                  },
                },
              },
            ],
          }
        : each,
    ),
  } as Data;
};

const listed = (text: string, data: Data, script: Script): HTMLElement => {
  const call = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [],
  }).call;
  return drawnWith(
    text,
    portsFor(
      { data, now: FIXTURE_NOW, here: JUNIPER, inView: GARDEN_IN_VIEW },
      recordedPresses(call).presses,
      () => {},
    ),
  ).container;
};

const LISTED = 'root = Stack("stack", [Listed("databases")])';

const ROWS = [
  { id: "#12", press: opening(12) },
  { id: "#9", press: null },
  { id: "#14", press: opening(14) },
];

const buttonNamed = (shownOn: HTMLElement, label: string): HTMLButtonElement =>
  [...shownOn.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  )!;

const pressesOf = (shownOn: HTMLElement) =>
  [...shownOn.querySelectorAll("[data-list-row]")].map((row) => [
    row.getAttribute("data-list-row"),
    row.querySelector("[data-press] bdi")?.textContent ?? null,
    row.querySelector("[data-runs]")?.textContent ?? null,
  ]);

describe("a press on a row of a list a toolkit's source reads", () => {
  test("shows the source's label and under it, in Tend's words, the tool and the input it runs; a row with no press shows none, in Listed and in Region alike", () => {
    const rows = [
      ["#12", "Open #12", 'Runs pulls.open with {"pr":12}'],
      ["#9", null, null],
      ["#14", "Open #14", 'Runs pulls.open with {"pr":14}'],
    ];
    expect(pressesOf(listed(LISTED, reading(ROWS), {}))).toEqual(rows);
    cleanup();
    expect(
      pressesOf(
        listed(
          'root = Stack("stack", [Region("databases")])',
          reading(ROWS),
          {},
        ),
      ),
    ).toEqual(rows);
  });

  test("sends boards.press with Home's board, the list's region, the row's place among the list's presses, its label, its tool and its input", async () => {
    const sent: unknown[] = [];
    const script: Script = {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { opened: 14 } });
      },
    };
    fireEvent.click(
      buttonNamed(listed(LISTED, reading(ROWS), script), "Open #14"),
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent).toEqual([
      {
        board: { kind: "home" },
        region: "databases",
        at: 1,
        label: "Open #14",
        tool: "pulls.open",
        input: { pr: 14 },
      },
    ]);
  });

  test("a refused press shows the refusal's words under it, in its row", async () => {
    const shownOn = listed(
      LISTED,
      reading([{ id: "#12", press: opening(12) }]),
      {
        "boards.press": () =>
          answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "it was drawn again since, so press it again from the board",
            },
          }),
      },
    );
    fireEvent.click(buttonNamed(shownOn, "Open #12"));
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-list-row='#12'] [data-press-refused]")
          ?.textContent,
      ).toBe("it was drawn again since, so press it again from the board"),
    );
  });

  test("a row's press keeps a finger's height on a touch screen and wraps whole", () => {
    const button = listed(
      LISTED,
      reading([{ id: "#12", press: opening(12) }]),
      {},
    ).querySelector("[data-list-row] button")!;
    expect([
      button.className.includes("touch:min-h-11"),
      button.className.includes("whitespace-normal"),
    ]).toEqual([true, true]);
  });
});

test("a confirmation cannot submit a replacement input in the same row", async () => {
  const sent: unknown[] = [];
  const { call } = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { opened: 12 } });
      },
    },
  });
  const { presses } = recordedPresses(call);
  const row = (id: string) => {
    const data = reading([
      {
        id: "#12",
        press: { ...opening(12), input: { id } },
        asks: { question: "Open it?", says: "Open this version." },
      },
    ]);
    return portsFor(
      { data, now: FIXTURE_NOW, here: JUNIPER, inView: GARDEN_IN_VIEW },
      presses,
      () => {},
    );
  };
  const view = drawnWith(LISTED, row("first"));
  fireEvent.click(buttonNamed(view.container, "Open #12"));
  const dialog = view.getByRole("alertdialog");
  view.redraw(LISTED, row("first"));
  expect(view.getByRole("alertdialog") === dialog).toBe(true);
  view.redraw(LISTED, row("second"));
  await act(async () => {
    fireEvent.submit(dialog);
  });
  expect(sent).toEqual([]);
  expect(view.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(buttonNamed(view.container, "Open #12"));
  fireEvent.submit(view.getByRole("alertdialog"));
  await waitFor(() =>
    expect(sent).toMatchObject([{ input: { id: "second" } }]),
  );
});
