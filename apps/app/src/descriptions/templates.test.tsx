import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import {
  lockedBoard,
  TendyId,
  ToolkitId,
} from "../../../../packages/protocol/src/index";
import { LANGUAGE_OF } from "../../../../packages/kit/src/kit";
import { placedIn } from "../../../../packages/kit/src/language";
import buildAndLand from "../../../../toolkits/build-and-land/index";
import type { Data } from "../../../../packages/view/src/index";
import {
  fixture,
  FIXTURE_NOW,
  GARDEN_DESCRIPTION,
  HOME_DESCRIPTION,
  LEAD_DESCRIPTION,
  SNOOZED_DESCRIPTION,
} from "../../../../packages/view/src/fake";
import {
  GARDEN_TEMPLATE,
  HOME_TEMPLATE,
  LEAD_TEMPLATE,
  SNOOZED_TEMPLATE,
} from "../../../../toolkits/board/index";
import reviewers from "../../../../toolkits/reviewers/index";
import swarm from "../../../../toolkits/swarm/index";
import { formOf } from "../../../../toolkits/reviewers/manual";
import {
  authorsBoard,
  NO_AUTHORS,
} from "../../../../toolkits/reviewers/authors";
import { coveredBy } from "./covered";
import { GARDEN_IN_VIEW } from "./live";
import { drawnWith, portsFor } from "../../test-support/descriptions/ports";
import {
  drawnLiveAt,
  recordedPresses,
} from "../../test-support/descriptions/seen-live";

afterEach(cleanup);

const WREN = TendyId.spelled("t-tidal-wren");

test("the test gardens carry what the daemon hands a garden before its Tendy writes one: Home's template on Home, the snoozed template on the Backyard and its role's board template on every other", () => {
  expect([
    HOME_DESCRIPTION,
    GARDEN_DESCRIPTION,
    LEAD_DESCRIPTION,
    SNOOZED_DESCRIPTION,
  ]).toEqual([HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE, SNOOZED_TEMPLATE]);
  expect(
    fixture().descriptions.map((one) => one.text === HOME_DESCRIPTION),
  ).toEqual(fixture().tendies.map((one) => one.parent === null));
});

test("no template Tend ships names Details, a part that draws nothing", () => {
  expect(
    [HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE].filter((one) =>
      one.includes("Details("),
    ),
  ).toEqual([]);
});

for (const [name, template] of Object.entries({
  ...reviewers.templates,
  ...buildAndLand.templates,
  ...swarm.templates,
})) {
  test(`the ${name} board keeps growing regions on the question canvas so they cannot squeeze it below the pane`, () => {
    const root = placedIn(LANGUAGE_OF.garden.parse(template).root);
    const children = root?.props.children;
    if (!Array.isArray(children)) throw new Error("missing board");
    expect(children.map((child) => placedIn(child)?.part)).toEqual([
      "Head",
      "Conversation",
    ]);
    const cards = placedIn(children[1])?.props.children;
    if (!Array.isArray(cards)) throw new Error("missing question canvas");
    expect(placedIn(cards[0])?.part).toBe("Asks");
    expect(
      cards.some((one) =>
        ["Region", "Columns"].includes(placedIn(one)?.part ?? ""),
      ),
    ).toBe(true);
  });
}

const wrenHolding = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((each) =>
    each.id === WREN
      ? {
          ...each,
          holds: {
            toolkits: [
              {
                toolkit: ToolkitId.spelled("follow-ups"),
                name: "Follow-ups",
                from: [{ kind: "garden", at: TendyId.spelled("t-moss") }],
              },
            ],
            listeners: [],
            looking: { kind: "looks" },
          },
        }
      : each,
  ),
});

const regionsIn = (container: HTMLElement): readonly string[] =>
  [
    ...container.querySelectorAll(
      "section[aria-label], section[aria-labelledby]",
    ),
  ].map(
    (one) =>
      one.getAttribute("aria-label") ??
      document.getElementById(one.getAttribute("aria-labelledby") ?? "")
        ?.textContent ??
      "",
  );

test("a lead's template draws no state region under the head, its Tendies' work and what they hold in its body, and counts them by role nowhere", () => {
  const { view } = drawnLiveAt(
    LEAD_TEMPLATE,
    wrenHolding(fixture()),
    TendyId.spelled("t-moss"),
  );
  const regions = regionsIn(view.container);
  expect([
    regions.includes("State"),
    regions.includes("Working here"),
    regions.includes("Always running"),
    regions.includes("Held here"),
  ]).toEqual([false, true, false, true]);
});

test("a lead's template draws the pages its Tendy wrote before the Tendies working in its garden", () => {
  const { view } = drawnLiveAt(
    LEAD_TEMPLATE,
    fixture(),
    TendyId.spelled("t-moss"),
  );
  const page = view.container.querySelector('[data-region-part="plan"]')!;
  const working = view.container.querySelector(
    'section[aria-label="Working here"]',
  )!;
  expect(
    page.compareDocumentPosition(working) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test("a worker's template draws no state region under the head and draws what it holds in its body", () => {
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, wrenHolding(fixture()), WREN);
  const regions = regionsIn(view.container);
  expect([regions.includes("State"), regions.includes("Held here")]).toEqual([
    false,
    true,
  ]);
});

const wrenListening = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((each) =>
    each.id === WREN
      ? {
          ...each,
          holds: {
            toolkits: [],
            listeners: [
              {
                of: { kind: "role", id: "watch" },
                every: 60_000,
                looked: new Date(FIXTURE_NOW - 10 * 60_000).toISOString(),
                acted: null,
                failed: {
                  at: new Date(FIXTURE_NOW - 5 * 60_000).toISOString(),
                  what: "crashed",
                  why: "the pull request is gone",
                },
              },
            ],
            looking: { kind: "looks" },
          },
        }
      : each,
  ),
});

test("a worker's board shows its listeners and their last failure with nothing opened", () => {
  const { view } = drawnLiveAt(GARDEN_TEMPLATE, wrenListening(fixture()), WREN);
  const held = within(view.getByRole("region", { name: "Held here" }));
  expect([
    held.queryByText("Fixer · watch") !== null,
    held.queryByText("5m ago it crashed: the pull request is gone") !== null,
    view.queryByRole("dialog"),
  ]).toEqual([true, true, null]);
});

test("a Fixer is handed the garden's template, whose head offers Open terminal at its end", () => {
  const handed = fixture().descriptions.find((one) => one.tendy === WREN)?.text;
  const { view, seen } = drawnLiveAt(GARDEN_TEMPLATE, fixture(), WREN);
  fireEvent.click(view.getByRole("button", { name: "Open terminal" }));
  expect([handed === GARDEN_TEMPLATE, seen.acts]).toEqual([
    true,
    [{ kind: "open", subject: { kind: "terminal", tendy: WREN } }],
  ]);
});

test("no template Tend ships names Answered, and Home's head holds no Details: the answered questions are reached from More on every board", () => {
  expect([
    [HOME_TEMPLATE, GARDEN_TEMPLATE, LEAD_TEMPLATE].filter((one) =>
      one.includes("Answered("),
    ),
    HOME_TEMPLATE.includes("More("),
  ]).toEqual([[], false]);
});

test("Reviews keeps the request and queue on the canvas, opens rules separately and confirms before sending the typed PR", async () => {
  const data = fixture();
  const readings = Object.entries({
    manual: formOf([]),
    pulls: { from: "orchard/shed", groups: [], items: [] },
    authors: authorsBoard(NO_AUTHORS, []),
  }).map(([name, value]) => ({
    source: { name: `reviewers.${name}`, params: {} },
    every: 60_000,
    read: {
      kind: "read" as const,
      value,
      at: new Date(FIXTURE_NOW).toISOString(),
    },
  }));
  const board = lockedBoard({
    id: "reviewers.desk",
    regions: reviewers.components.desk!.regions,
  });
  const garden = {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.parent === null ? { ...tendy, board, readings } : tendy,
    ),
  };
  const client = fakeClient({
    live: [],
    stream: [],
    reachable: true,
    script: {
      "boards.fields": () =>
        answered([
          {
            name: "pr",
            required: true,
            says: "#123 or GitHub URL",
            takes: { kind: "text" },
          },
        ]),
      "boards.press": () => answered({ kind: "done", done: { queued: true } }),
    },
  });
  const text = reviewers.templates.desk!;
  const ports = portsFor(
    {
      data: garden,
      here: TendyId.spelled("t-juniper"),
      now: FIXTURE_NOW,
      inView: GARDEN_IN_VIEW,
    },
    recordedPresses(client.call).presses,
    () => {},
  );
  const view = drawnWith(text, { ...ports, covered: coveredBy(text) });
  const canvas = within(
    view.container.querySelector<HTMLElement>("[data-conversation]")!,
  );
  const field = await canvas.findByRole("textbox", {
    name: "PR number or GitHub link",
  });
  expect(canvas.getByRole("heading", { name: "Pull requests" })).toBeTruthy();
  expect(view.queryByText("PR approval rules by author")).toBeNull();
  fireEvent.click(canvas.getByRole("button", { name: "Approval rules" }));
  const sheet = within(view.getByRole("dialog", { name: "Approval rules" }));
  expect(sheet.getByText("PR approval rules by author")).toBeTruthy();
  fireEvent.click(sheet.getByRole("button", { name: /Close/ }));
  fireEvent.change(field, { target: { value: "#123" } });
  fireEvent.click(canvas.getByRole("button", { name: "Review PR" }));
  const sent = () => client.calls.filter(({ name }) => name === "boards.press");
  expect(sent()).toEqual([]);
  const confirm = within(view.getByRole("alertdialog"));
  fireEvent.click(confirm.getByRole("button", { name: "Review PR" }));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]!.input).toMatchObject({
    region: "manual",
    tool: "reviewers.request",
    input: { pr: "#123" },
  });
});
