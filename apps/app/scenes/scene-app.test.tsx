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
import { DECIDE } from "./decide";
import { HERO } from "./hero";
import { partsScene } from "./parts";
import { sceneOf } from "./scenes";
import { SEE } from "./see";
import { YOURS, YOURS_PREVIEW } from "./yours";

afterEach(cleanup);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-body]")!;

const headed = (): string | null =>
  document.querySelector("h1[aria-label]")?.getAttribute("aria-label") ?? null;

const SECOND_PRESS_MS = 100;

describe("a scene on a phone", () => {
  test("each scene opens on the garden it is about, not on Home, and draws its main part there", async () => {
    const drawn: (readonly [string | null, boolean])[] = [];
    for (const [scene, part] of [
      [HERO, "[data-graph]"],
      [SEE, "[data-graph]"],
      [DECIDE, "[data-need]"],
      [partsScene(new Set()), "[data-graph]"],
    ] as const) {
      const { playing, clock } = playedScene(
        scene,
        heldScreens("phone", "one"),
      );
      await waitFor(shell);
      await act(async () => playing.hurried());
      await act(async () => clock.advance(SECOND_PRESS_MS));
      await waitFor(() => expect(document.querySelector(part)).not.toBeNull());
      drawn.push([headed(), document.querySelector(part) !== null]);
      cleanup();
    }
    expect(drawn).toEqual([
      ["Plotmate", true],
      ["Plotmate", true],
      ["Plotmate", true],
      ["Plotmate", true],
    ]);
  });
});

describe("what a scene leaves out", () => {
  test("the kit, the archive and the theme press are not offered in a scene's sidebar", async () => {
    playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    const named = [...document.querySelectorAll("button, a")].map(
      (press) => press.getAttribute("aria-label") ?? press.textContent ?? "",
    );
    expect(
      ["The kit", "Archive", "Dark", "Light"].map((word) =>
        named.some((name) => name.startsWith(word)),
      ),
    ).toEqual([false, false, false, false]);
  });

  test("the kit shortcut keeps the current garden open", async () => {
    const { playing } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    await act(async () => playing.hurried());
    await act(async () => void fireEvent.keyDown(shell(), { key: "k" }));
    expect(headed()).toBe("Plotmate");
    expect(document.body.textContent).toContain(
      "The kit is unavailable in this preview.",
    );
  });

  test("renaming a garden is not offered, so typing never renames Plotmate", async () => {
    const { playing } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await act(async () => void fireEvent.keyDown(shell(), { key: "r" }));
    expect([
      within(shell()).queryByRole("textbox", { name: /name/i }),
      headed(),
    ]).toEqual([null, "Plotmate"]);
  });

  test("a direct link to the alternate board respects the preview settings", () => {
    expect([
      sceneOf("yours", new Set()) === YOURS,
      sceneOf("yours", new Set([YOURS_PREVIEW])) === YOURS,
    ]).toEqual([false, true]);
  });
});
