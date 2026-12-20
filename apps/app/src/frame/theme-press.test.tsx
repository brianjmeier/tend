import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { keptAppearance } from "../settings/appearance";
import { fakeAppearanceEdge } from "../../test-support/appearance";
import { manualClock } from "../../../../packages/world/src/fake";
import { PressShapeContext } from "../descriptions/parts/press/press";
import { TimersContext } from "../kit/timers";
import { ThemePress } from "./theme-press";

afterEach(cleanup);

test("the press offers the face the window is not, and turns it to that face", async () => {
  const edge = fakeAppearanceEdge(
    { kind: "daemon", holds: "light", refuses: null },
    false,
  );
  const appearance = await keptAppearance(edge);
  const refused: (string | null)[] = [];
  const view = render(
    <ThemePress
      appearance={appearance}
      onRefused={(why) => void refused.push(why)}
    />,
  );
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Dark" })),
  );
  expect(edge.stored()).toBe("dark");
  expect(edge.painted().at(-1)).toBe("dark");
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Light" })),
  );
  expect(edge.stored()).toBe("light");
  expect(refused).toEqual([]);
});

test("a choice the daemon refuses is said", async () => {
  const appearance = await keptAppearance(
    fakeAppearanceEdge(
      { kind: "daemon", holds: "light", refuses: "Settings are read only." },
      false,
    ),
  );
  const refused: string[] = [];
  const view = render(
    <ThemePress
      appearance={appearance}
      onRefused={(why) => void refused.push(why)}
    />,
  );
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Dark" })),
  );
  expect(refused).toEqual(["Settings are read only."]);
});

test("where presses are glyphs alone, as in the sidebar's foot, it is its glyph named for the face it offers, and still turns the window to it", async () => {
  const edge = fakeAppearanceEdge(
    { kind: "daemon", holds: "light", refuses: null },
    false,
  );
  const appearance = await keptAppearance(edge);
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <PressShapeContext.Provider value="glyph">
        <ThemePress appearance={appearance} onRefused={() => {}} />
      </PressShapeContext.Provider>
    </TimersContext.Provider>,
  );
  const press = view.getByRole("button", { name: "Dark" });
  const drawn = [press.textContent, press.querySelector("svg") !== null];
  await act(async () => void fireEvent.click(press));
  expect([drawn, edge.stored()]).toEqual([["", true], "dark"]);
});

test("in the sidebar's foot the press turns the window in one turn, and only a glyph it brings in turns in: the one first drawn stands still", async () => {
  const edge = fakeAppearanceEdge(
    { kind: "daemon", holds: "light", refuses: null },
    false,
  );
  const appearance = await keptAppearance(edge);
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <PressShapeContext.Provider value="glyph">
        <ThemePress appearance={appearance} onRefused={() => {}} />
      </PressShapeContext.Provider>
    </TimersContext.Provider>,
  );
  const turning = (name: string): boolean =>
    view
      .getByRole("button", { name })
      .parentElement!.className.includes("turns-in");
  const first = turning("Dark");
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Dark" })),
  );
  expect([first, turning("Light"), edge.turned()]).toEqual([
    false,
    true,
    ["dark"],
  ]);
});
