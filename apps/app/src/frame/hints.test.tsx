import { tipSaid } from "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { fixture } from "../../../../packages/view/src/fake";
import { TendyId } from "../../../../packages/protocol/src/index";
import { drawnLiveAt } from "../../test-support/descriptions/seen-live";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
  type DrawnEnv,
} from "../../test-support/drawn-style";
import { printedFor } from "../shell/keys";
import { frameFor } from "../shipped/frame";
import { WINDOW_REACH } from "../kit/offered";

const FRAME = frameFor(WINDOW_REACH.offered, true);

const GARDEN_STRIP = 'root = Stack("stack", [Head([])])';

afterEach(cleanup);

test("each of the frame's presses says its key in its tip as the keys' one table prints it, never a browser title: Jump in the sidebar and Out in a garden's strip", async () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"));
  const jump = within(
    view.getByRole("navigation", { name: "Gardens" }),
  ).getByRole("button", { name: "Jump" });
  await act(async () => void fireEvent.focus(jump));
  const jumpTip = tipSaid(await view.findByRole("tooltip"));
  const titled = [jump.hasAttribute("title")];
  cleanup();
  const line = drawnLiveAt(
    GARDEN_STRIP,
    fixture(),
    TendyId.spelled("t-moss"),
  ).view;
  const out = within(line.container).getByRole("button", { name: "Out" });
  fireEvent.focus(out);
  expect([
    jumpTip,
    tipSaid(await line.findByRole("tooltip")),
    [...titled, out.hasAttribute("title")],
  ]).toEqual([
    ["Jump", printedFor("palette", "⌘")],
    ["Out", printedFor("out", "none")],
    [false, false],
  ]);
  expect([printedFor("talk", "none"), printedFor("next", "none")]).toEqual([
    "S",
    "T",
  ]);
});

test("the frame's presses keep their keys in their tips and draw no key chip on themselves, so a touch screen shows no key", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"));
  expect(view.container.querySelectorAll("kbd").length).toBe(0);
});

test("the sidebar's foot draws Settings and Archive as glyphs alone, each named for a reader, and Settings says its name and key in its tip", async () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"));
  const foot = view.container.querySelector<HTMLElement>("[data-side-foot]")!;
  const presses = within(foot)
    .getAllByRole("button")
    .map((one) => [
      one.getAttribute("aria-label"),
      one.textContent,
      one.querySelector("svg") !== null,
    ]);
  await act(
    async () =>
      void fireEvent.focus(
        within(foot).getByRole("button", { name: "Settings" }),
      ),
  );
  expect([presses, tipSaid(await view.findByRole("tooltip"))]).toEqual([
    [
      ["Settings", "", true],
      ["Archive", "", true],
    ],
    ["Settings", printedFor("settings", "⌘")],
  ]);
});

test("the sidebar's foot presses share the foot's whole width in equal cells, and Jump is a glyph at the end of Home's one line, a finger's height on a phone", () => {
  const { view } = drawnLiveAt(FRAME, fixture(), TendyId.spelled("t-moss"));
  const nav = view.getByRole("navigation", { name: "Gardens" });
  const foot = nav.querySelector<HTMLElement>("[data-side-foot]")!;
  const jump = within(nav).getByRole("button", { name: "Jump" });
  const home = nav.querySelector<HTMLElement>("[data-home-press]")!;
  const bar = foot.querySelector<HTMLElement>('[data-bar="foot"]')!;
  const line = home.closest("[data-side-home]")!.parentElement!;
  const laid = (env: DrawnEnv) => ({
    inset: computedStyleOf(bar, env).get("padding-inline-start") ?? "none",
    presses: within(foot)
      .getAllByRole("button")
      .map((press) => [
        computedStyleOf(press, env).get("flex"),
        computedStyleOf(press, env).get("min-width"),
        computedStyleOf(press, env).get("width") ?? "shared",
        boxHeightPx(press, env),
      ]),
    line: [
      computedStyleOf(line, env).get("display"),
      computedStyleOf(line, env).get("flex-direction") ?? "row",
      line.contains(jump),
      jump.textContent,
      boxHeightPx(home, env),
      boxHeightPx(jump, env),
    ],
  });
  expect([laid(DESKTOP_LIGHT), laid(PHONE_LIGHT)]).toEqual([
    {
      inset: "none",
      presses: [
        ["1", "0px", "shared", 30],
        ["1", "0px", "shared", 30],
      ],
      line: ["flex", "row", true, "", 32, 28],
    },
    {
      inset: "none",
      presses: [
        ["1", "0px", "shared", 44],
        ["1", "0px", "shared", 44],
      ],
      line: ["flex", "row", true, "", 44, 44],
    },
  ]);
});
