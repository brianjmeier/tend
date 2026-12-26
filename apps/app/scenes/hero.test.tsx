import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { playedScene } from "../test-support/scene";
import { DESK_SCREENS, heldScreens } from "../test-support/screens";
import { MERGED_AFTER_MS } from "./decide";
import { HERO } from "./hero";

afterEach(cleanup);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-body]")!;

const nodes = (): readonly string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-node]")].map(
    (node) => node.querySelector("h4")?.textContent ?? "",
  );

const roles = (): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>("[data-plot-who]")].map(
      (role) => [
        role.closest("[data-plot-identity]")?.querySelector("h3")
          ?.textContent ?? "",
        role.textContent ?? "",
      ],
    ),
  );

describe("the hero scene on the landing page", () => {
  test("Plotmate draws what blocks the release as a graph on its board, then Fern's ask waits under Needs you, with no call left unscripted", async () => {
    const { clock, unscripted } = playedScene(HERO, DESK_SCREENS);
    await waitFor(shell);
    const before = [
      document.querySelector("[data-graph]") !== null,
      document.body.textContent!.includes("Merge #41 now, or wait?"),
    ];
    await act(async () => clock.advance(HERO.steps[0]!.at));
    await waitFor(() =>
      expect(document.querySelector("[data-graph]")).not.toBeNull(),
    );
    const drawn = [...nodes()];
    await act(async () => clock.advance(HERO.steps[1]!.at - HERO.steps[0]!.at));
    const needs = await within(shell()).findByRole("region", {
      name: "Working here",
    });
    expect([
      before,
      drawn,
      within(needs).queryByText(/Merge #41 now, or wait\?/) !== null,
      roles().Fern,
      unscripted,
    ]).toEqual([
      [false, false],
      ["Retry ladder", "Limit each key", "429 page copy", "Release"],
      true,
      "Fixer",
      [],
    ]);
  });

  test("T lands on Fern's one question, and picking Now answers it and merges #41", async () => {
    const { clock, playing, unscripted } = playedScene(HERO, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await waitFor(() =>
      expect(document.querySelector("[data-need]")).not.toBeNull(),
    );
    await act(async () => void fireEvent.keyDown(shell(), { key: "t" }));
    const need = document.activeElement as HTMLElement;
    expect(need.getAttribute("data-need")).toBe("you");
    await act(
      async () =>
        void fireEvent.click(
          within(need).getByRole("button", { name: /Open/ }),
        ),
    );
    const card = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        '[data-ask="ask-merge-41"]',
      );
      if (found === null) throw new Error("Fern's card is not on the page.");
      return found;
    });
    await act(
      async () => void fireEvent.click(within(card).getAllByRole("radio")[0]!),
    );
    await act(async () => clock.advance(MERGED_AFTER_MS));
    await waitFor(() =>
      expect(document.body.textContent).toContain("#41 is in."),
    );
    expect(unscripted).toEqual([]);
  });
});

test("choosing Wait leaves #41 open even after the merge timer would have fired", async () => {
  const { clock, playing } = playedScene(HERO, DESK_SCREENS);
  await waitFor(shell);
  await act(async () => playing.hurried());
  await act(async () => void fireEvent.keyDown(shell(), { key: "t" }));
  await act(
    async () =>
      void fireEvent.click(
        within(document.activeElement as HTMLElement).getByRole("button", {
          name: /Open/,
        }),
      ),
  );
  const wait = within(document.body).getAllByRole("radio")[1]!;
  await act(async () => void fireEvent.click(wait));
  await act(async () => clock.advance(MERGED_AFTER_MS));
  expect(document.body.textContent).toContain("I’ll leave #41 open.");
  expect(document.body.textContent).not.toContain("#41 is in.");
});

test("Fern leaves the outcome on the phone board even with the conversation closed", async () => {
  const { playing, clock } = playedScene(HERO, heldScreens("phone", "one"));
  await waitFor(shell);
  await act(async () => playing.hurried());
  await act(async () => clock.advance(100));
  const open = within(
    document.querySelector<HTMLElement>('[data-need="you"]')!,
  ).getByRole("button", { name: /Open/ });
  await act(async () => void fireEvent.click(open));
  const sheet = within(
    document.querySelector<HTMLElement>("[data-question-sheet]")!,
  );
  await act(async () => void fireEvent.click(sheet.getAllByRole("radio")[0]!));
  await act(
    async () =>
      void fireEvent.click(sheet.getByRole("button", { name: "Answer Fern" })),
  );
  await act(async () => clock.advance(MERGED_AFTER_MS));
  await act(
    async () =>
      void fireEvent.click(
        within(
          document.querySelector<HTMLElement>("[data-board-sheet]")!,
        ).getByRole("button", { name: "Fern" }),
      ),
  );
  expect(shell().textContent).toContain("Merged #41");
});
