import "../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { manualClock } from "../../../packages/world/src/fake";
import { TimersContext } from "./kit/timers";
import { meetTendy, napEnds, tendySpeaks } from "../test-support/meet";
import { HomeWelcome, type WelcomeState } from "./home-welcome";

afterEach(cleanup);

const welcome = (state: WelcomeState) => {
  const actions: string[] = [];
  const clock = manualClock(0);
  const draw = (state: WelcomeState) => (
    <TimersContext.Provider value={clock}>
      <HomeWelcome
        state={state}
        onMet={() => actions.push("met")}
        onPick={(adapter) => actions.push(adapter)}
        onRetry={() => actions.push("retry")}
        onManual={() => actions.push("manual")}
      />
    </TimersContext.Provider>
  );
  const view = render(draw(state));
  return {
    ...view,
    actions,
    clock,
    update: (next: WelcomeState) => view.rerender(draw(next)),
  };
};

const met = async (state: WelcomeState) => {
  const page = welcome(state);
  await meetTendy();
  page.actions.length = 0;
  return page;
};

const hostOf = (container: HTMLElement): string | null =>
  container.querySelector("[data-host]")!.getAttribute("data-host");

test("Tendy is asleep when the welcome opens: he says nothing and asks nothing, whatever was found behind him", () => {
  const programs = [
    { adapter: "claude-code", called: "Claude Code" },
    { adapter: "opencode", called: "OpenCode" },
  ];
  const page = welcome({ kind: "choose", programs });
  expect(page.container.querySelector('[data-sprite="home"]')).not.toBeNull();
  expect(
    page.container.querySelector('[data-wordmark][data-glyph-at="initial"]'),
  ).not.toBeNull();
  expect(hostOf(page.container)).toBe("asleep");
  expect(page.container.querySelectorAll("[data-z] i")).toHaveLength(3);
  expect(page.queryByRole("heading")).toBeNull();
  expect(page.queryAllByRole("button")).toHaveLength(0);
  expect(page.queryByRole("status")).toBeNull();
  expect(page.actions).toEqual([]);
});

test("manual setup stays reachable when animation events never arrive", () => {
  const page = welcome({ kind: "missing" });
  act(() => page.clock.advance(7000));
  fireEvent.click(page.getByRole("button", { name: "Hey!" }));
  fireEvent.click(page.getByRole("button", { name: "Set up manually" }));
  expect(page.actions).toEqual(["met", "manual"]);
});

test("he wakes by himself when his nap ends, stirring first, and says hello with Hey! as the only press", () => {
  const page = welcome({ kind: "looking" });
  const tendy = page.container.querySelector('[data-sprite="home"]');
  napEnds();
  expect(hostOf(page.container)).toBe("stirring");
  expect(page.container.querySelector("[data-z]")).toBeNull();
  expect(page.queryByRole("heading")).toBeNull();
  tendySpeaks();
  expect(page.getByRole("heading", { level: 1 }).textContent).toBe(
    "Hey! I'm Tendy!",
  );
  expect(
    page.getAllByRole("button").map((button) => button.textContent),
  ).toEqual(["Hey!"]);
  expect(document.activeElement).toBe(
    page.getByRole("button", { name: "Hey!" }),
  );
  expect(page.queryByRole("status")).toBeNull();
  expect(page.container.querySelector('[data-sprite="home"]')).toBe(tendy);
  expect(page.actions).toEqual([]);
});

test("a press or a key while he sleeps wakes him at once, without the stir", () => {
  for (const rouse of [
    (page: HTMLElement) =>
      fireEvent.pointerDown(page.querySelector("[data-welcome]")!),
    () => fireEvent.keyDown(document.body, { key: " " }),
  ]) {
    const page = welcome({ kind: "looking" });
    rouse(page.container);
    expect(hostOf(page.container)).toBe("roused");
    expect(page.queryByRole("heading")).toBeNull();
    tendySpeaks();
    expect(page.getByRole("heading", { level: 1 }).textContent).toBe(
      "Hey! I'm Tendy!",
    );
    cleanup();
  }
});

test("Hey! tells the app the person has met him, and he asks for a program while he looks for one", () => {
  const page = welcome({ kind: "looking" });
  napEnds();
  tendySpeaks();
  fireEvent.click(page.getByRole("button", { name: "Hey!" }));
  expect(page.actions).toEqual(["met"]);
  expect(page.getByRole("heading", { level: 1 }).textContent).toBe(
    "I tend agents. First I need a brain.",
  );
  expect(page.getByRole("status").textContent).toMatch(/looking/i);
  expect(page.queryAllByRole("button")).toHaveLength(0);
});

test("a single program starts without a prompt once he is met, and he stays in place as he names it", async () => {
  const page = await met({ kind: "looking" });
  const tendy = page.container.querySelector('[data-sprite="home"]');
  page.update({ kind: "starting", program: "Claude Code" });
  expect(page.container.querySelector('[data-sprite="home"]')).toBe(tendy);
  expect(page.getByRole("heading", { level: 1 }).textContent).toBe(
    "Ooh, Claude Code. Good brain.",
  );
  expect(page.getByRole("status").textContent).toMatch(
    /starting.*Claude Code/i,
  );
  expect(page.queryAllByRole("button")).toHaveLength(0);
  expect(page.actions).toEqual([]);
});

test("the only decision is which detected program to use, by name, and a press passes its adapter", async () => {
  const programs = [
    { adapter: "claude-code", called: "Claude Code" },
    { adapter: "opencode", called: "OpenCode" },
  ];
  const page = await met({ kind: "choose", programs });
  expect(page.getByRole("group").getAttribute("aria-labelledby")).toBe(
    page.getByRole("heading", { level: 1 }).id,
  );
  expect(
    page.getAllByRole("button").map((button) => button.textContent),
  ).toEqual(["Claude Code", "OpenCode"]);
  expect(page.actions).toEqual([]);
  fireEvent.click(page.getByRole("button", { name: "Claude Code" }));
  expect(page.actions).toEqual(["claude-code"]);
  page.update({ kind: "starting", program: "Claude Code" });
  expect(page.queryAllByRole("button")).toHaveLength(0);
});

test("no program offers a fresh search or manual setup without choosing either", async () => {
  const page = await met({ kind: "missing" });
  expect(page.getByRole("status").textContent).toBe(
    "Tend couldn’t find Claude Code, Pi or OpenCode on this computer. Install one, then choose Try again.",
  );
  expect(page.actions).toEqual([]);
  fireEvent.click(page.getByRole("button", { name: "Try again" }));
  page.update({ kind: "looking" });
  expect(page.queryAllByRole("button")).toHaveLength(0);
  page.update({ kind: "missing" });
  fireEvent.click(page.getByRole("button", { name: "Set up manually" }));
  expect(page.actions).toEqual(["retry", "manual"]);
});

test("startup failure keeps the full reason and both recovery actions available", async () => {
  const why = "Claude Code could not start because the program is signed out.";
  const page = await met({ kind: "failed", why });
  expect(page.getByRole("alert").textContent).toContain(why);
  fireEvent.click(page.getByRole("button", { name: "Set up manually" }));
  fireEvent.click(page.getByRole("button", { name: "Try again" }));
  expect(page.actions).toEqual(["manual", "retry"]);
  page.update({ kind: "starting", program: "Pi" });
  expect(page.queryByRole("alert")).toBeNull();
});
