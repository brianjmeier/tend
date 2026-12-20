import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

import {
  ProgramName,
  type RunsOn,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { Entry, type NameOf, type ProgramOf } from "./rows";
import { SeenContext } from "./turn-time";

afterEach(cleanup);

const nameOf: NameOf = (hand) => hand.tendy;

const KEPT: ProgramOf = (program) =>
  program === "claude-box"
    ? {
        name: ProgramName.spelled("claude-box"),
        kind: "claude-code",
        shown: "Claude Code",
      }
    : program === "pi-box"
      ? { name: ProgramName.spelled("pi-box"), kind: "pi", shown: "Pi" }
      : null;

const SEEN = {
  now: Date.parse("2026-12-16T13:08:00.000Z"),
  viewer: { timeZone: "UTC", locale: "en-GB" },
};

const OPUS: RunsOn = {
  program: ProgramName.spelled("claude-box"),
  credential: { kind: "home", name: "team-seat" },
  model: "claude-opus-4-5",
  modelShown: "Opus",
  effort: "medium",
};

const GEMINI: RunsOn = {
  program: ProgramName.spelled("pi-box"),
  credential: { kind: "home", name: "work-key" },
  model: "google/gemini-4-neon",
  modelShown: "Gemini 4 Neon",
  effort: null,
};

const SAID =
  "You've hit your individual spend limit · your 5-hour limit resets 7:30pm (UTC)";

const HANDED =
  "Moved from Claude Code to Pi. Pi gets this conversation's history with the next message.";

const OUT: TranscriptRow = {
  kind: "switched",
  from: OPUS,
  to: GEMINI,
  why: "spend-limit",
  frees: "2026-12-16T16:30:00.000Z",
  said: SAID,
  handed: HANDED,
  caveats: [
    "Tend moved this conversation from Claude Code · team-seat to Pi · work-key: Claude Code · team-seat reached its spend limit.",
  ],
};

const BACK: TranscriptRow = {
  kind: "switched",
  from: GEMINI,
  to: OPUS,
  why: "freed",
  frees: null,
  said: null,
  handed: null,
  caveats: [
    "Tend moved this conversation from Pi to Claude Code: Claude Code is free again.",
  ],
};

const drawn = (row: TranscriptRow, programOf: ProgramOf = KEPT) =>
  render(
    <TimersContext.Provider value={manualClock(0)}>
      <SeenContext.Provider value={SEEN}>
        <Entry
          above={null}
          n={3}
          row={row}
          nameOf={nameOf}
          programOf={programOf}
          edit={null}
          took={null}
        />
      </SeenContext.Provider>
    </TimersContext.Provider>,
  );

const sides = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-switch-routes] [data-route-said]")].map(
    (side) => [
      side.querySelector("[role='img']")!.getAttribute("aria-label"),
      side.textContent,
    ],
  );

describe("the row for a move to another program", () => {
  test("heads with each side's mark, named only in its tip, and its model, old to new", () => {
    const view = drawn(OUT);
    expect(sides(view.container)).toEqual([
      ["Claude Code", "Opus"],
      ["Pi", "Gemini 4 Neon"],
    ]);
  });

  test("reads to a screen reader as the old program, to, then the new one", () => {
    const view = drawn(OUT);
    const headline = view.container.querySelector<HTMLElement>(
      "[data-switch-routes]",
    )!;
    expect(
      within(headline)
        .getAllByRole("img")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Claude Code", "to", "Pi"]);
  });

  test("says in a plain sentence why it moved and when the old route frees, on the viewer's clock", () => {
    const view = drawn(OUT);
    expect(view.container.querySelector("[data-switch-why]")!.textContent).toBe(
      "team-seat's spend limit is used up until 16:30, so this conversation moved to Pi. Details",
    );
  });

  test("keeps the history note and the program's own words behind Details", () => {
    const view = drawn(OUT);
    const details = view.getByRole("button", { name: "Details" });
    expect([
      details.getAttribute("aria-expanded"),
      view.container.querySelector("[data-switch-details]"),
    ]).toEqual(["false", null]);
    fireEvent.click(details);
    const shown = view.container.querySelector("[data-switch-details]")!;
    expect([
      details.getAttribute("aria-expanded"),
      shown.querySelector("p")!.textContent,
      shown.querySelector("[data-switch-said]")!.textContent,
    ]).toEqual(["true", HANDED, `Claude Code said: ${SAID}`]);
    expect(
      document.getElementById(details.getAttribute("aria-controls") ?? "") ===
        shown,
    ).toBe(true);
  });

  test("the move back says the account is free again, with nothing to open when there is nothing more to say", () => {
    const view = drawn(BACK);
    expect([
      sides(view.container),
      view.container.querySelector("[data-switch-why]")!.textContent,
      view.queryByRole("button", { name: "Details" }),
    ]).toEqual([
      [
        ["Pi", "Gemini 4 Neon"],
        ["Claude Code", "Opus"],
      ],
      "team-seat is free again, so this conversation is back on Claude Code.",
      null,
    ]);
  });

  test("a refusal of the provider's own is said of the program, and a move with no time to free says none", () => {
    const view = drawn({
      ...OUT,
      why: "overloaded",
      frees: null,
      said: null,
      handed: null,
    });
    expect(view.container.querySelector("[data-switch-why]")!.textContent).toBe(
      "Claude Code is overloaded, so this conversation moved to Pi.",
    );
  });

  test("a move within one program names the account it moved to", () => {
    const view = drawn({
      ...OUT,
      to: { ...OPUS, credential: { kind: "home", name: "backup-seat" } },
      frees: null,
      said: null,
      handed: null,
    });
    expect(view.container.querySelector("[data-switch-why]")!.textContent).toBe(
      "team-seat's spend limit is used up, so this conversation moved to backup-seat.",
    );
  });

  test("a side with no model and a program the garden no longer keeps reads the program's own name beside the plain glyph", () => {
    const view = drawn(
      {
        ...BACK,
        from: {
          program: ProgramName.spelled("gone-codex"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
      },
      () => null,
    );
    expect(sides(view.container)[0]).toEqual(["gone-codex", "gone-codex"]);
  });

  test("a row written before moves said why reads its caveats", () => {
    const view = drawn({ ...BACK, why: null });
    expect(view.container.querySelector("[data-switch-why]")!.textContent).toBe(
      "Tend moved this conversation from Pi to Claude Code: Claude Code is free again.",
    );
  });
});
