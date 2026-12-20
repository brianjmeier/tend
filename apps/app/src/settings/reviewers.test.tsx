import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  LadderName,
  ProgramName,
  RoleId,
  TendyId,
  type TendyHosting,
} from "../../../../packages/protocol/src/index";
import { answered, fakeClient } from "../../../../packages/client/src/fake";
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake";
import type { Data, Tendy } from "../../../../packages/view/src/index";
import { hostingOf, Reviewers } from "./reviewers";

afterEach(cleanup);

const SEDGE = TendyId.spelled("t-still-sedge");

const HOSTING: TendyHosting = {
  displayName: "Alder",
  alive: true,
  role: RoleId.spelled("safety-reviewer"),
  pinned: null,
  ladders: [LadderName.spelled("default")],
  steps: [],
  worktree: false,
  facts: [],
  limit: null,
  usage: [],
  runsOn: {
    program: ProgramName.spelled("claude-code"),
    credential: null,
    model: "opus-mid",
    modelShown: "opus-mid",
    effort: null,
  },
  programs: [
    {
      name: ProgramName.spelled("claude-code"),
      kind: "claude-code",
      shown: "Claude Code",
    },
  ],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
};

const oneReviewer = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.filter(
    (one) => one.id !== TendyId.spelled("t-pale-rush"),
  ),
});

const drawn = (data: Data) => {
  const opened: TendyId[] = [];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "tendies.hosting": () => answered(HOSTING) },
  });
  const view = render(
    <Reviewers
      data={data}
      now={FIXTURE_NOW}
      hosting={hostingOf(client.call)}
      onOpen={(tendy) => void opened.push(tendy)}
    />,
  );
  return { view, opened };
};

test("Reviewers lists one row per reviewer, named for the Tendy it reviews, with where it runs, its program and model, and when it last judged", async () => {
  const { view } = drawn(oneReviewer(fixture()));
  const rows = view.getAllByRole("listitem");
  expect(rows.length).toBe(1);
  expect(rows[0]!.textContent).toContain("Fern");
  expect(rows[0]!.textContent).not.toContain("Alder");
  expect(rows[0]!.textContent).toContain("On this machine");
  expect(rows[0]!.textContent).toContain("Last judged");
  await waitFor(() =>
    expect(rows[0]!.textContent).toContain("Claude Code\u00a0· opus-mid"),
  );
});

test("a reviewer's press carries a glyph and opens its conversation", () => {
  const { view, opened } = drawn(oneReviewer(fixture()));
  const press = within(view.getByRole("listitem")).getByRole("button");
  expect(press.querySelector("svg")).not.toBeNull();
  fireEvent.click(press);
  expect(opened).toEqual([SEDGE]);
});

test("with no reviewer, one plain line says no Tendy is reviewed now", () => {
  const data = fixture();
  const { view } = drawn({
    ...data,
    tendies: data.tendies.filter((one) => one.helping === null),
  });
  expect([
    view.queryAllByRole("listitem").length,
    view.container.textContent,
  ]).toEqual([0, "No Tendy is reviewed now."]);
});

const withSedge = (data: Data, change: (sedge: Tendy) => Tendy): Data => ({
  ...data,
  tendies: data.tendies.map((one) => (one.id === SEDGE ? change(one) : one)),
});

const factsIn = (view: ReturnType<typeof render>): string =>
  view.getByRole("listitem").textContent ?? "";

test("a reviewer that is neither idle nor plainly working says its state in its row, so a stuck or long-quiet one is seen where reviewers are listed", () => {
  const seen = [
    { kind: "held", until: { kind: "checking" } } as const,
    { kind: "working", verb: "working", silentFor: 20 * 60_000 } as const,
    { kind: "working", verb: "judging a check", silentFor: null } as const,
    { kind: "idle" } as const,
  ].map((state) => {
    const { view } = drawn(
      withSedge(oneReviewer(fixture()), (sedge) => ({
        ...sedge,
        state: state as never,
      })),
    );
    const facts = factsIn(view);
    cleanup();
    return [
      facts.includes("Waiting for an agent"),
      facts.includes("Working · quiet 20 min"),
      facts.includes("orking"),
      facts.includes("dle"),
    ];
  });
  expect(seen).toEqual([
    [true, false, false, false],
    [false, true, true, false],
    [false, false, false, false],
    [false, false, false, false],
  ]);
});

test("a reviewer that has not judged since it started says so, never a time it judged", () => {
  const { view } = drawn(
    withSedge(oneReviewer(fixture()), (sedge) => ({
      ...sedge,
      activeAt: sedge.startedAt,
    })),
  );
  expect([
    factsIn(view).includes("Has not judged yet"),
    factsIn(view).includes("Last judged"),
  ]).toEqual([true, false]);
});

test("a reviewer moved to the next card while Settings is open shows the program and model it moved to", async () => {
  let hosting = HOSTING;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "tendies.hosting": () => answered(hosting) },
  });
  const first = withSedge(oneReviewer(fixture()), (sedge) => ({
    ...sedge,
    state: { kind: "held", until: { kind: "checking" } },
  }));
  const view = render(
    <Reviewers
      data={first}
      now={FIXTURE_NOW}
      hosting={hostingOf(client.call)}
      onOpen={() => {}}
    />,
  );
  await waitFor(() => expect(factsIn(view)).toContain("opus-mid"));
  hosting = {
    ...HOSTING,
    runsOn: {
      program: ProgramName.spelled("pi"),
      credential: null,
      model: "deepseek-v4",
      modelShown: "deepseek-v4",
      effort: null,
    },
    programs: [
      ...HOSTING.programs,
      { name: ProgramName.spelled("pi"), kind: "pi", shown: "Pi" },
    ],
  };
  const moved = withSedge(first, (sedge) => ({
    ...sedge,
    state: { kind: "working", verb: "judging a check", silentFor: null },
  }));
  await act(
    async () =>
      void view.rerender(
        <Reviewers
          data={moved}
          now={FIXTURE_NOW}
          hosting={hostingOf(client.call)}
          onOpen={() => {}}
        />,
      ),
  );
  await waitFor(() => expect(factsIn(view)).toContain("Pi\u00a0· deepseek-v4"));
});
