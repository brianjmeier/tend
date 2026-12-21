import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { FIXTURE_AT, fixture } from "../../../../../../packages/view/src/fake";
import {
  drawnLive,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const HOME = 'root = Stack("stack", [Home("Home")])';

const JUNIPER = TendyId.spelled("t-juniper");

test("a Home is Tendy's face, small and still, the name, and how many Tendies wait on the person, and a press opens Home", () => {
  const { view, seen } = drawnLive(HOME, fixture());
  const home = view.getByRole("button", { name: "Home" });
  const face = home.querySelector<HTMLElement>("[data-sprite]")!;
  expect([
    face.dataset.sprite,
    face.style.width,
    home.querySelector("[data-plays]"),
    home.querySelector("[data-home-waits]")?.textContent,
    home.getAttribute("aria-description"),
  ]).toEqual(["home", "22.5px", null, "3", "3 Tendies wait on you."]);
  fireEvent.click(home);
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "home" } }]);
});

test("a Home is marked while Home itself is in view, and not while a garden under it is, however deep", () => {
  const marked = (here: string) => {
    const { view } = drawnLiveAt(HOME, fixture(), TendyId.spelled(here));
    const current = view
      .getByRole("button", { name: "Home" })
      .getAttribute("aria-current");
    cleanup();
    return current;
  };
  expect([
    marked("t-juniper"),
    marked("t-moss"),
    marked("t-calm-moth"),
  ]).toEqual(["page", null, null]);
});

test("a Home shows no count while nobody waits", () => {
  const { view } = drawnLive(HOME, { ...fixture(), asks: [], waiting: [] });
  const home = view.getByRole("button", { name: "Home" });
  expect([
    home.querySelector("[data-home-waits]"),
    home.getAttribute("aria-description"),
  ]).toEqual([null, null]);
});

test("a move that waits on Home is asked under the Home, with Agree and Refuse", () => {
  const data = fixture();
  const EMBER = TendyId.spelled("t-ember");
  const { view, seen } = drawnLive(HOME, {
    ...data,
    moves: [
      {
        id: "move-1",
        by: { kind: "person" as const },
        asker: "the person",
        tendy: EMBER,
        name: "Poppy",
        from: TendyId.spelled("t-fern"),
        to: JUNIPER,
        about: "",
        why: "the work belongs there",
        at: FIXTURE_AT,
        changes: [],
        above: { from: [], to: [] },
        due: FIXTURE_AT,
        waiting: [JUNIPER],
      },
    ],
  });
  const asked = view.getByRole("group", { name: "Take Poppy in from Fern?" });
  fireEvent.click(
    within(asked).getByRole("button", {
      name: "Agree to move Poppy from Fern into Home",
    }),
  );
  fireEvent.click(
    within(asked).getByRole("button", {
      name: "Refuse moving Poppy from Fern into Home…",
    }),
  );
  const dialog = view.getByRole("alertdialog", {
    name: "Refuse moving Poppy from Fern into Home?",
  });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), {
    target: { value: "Home is full" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Refuse" }));
  expect(seen.acts).toEqual([
    {
      kind: "answerMove",
      tendy: EMBER,
      head: JUNIPER,
      answer: "agree",
      words: "",
    },
    {
      kind: "answerMove",
      tendy: EMBER,
      head: JUNIPER,
      answer: "refuse",
      words: "Home is full",
    },
  ]);
});
