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
import {
  FIXER_PREVIEW,
  FOLD,
  PLAYED_AT_MS,
  partsScene,
  REQUEST,
  STARTED,
} from "./parts";

afterEach(cleanup);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-body]")!;

const nodes = (): readonly string[] =>
  [...document.querySelectorAll<HTMLElement>("[data-node]")].map(
    (node) => node.dataset.node ?? "",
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

const said = (): readonly string[] =>
  [
    ...document.querySelectorAll<HTMLElement>(
      "[data-node] [data-after], [data-node] [data-said]",
    ),
  ].map((line) => line.textContent ?? "");

describe("the parts scene on the landing page", () => {
  test("the person asks Plotmate's Gardener in its talk, it starts a Builder, the talk folds so the board has the width, the Builder opens #42 on GitHub, the Gardener starts a Reviewer on it, and the review is posted there, each edge saying what code passes", async () => {
    const scene = partsScene(new Set());
    const { clock, unscripted } = playedScene(scene, DESK_SCREENS);
    await waitFor(shell);
    const before = nodes();
    await act(async () => clock.advance(PLAYED_AT_MS.building));
    await waitFor(() => expect(document.body.textContent).toContain(STARTED));
    const building = nodes();
    const talkOpen = document.querySelector(`[aria-label^="${FOLD}"]`) !== null;
    const asked = document.body.textContent!.includes(REQUEST);
    await act(async () =>
      clock.advance(PLAYED_AT_MS.posted - PLAYED_AT_MS.building),
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-node="github"] [data-state]')
          ?.textContent,
      ).toBe("reviewed"),
    );
    const talkFolded =
      document.querySelector(`[aria-label^="${FOLD}"]`) === null;
    expect([
      before,
      building,
      talkOpen,
      talkFolded,
      nodes(),
      roles(),
      asked,
      said().some((line) => line.includes("review {verdict, words}")),
      unscripted,
    ]).toEqual([
      [],
      ["t-plotmate", "t-moss"],
      true,
      true,
      ["t-plotmate", "t-moss", "t-clover", "github"],
      { Plotmate: "Gardener", Moss: "Builder", Clover: "Reviewer" },
      true,
      true,
      [],
    ]);
  });

  test("on a phone the board opens over the talk, so its graph of who does what is what the scene shows first", async () => {
    const { clock } = playedScene(
      partsScene(new Set()),
      heldScreens("phone", "one"),
    );
    await waitFor(shell);
    await act(async () => clock.advance(1));
    await act(async () => clock.advance(100));
    await act(async () => clock.advance(PLAYED_AT_MS.building - 101));
    await waitFor(() => expect(nodes()).toEqual(["t-plotmate", "t-moss"]));
    expect(document.querySelector(`[aria-label^="${FOLD}"]`)).toBeNull();
  });

  test("enabling the Fixer preview adds Fern and the assignment from Clover", async () => {
    const { clock } = playedScene(
      partsScene(new Set([FIXER_PREVIEW])),
      DESK_SCREENS,
    );
    await waitFor(shell);
    await act(async () => clock.advance(PLAYED_AT_MS.reviewing));
    await waitFor(() => expect(nodes()).toContain("t-clover"));
    const reviewing = nodes();
    await act(async () =>
      clock.advance(PLAYED_AT_MS.posted - PLAYED_AT_MS.reviewing),
    );
    await waitFor(() => expect(nodes()).toContain("t-fern"));
    expect([reviewing, nodes(), roles()]).toEqual([
      ["t-plotmate", "t-moss", "t-clover", "github"],
      ["t-plotmate", "t-moss", "t-clover", "github", "t-fern"],
      {
        Plotmate: "Gardener",
        Moss: "Builder",
        Clover: "Reviewer",
        Fern: "Fixer",
      },
    ]);
  });

  test("saying something to the Gardener is answered without it taking the work back", async () => {
    const { playing, unscripted } = playedScene(
      partsScene(new Set()),
      DESK_SCREENS,
    );
    await waitFor(shell);
    await act(async () => playing.hurried());
    await act(
      async () =>
        void fireEvent.click(
          await within(shell()).findByRole("button", {
            name: /^Say something to Plotmate/,
          }),
        ),
    );
    const box = within(shell()).getAllByRole("textbox").at(-1)!;
    await act(
      async () =>
        void fireEvent.change(box, { target: { value: "Who reviews it?" } }),
    );
    await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "its review reaches GitHub without me.",
      ),
    );
    expect(unscripted).toEqual([]);
  });

  test("Clover asks for changes when Fern can take them and approves otherwise", async () => {
    const talkOf = async (name: string): Promise<string> => {
      const opened = await waitFor(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '[role="treeitem"], button',
          ),
        ].find((press) => press.getAttribute("aria-label") === name)!,
      );
      await act(async () => void fireEvent.click(opened));
      await waitFor(() =>
        expect(
          within(shell()).getByRole("heading", { level: 1, name }),
        ).not.toBeNull(),
      );
      return await waitFor(() => {
        const said = [...shell().querySelectorAll("p")]
          .map((line) => line.textContent ?? "")
          .filter((line) => line.endsWith("."));
        expect(said.length).toBeGreaterThan(0);
        return said.at(-1)!;
      });
    };
    const verdictOf = async (features: ReadonlySet<string>) => {
      const { clock } = playedScene(partsScene(features), DESK_SCREENS);
      await waitFor(shell);
      await act(async () => clock.advance(PLAYED_AT_MS.posted));
      await waitFor(() =>
        expect(
          document.querySelector('[data-node="github"] [data-state]')
            ?.textContent,
        ).not.toBe(""),
      );
      const state = document.querySelector<HTMLElement>(
        '[data-node="github"] [data-state]',
      )!;
      const seen = {
        verdict: [state.textContent, state.dataset.tone],
        toFern: [
          ...document.querySelectorAll(
            '[data-node="t-fern"] [data-after], [data-node="t-fern"] [data-said]',
          ),
        ].some((line) => line.textContent === "After Clover, changes asked"),
        fern: nodes().includes("t-fern"),
        clover: await talkOf("Clover"),
        fernSays: features.size === 0 ? null : await talkOf("Fern"),
      };
      cleanup();
      return seen;
    };
    expect([
      await verdictOf(new Set([FIXER_PREVIEW])),
      await verdictOf(new Set()),
    ]).toEqual([
      {
        verdict: ["changes asked", "warn"],
        toFern: true,
        fern: true,
        clover:
          "Posted my review of #42: the wait holds, but the test still times out once in fifty runs.",
        fernSays: "Fixing what Clover asked on #42.",
      },
      {
        verdict: ["reviewed", "good"],
        toFern: false,
        fern: false,
        clover:
          "Posted my review of #42: the wait holds, and the test passes fifty runs in a row.",
        fernSays: null,
      },
    ]);
  });
});
