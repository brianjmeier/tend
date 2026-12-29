import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  ComponentId,
  lockedBoard,
  RegionId,
  TendyId,
  type Region,
} from "../../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveAt,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import {
  drawnWith,
  portsFor,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import { GARDEN_IN_VIEW } from "../../live";
import { WINDOW_REACH } from "../../../kit/offered";
import { offeredBy } from "../../../../../../packages/view/src/offered";
import { PHONE_CALLS } from "../../../../../../packages/protocol/src/phone";
import { KIT_VERSION } from "../../../../../../packages/kit/src/version";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const linkedChild = (
  component: string,
  params: Record<string, string>,
  regions: readonly Region[] = [],
): Data => {
  const data = fixture();
  const child = TendyId.spelled("t-moss");
  const id = ComponentId.spelled(component);
  return {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === child
        ? { ...one, parent: FERN, board: lockedBoard({ id: "child", regions }) }
        : one.id === FERN
          ? {
              ...one,
              board: lockedBoard({
                id: "parent",
                regions: [
                  {
                    id: "progress",
                    title: null,
                    component: id,
                    params: { garden: child, ...params },
                  },
                ],
              }),
              components: [
                {
                  id,
                  params: ["garden", ...Object.keys(params)],
                  regions: [],
                  troubles: [],
                },
              ],
            }
          : one,
    ),
  };
};

test.each(["bound-list", "bound-graph"] as const)(
  "phone offers remove unavailable controls from a nested linked %s while keeping its content and origin",
  (component) => {
    const leaf: Region = {
      id: "feed",
      title: "Reviews",
      component,
      source: { name: "reviews.feed", params: {} },
    };
    const wrapper = ComponentId.spelled("reviews.queue");
    const initial = linkedChild("board.link", { region: "queue" }, [
      { id: "queue", title: "Reviews", component: wrapper },
    ]);
    const data: Data = {
      ...initial,
      tendies: initial.tendies.map((one): Data["tendies"][number] =>
        one.id !== "t-moss"
          ? one
          : {
              ...one,
              components: [
                { id: wrapper, params: [], regions: [leaf], troubles: [] },
              ],
              readings: [
                {
                  source: { name: "reviews.feed", params: {} },
                  every: 60_000,
                  read: {
                    kind: "read",
                    at: "2026-11-11T11:02:00.000Z",
                    value:
                      component === "bound-list"
                        ? {
                            from: "Reviews",
                            items: [
                              {
                                id: "review",
                                title: "Ready to review",
                                end: "",
                                word: null,
                                tone: "plain",
                                press: {
                                  label: "Open review",
                                  tool: "reviews.open",
                                  input: {},
                                  open: [],
                                  glyph: null,
                                },
                                also: {
                                  label: "Dismiss review",
                                  tool: "reviews.dismiss",
                                  input: {},
                                  open: [],
                                  glyph: null,
                                },
                              },
                            ],
                          }
                        : {
                            name: "Reviews",
                            none: "No reviews",
                            nodes: [
                              ["review", "Ready to review", "", "", "", ""],
                            ],
                            edges: [],
                          },
                  },
                },
              ],
            },
      ),
    };
    const recorded = recordedPresses(UNSCRIPTED);
    const ports = portsFor(
      { data, now: FIXTURE_NOW, here: FERN, inView: GARDEN_IN_VIEW },
      recorded.presses,
      () => {},
    );
    const text = 'root = Stack("stack", [Region("progress")])';
    const view = drawnWith(text, ports);
    expect(view.getByRole("button", { name: "Again" })).toBeTruthy();
    if (component === "bound-list")
      expect(view.getByRole("button", { name: "Open review" })).toBeTruthy();
    view.redraw(text, {
      ...ports,
      window: {
        ...ports.window,
        granted: {
          ...WINDOW_REACH,
          offered: offeredBy((name) => PHONE_CALLS.has(name)),
        },
      },
    });
    expect(view.queryByRole("button", { name: "Again" })).toBeNull();
    expect(view.queryByRole("button", { name: "Open review" })).toBeNull();
    expect(view.queryByRole("button", { name: "Dismiss review" })).toBeNull();
    expect(view.getByText("Ready to review")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Open Moss · Reviews" }));
    expect(recorded.seen).toEqual([
      {
        kind: "open",
        subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
      },
    ]);
  },
);

test("a named note renders only the child's read-only content, follows replacement and disappearance, and opens active notes at their original child", async () => {
  const child = TendyId.spelled("t-moss");
  const data = linkedChild("board.note-link", { note: "build-plan" });
  const withNote = (body: string): Data => ({
    ...data,
    descriptions: [
      {
        tendy: child,
        kit: KIT_VERSION,
        text: `root = Stack("stack", [buildPlan])\nbuildPlan = Card([Title("Build plan"), ${body}])`,
      },
    ],
  });
  const text = 'root = Stack("stack", [Region("progress")])';
  const { view, seen, showing } = drawnLiveAt(
    text,
    withNote('Markdown("First slice ready")'),
    FERN,
  );
  expect(view.getByText("First slice ready")).toBeTruthy();
  expect(
    view.getByRole("button", { name: "Open Moss · Build plan" }),
  ).toBeTruthy();
  await act(async () =>
    showing(text, withNote('Markdown("All slices ready")')),
  );
  expect(view.queryByText("First slice ready")).toBeNull();
  expect(view.getByText("All slices ready")).toBeTruthy();
  await act(async () => showing(text, { ...data, descriptions: [] }));
  expect(view.queryByText("All slices ready")).toBeNull();
  expect(view.getByText(/no longer has this named note/)).toBeTruthy();
  await act(async () =>
    showing(
      text,
      withNote('Fact("work", "Work", "garden.status", "", "state")'),
    ),
  );
  expect(view.getByText(/Open the child garden for this note/)).toBeTruthy();
  await act(async () =>
    showing(text, withNote('Press("Start", "play", @Do("Start the build"))')),
  );
  expect(view.queryByRole("button", { name: "Start" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: /^Open Moss/ }));
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: child } },
  ]);
  expect(seen.said).toEqual([]);
});

test("Region draws one region of the garden in view as its board draws it: Needs you with its waiting calls", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Region("asks")])',
    fixture(),
    TendyId.spelled("t-reed"),
  );
  expect(view.getByRole("heading", { name: /Needs you/ })).toBeTruthy();
  expect(view.container.querySelectorAll("[data-waiting-call]").length).toBe(2);
});

const proposalCard = (view: { container: HTMLElement }) =>
  view.container
    .querySelector("[data-proposal]")!
    .closest<HTMLElement>("[data-card]")!;

test("Region shows each change proposed to it in its card as the board would stand, and its bar holds no Keep, no Drop and no Delete while a change waits: the change is answered on its proposer's card", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Region("canvas")])',
    fixture(),
    FERN,
  );
  const proposal = view.container.querySelector("[data-proposal]")!;
  const card = proposalCard(view);
  fireEvent.click(card);
  const bar = within(
    view.getByRole("toolbar", { name: "What you can do with Page" }),
  );
  expect([
    proposal.textContent,
    bar.getAllByRole("button").map((press) => press.getAttribute("aria-label")),
  ]).toEqual(['Proposed by Fern · removes "Page"', ["Comment on Page"]]);
});

test("Region's bar on a region drawn in deletes what is drawn: Delete sends the erase of the drawing in that region, the same erase an agent's board.erase makes", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Region("plan")])',
    fixture(),
    TendyId.spelled("t-moss"),
  );
  fireEvent.click(
    view.container.querySelector<HTMLElement>('[data-card="plan"]')!,
  );
  fireEvent.click(view.getByRole("button", { name: /^Delete / }));
  expect(seen.acts).toEqual([
    {
      kind: "erase",
      tendy: TendyId.spelled("t-moss"),
      card: { kind: "drawn", region: RegionId.spelled("plan") },
    },
  ]);
});

test("Region's bar on a region with nothing drawn in it deletes the region: Delete sends the erase of that region", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Region("asks")])',
    fixture(),
    TendyId.spelled("t-reed"),
  );
  fireEvent.click(
    view.container.querySelector<HTMLElement>('[data-card="asks"]')!,
  );
  fireEvent.click(view.getByRole("button", { name: /^Delete / }));
  expect(seen.acts).toEqual([
    {
      kind: "erase",
      tendy: TendyId.spelled("t-reed"),
      card: { kind: "region", region: RegionId.spelled("asks") },
    },
  ]);
});

test("Region lists each change waiting on one region on its card", () => {
  const given = fixture();
  const twice: Data = {
    ...given,
    tendies: given.tendies.map((one) =>
      one.id === FERN
        ? {
            ...one,
            board: {
              ...one.board,
              proposals: [
                ...one.board.proposals,
                { ...one.board.proposals[0]!, id: "p-pairing-2" },
              ],
            },
          }
        : one,
    ),
  };
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Region("canvas")])',
    twice,
    FERN,
  );
  expect(
    [...view.container.querySelectorAll("[data-proposal]")].map((one) =>
      one.getAttribute("data-proposal"),
    ),
  ).toEqual(["p-pairing-1", "p-pairing-2"]);
});

test("Region of a region the garden lacks draws nothing", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Region("canvas")])',
    fixture(),
  );
  expect(view.container.textContent).toBe("");
});

test("Region's press sends the board's press as an act of the garden in view, with its place, its label, its tool and its input", async () => {
  const data = fixture();
  const ping = {
    kind: "press",
    label: "Ping",
    tool: "pr.ping",
    input: { pr: 7 },
    open: [],
    glyph: null,
  } as const;
  const pressing: Data = {
    ...data,
    drawn: data.drawn.map((one) =>
      one.region === "plan"
        ? { ...one, view: { kind: "stack", items: [ping] } }
        : one,
    ),
  };
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Region("plan")])',
    pressing,
    TendyId.spelled("t-moss"),
  );
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Ping" })),
  );
  expect(
    seen.acts.map((one) =>
      one.kind === "pressBoard"
        ? [one.on, one.press.at, one.press.label, one.press.tool, one.input]
        : one.kind,
    ),
  ).toEqual([
    [
      { board: { kind: "tendy", tendy: "t-moss" }, region: "plan" },
      0,
      "Ping",
      "pr.ping",
      { pr: 7 },
    ],
  ]);
});

test("a board's conversation region draws no box, since the talk is drawn in the frame's foot, and the regions around it draw as before", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Region("canvas"), Region("conversation"), Region("plan")])',
    fixture(),
    TendyId.spelled("t-moss"),
  );
  const parts = [...view.container.querySelectorAll("[data-region-part]")];
  expect(
    parts.map((part) => [
      part.getAttribute("data-region-part"),
      part.childElementCount > 0,
    ]),
  ).toEqual([
    ["canvas", true],
    ["conversation", false],
    ["plan", true],
  ]);
  expect(view.getAllByRole("heading", { name: "Plan" }).length).toBeGreaterThan(
    0,
  );
});

test("a linked toolkit component renders the child's rows and attributes its press to the child region", async () => {
  const data = fixture();
  const parent = TendyId.spelled("t-juniper");
  const child = TendyId.spelled("t-moss");
  const source = data.tendies.find((one) => one.id === parent)!;
  const component = ComponentId.spelled("reviews.progress");
  const link = ComponentId.spelled("board.link");
  const linked: Data = {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === parent
        ? {
            ...one,
            board: lockedBoard({
              id: "parent",
              regions: [
                {
                  id: "child",
                  title: null,
                  component: link,
                  params: { garden: child, region: "reviews" },
                },
              ],
            }),
            components: [
              {
                id: link,
                params: ["garden", "region"],
                regions: [],
                troubles: [],
              },
            ],
          }
        : one.id === child
          ? {
              ...one,
              parent,
              board: lockedBoard({
                id: "child",
                regions: [{ id: "reviews", title: "Reviews", component }],
              }),
              readings: source.readings!.map((reading) => ({
                ...reading,
                read: {
                  kind: "read",
                  at: null,
                  value: {
                    from: "Reviews",
                    items: [
                      {
                        id: "review",
                        title: "Review ready",
                        end: "database only",
                        word: null,
                        tone: "plain",
                        press: {
                          label: "Open review",
                          tool: "reviews.open",
                          input: {},
                          open: [],
                          glyph: null,
                        },
                      },
                    ],
                  },
                },
              })),
              components: [
                {
                  id: component,
                  params: [],
                  regions: [
                    source.board.template.regions.find(
                      (region) => region.id === "databases",
                    )!,
                  ],
                  troubles: [],
                },
              ],
            }
          : one,
    ),
  };
  const { view, seen, showing } = drawnLiveAt(
    'root = Stack("stack", [Region("child")])',
    linked,
    parent,
  );
  expect(
    view.getByRole("button", { name: "Open Moss · Reviews" }),
  ).toBeTruthy();
  expect(view.getAllByText("database only").length).toBeGreaterThan(0);
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Open review" })),
  );
  expect(
    seen.acts.filter((one) => one.kind === "pressBoard").map((one) => one.on),
  ).toEqual([
    {
      board: { kind: "tendy", tendy: child },
      region: RegionId.spelled("reviews"),
    },
  ]);
  fireEvent.click(view.getByRole("button", { name: "Open Moss · Reviews" }));
  expect(seen.acts.at(-1)).toEqual({
    kind: "open",
    subject: { kind: "tendy", tendy: child },
  });
  const description = 'root = Stack("stack", [Region("child")])';
  const updated: Data = {
    ...linked,
    tendies: linked.tendies.map((one) =>
      one.id === child
        ? {
            ...one,
            readings: one.readings!.map((reading) => ({
              ...reading,
              read: {
                kind: "read",
                at: null,
                value: {
                  from: "Reviews",
                  items: [
                    {
                      id: "review",
                      title: "Review merged",
                      end: "",
                      word: null,
                      tone: "plain",
                      press: null,
                    },
                  ],
                },
              },
            })),
          }
        : one,
    ),
  };
  await act(async () => showing(description, updated));
  expect(view.getByText("Review merged")).toBeTruthy();
  expect(view.queryByText("Review ready")).toBeNull();
  await act(async () =>
    showing(description, {
      ...updated,
      tendies: updated.tendies.filter((one) => one.id !== child),
    }),
  );
  expect(view.queryByText("Review merged")).toBeNull();
  expect(view.getByText(/missing or archived/)).toBeTruthy();
  await act(async () => showing(description, { ...updated }));
  expect(view.getByText("Review merged")).toBeTruthy();
  await act(async () =>
    showing(description, {
      ...updated,
      tendies: updated.tendies.map((one) =>
        one.id === parent
          ? { ...one, board: lockedBoard({ id: "parent", regions: [] }) }
          : one,
      ),
    }),
  );
  expect(view.queryByText("Review merged")).toBeNull();
});

test("the child plan stays live and Delete removes only its link", async () => {
  const data = fixture();
  const child = TendyId.spelled("t-moss");
  const component = ComponentId.spelled("board.link");
  const board = lockedBoard({
    id: "overview",
    regions: [
      {
        id: "progress",
        title: null,
        component,
        params: { garden: child, region: "plan" },
      },
    ],
  });
  const linked: Data = {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === child
        ? { ...one, parent: FERN }
        : one.id === FERN
          ? {
              ...one,
              board,
              components: [
                ...one.components,
                {
                  id: component,
                  params: ["garden", "region"],
                  regions: [],
                  troubles: [],
                },
              ],
            }
          : one,
    ),
  };
  const text = 'root = Stack("stack", [Region("progress")])';
  const { view, seen, showing } = drawnLiveAt(text, linked, FERN);
  expect(view.getByText("2 of 6 slices shipped.")).toBeTruthy();
  await act(async () =>
    showing(text, {
      ...linked,
      drawn: linked.drawn.map((one) =>
        one.by === child && one.region === "plan"
          ? { ...one, view: { kind: "prose", markdown: "All six shipped." } }
          : one,
      ),
    }),
  );
  expect(view.getByText("All six shipped.")).toBeTruthy();
  expect(view.queryByText("2 of 6 slices shipped.")).toBeNull();
  fireEvent.click(
    view.container.querySelector<HTMLElement>('[data-card="progress"]')!,
  );
  fireEvent.click(view.getByRole("button", { name: /^Delete / }));
  expect(seen.acts).toEqual([
    {
      kind: "erase",
      tendy: FERN,
      card: { kind: "region", region: RegionId.spelled("progress") },
    },
  ]);
});
