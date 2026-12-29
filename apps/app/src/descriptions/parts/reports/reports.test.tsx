import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import { BuildId } from "../../../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  linkDownFixture,
} from "../../../../../../packages/view/src/fake";
import { homeOf } from "../../../../../../packages/view/src/index";
import { seqIds } from "../../../../../../packages/world/src/fake";
import { answersOn } from "../../../answers";
import { pressesOf } from "../../acts";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { portsFor } from "../../../../test-support/descriptions/ports";
import {
  drawnShipped,
  drawnShippedCalling,
} from "../../../../test-support/descriptions/seen-live";
import { NO_SETTINGS } from "../../settings-port";
import {
  breakSegmentsOf,
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("Reports are headed by the title the description gives, and ask for the links and each connected machine's report, this machine first", async () => {
  const { view, seen } = drawnShipped(
    'root = Stack("stack", [Reports("Every daemon")])',
    fixture(),
  );
  await waitFor(() => expect(seen.acts).toHaveLength(3));
  expect([
    view.container.querySelector("[data-page-title]")!.textContent,
    seen.acts,
  ]).toEqual([
    "Every daemon",
    [
      { kind: "readLinks" },
      { kind: "readReport", machine: "local" },
      { kind: "readReport", machine: "devbox" },
    ],
  ]);
});

test("Read again asks once more, and a machine out of reach is never asked", async () => {
  const { view, seen } = drawnShipped(
    'root = Stack("stack", [Reports("Health")])',
    linkDownFixture(),
  );
  await waitFor(() => expect(seen.acts).toHaveLength(2));
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Read again" })),
  );
  await waitFor(() =>
    expect(seen.acts).toEqual([
      { kind: "readLinks" },
      { kind: "readReport", machine: "local" },
      { kind: "readLinks" },
      { kind: "readReport", machine: "local" },
    ]),
  );
});

test("a machine that reconnects while Health is open gets a report without polling on every redraw", async () => {
  const { seen, movedTo } = drawnShipped(
    'root = Stack("stack", [Reports("Health")])',
    linkDownFixture(),
  );
  const reports = () =>
    seen.acts.filter(
      (act) => act.kind === "readReport" && act.machine === "devbox",
    );
  expect(reports()).toHaveLength(0);
  await act(async () => movedTo(fixture(), FIXTURE_NOW));
  expect(reports()).toHaveLength(1);
  await act(async () => movedTo(fixture(), FIXTURE_NOW + 1000));
  expect(reports()).toHaveLength(1);
});

test("Health follows placement and loss without waiting for a daemon connection or a manual refresh", async () => {
  const down = linkDownFixture();
  const build = BuildId.spelled("b1d2");
  let placing = false;
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () =>
        answered(
          placing
            ? [
                {
                  machine: "devbox",
                  host: "tend-devbox",
                  seen: null,
                  build: null,
                  link: { kind: "updating" },
                  ownHandOff: { kind: "clear" },
                  start: { kind: "placing", build, step: { kind: "fetching" } },
                },
              ]
            : [],
        ),
      "daemon.report": () =>
        answered({
          build,
          startedAt: "2026-11-11T09:15:00.000Z",
          phases: [],
          groups: [],
        }),
    },
  });
  const { view, movedTo, clock } = drawnShippedCalling(
    'root = Stack("stack", [Reports("Health")])',
    down,
    client.call,
    NO_SETTINGS,
  );
  await act(async () => {});
  expect(view.getByText(/Out of reach since/)).toBeTruthy();
  placing = true;
  await act(async () =>
    movedTo(
      {
        ...down,
        machines: down.machines.map((entry) =>
          entry.kind === "notConnected"
            ? { ...entry, reach: { kind: "trying" } }
            : entry,
        ),
      },
      FIXTURE_NOW,
    ),
  );
  expect(view.getByText("devbox is downloading Tend b1d2")).toBeTruthy();
  expect(view.getByText("Updating")).toBeTruthy();
  await act(async () => movedTo(down, FIXTURE_NOW));
  expect(view.getByText(/Out of reach since/)).toBeTruthy();
  expect(view.queryByText("Updating")).toBeNull();
  placing = false;
  await act(async () => movedTo(fixture(), FIXTURE_NOW));
  expect(view.queryByText(/Out of reach since/)).toBeNull();
  expect(view.getAllByText("Healthy")).toHaveLength(2);
  placing = true;
  await act(async () => void clock.advance(1_000));
  expect(view.getByText("Updating")).toBeTruthy();
  placing = false;
  await act(async () => void clock.advance(1_000));
  expect(view.getAllByText("Healthy")).toHaveLength(2);
});

test("a machine build id breaks after hyphens and dots rather than mid-word", async () => {
  const data = linkDownFixture();
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () => answered([]),
      "daemon.report": () =>
        answered({
          build: BuildId.spelled("tend-2026.11.11-b4"),
          startedAt: "2026-11-11T09:15:00.000Z",
          phases: [],
          groups: [],
        }),
    },
  });
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds());
  const view = render(
    <Surface
      text='root = Stack("stack", [Reports("Health")])'
      ports={{
        ...portsFor(
          {
            data,
            now: FIXTURE_NOW,
            here: homeOf(data)!.id,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        writer: "tend",
      }}
    />,
  );
  const build = await view.findByText("tend-2026.11.11-b4");
  const style = computedStyleOf(build, DESKTOP_LIGHT);
  expect([
    style.get("word-break") === "break-all",
    style.get("overflow-wrap"),
  ]).toEqual([false, "break-word"]);
  expect(breakSegmentsOf(build)).toEqual([
    "tend-",
    "2026.",
    "11.",
    "11-",
    "b4",
  ]);
});

const STRAY = {
  kind: "worktree",
  reason: "unknown",
  subject: "/work/tendies/t-moss",
  words: "No Tendy here owns this worktree.",
  count: 1,
  firstSeen: "2026-11-11T09:20:00.000Z",
  lastSeen: "2026-11-11T09:20:00.000Z",
  giveUp: {
    owner: "t-moss",
    holds: [{ path: "vendor/lib", place: "worktree" }],
    whole: true,
  },
};

const strayDrawn = (givenUp: () => unknown) => {
  const data = linkDownFixture();
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () => answered([]),
      "daemon.report": () =>
        answered({
          build: BuildId.spelled("tend-2026.11.11-b4"),
          startedAt: "2026-11-11T09:15:00.000Z",
          phases: [],
          groups: [STRAY],
        }),
      "worktrees.giveUp": () => answered(givenUp()),
    },
  });
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds());
  const view = render(
    <Surface
      text='root = Stack("stack", [Reports("Health")])'
      ports={{
        ...portsFor(
          {
            data,
            now: FIXTURE_NOW,
            here: homeOf(data)!.id,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        writer: "tend",
      }}
    />,
  );
  return {
    view,
    names: () => client.calls.map((call) => call.name),
    calls: client.calls,
  };
};

test("a card is named once, leads with its standing in words, and puts what went wrong before how long the start took", async () => {
  const { view } = strayDrawn(() => ({ kind: "done", done: {} }));
  const card = await view.findByRole("region", { name: "This machine" });
  await waitFor(() =>
    expect(card.querySelector("[data-trouble]")).not.toBeNull(),
  );
  const heading = card.querySelector("h2")!;
  const status = card.querySelector("[data-status]")!;
  const wrong = card.querySelector('[aria-label="What went wrong"]')!;
  const start = card.querySelector('[aria-label="Its start"]')!;
  expect([
    heading.textContent,
    status.textContent,
    status.getAttribute("data-tone"),
    heading.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
    wrong.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING,
  ]).toEqual([
    "This machine",
    "Needs attention: 1 problem",
    "warn",
    Node.DOCUMENT_POSITION_FOLLOWING,
    Node.DOCUMENT_POSITION_FOLLOWING,
  ]);
  expect(view.queryByText("the machine you sit at")).toBeNull();
});

test("a worktree no Tendy owns has a Give up press with a glyph; given up, the report is read again", async () => {
  const { view, names, calls } = strayDrawn(() => ({
    kind: "done",
    done: { removed: "/work/tendies/t-moss" },
  }));
  const press = await view.findByRole("button", { name: "Give up" });
  expect(press.querySelector("svg")).not.toBeNull();
  await act(async () => void fireEvent.click(press));
  await waitFor(() =>
    expect(names().filter((name) => name === "daemon.report")).toHaveLength(2),
  );
  expect(calls.find((call) => call.name === "worktrees.giveUp")?.input).toEqual(
    {
      machine: "local",
      owner: "t-moss",
      shown: {
        holds: [{ path: "vendor/lib", place: "worktree" }],
        whole: true,
      },
    },
  );
});

test("a give up that is refused says why on its row, and the report is read again so the row shows what the worktree holds now", async () => {
  const { view, names } = strayDrawn(() => ({
    kind: "refused",
    refusal: {
      kind: { kind: "invalid" },
      why: "what it holds changed since it was shown",
    },
  }));
  const press = await view.findByRole("button", { name: "Give up" });
  await act(async () => void fireEvent.click(press));
  expect((await view.findByRole("alert")).textContent).toContain(
    "what it holds changed since it was shown",
  );
  await waitFor(() =>
    expect(names().filter((name) => name === "daemon.report")).toHaveLength(2),
  );
});

test("machine report cards align with the Health header on the left rather than centring on wide screens", async () => {
  const data = linkDownFixture();
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () => answered([]),
      "daemon.report": () =>
        answered({
          build: BuildId.spelled("tend-2026.11.11-b4"),
          startedAt: "2026-11-11T09:15:00.000Z",
          phases: [],
          groups: [],
        }),
    },
  });
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds());
  const view = render(
    <Surface
      text='root = Stack("stack", [Reports("Health")])'
      ports={{
        ...portsFor(
          {
            data,
            now: FIXTURE_NOW,
            here: homeOf(data)!.id,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        writer: "tend",
      }}
    />,
  );
  const card = await view.findByRole("region", { name: "This machine" });
  const listStyle = computedStyleOf(card.parentElement!, DESKTOP_LIGHT);
  expect([
    listStyle.get("margin-inline") === "auto",
    listStyle.get("margin-left") === "auto",
  ]).toEqual([false, false]);
});
