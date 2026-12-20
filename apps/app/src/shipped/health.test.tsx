import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered, type Script } from "../../../../packages/client/src/fake";
import {
  BuildId,
  type DaemonReport,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { glyphed, jumpedTo, pageOn } from "../../test-support/page";

afterEach(cleanup);

const reportOf = (
  startedAt: string,
  groups: DaemonReport["groups"],
): DaemonReport => ({
  build: BuildId.spelled("tend-2026.11.11-b4"),
  startedAt,
  phases: [
    { name: "the folder", ms: 3 },
    { name: "the socket", ms: 9 },
  ],
  groups,
});

const TROUBLE: DaemonReport["groups"] = [
  {
    kind: "error",
    reason: "failed",
    subject: "carrying mail",
    words: "carrying mail: the link to devbox is down",
    count: 2,
    firstSeen: "2026-11-11T10:40:00.000Z",
    lastSeen: "2026-11-11T11:20:00.000Z",
    giveUp: null,
  },
];

const READS: Script = {
  "machines.links": () => answered([]),
  "daemon.report": (input) =>
    answered(
      input.machine === "local"
        ? reportOf("2026-11-11T09:15:00.000Z", TROUBLE)
        : reportOf("2026-11-11T10:02:00.000Z", []),
    ),
};

const panel = (): HTMLElement =>
  within(document.body).getByRole("tabpanel", { name: "Health" });

test("Health opened from Jump reads each machine's report, says what each one read, and Read again reads them all again", async () => {
  const { callsTo } = pageOn(fixture(), READS);
  await jumpedTo("> health");
  await waitFor(() =>
    expect(
      within(panel()).getAllByText("Nothing has gone wrong since it started."),
    ).toHaveLength(1),
  );
  const shown = within(panel());
  const cards = shown
    .getAllByRole("region")
    .filter(
      (region) =>
        region.getAttribute("aria-label") === "This machine" ||
        region.getAttribute("aria-label") === "devbox",
    );
  expect({
    tab: document
      .querySelector('[role="tab"][aria-selected="true"]')!
      .textContent!.trim(),
    head: [
      shown.getByText("Health", { selector: "[data-page-title]" }).textContent,
      shown.getByText("2 machines").textContent,
    ],
    cards: cards.map(
      (card) => within(card).getByRole("heading", { level: 2 }).textContent,
    ),
    standing: cards.map(
      (card) => card.querySelector("[data-status]")!.textContent,
    ),
    here: [...cards[0]!.querySelectorAll("dt, dd, h3, li")].map(
      (line) => line.textContent,
    ),
    there: [...cards[1]!.querySelectorAll("dt, dd, h3, li, p")].map(
      (line) => line.textContent,
    ),
    press: glyphed(shown.getByRole("button", { name: "Read again" })),
    calls: [callsTo("machines.links"), callsTo("daemon.report")],
  }).toEqual({
    tab: "Health",
    head: ["Health", "2 machines"],
    cards: ["This machine", "devbox"],
    standing: ["Needs attention: 1 problem", "Healthy"],
    here: [
      "What went wrong",
      "carrying mail: the link to devbox is downAbout carrying mail, 2 times, first at 10:40 AM, last at 11:20 AM",
      "Build",
      "tend-2026.11.11-b4",
      "Running since",
      "9:15 AM",
      "Started in 12 ms",
      "the folder3 ms",
      "the socket9 ms",
    ],
    there: [
      "What went wrong",
      "Nothing has gone wrong since it started.",
      "Build",
      "tend-2026.11.11-b4",
      "Running since",
      "10:02 AM",
      "Started in 12 ms",
      "the folder3 ms",
      "the socket9 ms",
    ],
    press: ["Read again", true],
    calls: [[{}], [{ machine: "local" }, { machine: "devbox" }]],
  });
  await act(
    async () =>
      void fireEvent.click(shown.getByRole("button", { name: "Read again" })),
  );
  await waitFor(() =>
    expect([callsTo("machines.links"), callsTo("daemon.report")]).toEqual([
      [{}, {}],
      [
        { machine: "local" },
        { machine: "devbox" },
        { machine: "local" },
        { machine: "devbox" },
      ],
    ]),
  );
});
