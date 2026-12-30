import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/fake";
import { sceneClient } from "./client";
import { HERO } from "./hero";

const NOTE = "Rate limits";

const pageOf = (
  width: number,
  marked: (mark: () => void) => void = (mark) => mark(),
) => {
  const window = new Window({ url: "http://localhost", width, height: 900 });
  const heard: string[] = [];
  const card = window.document.createElement("section");
  card.dataset.card = NOTE;
  card.addEventListener("click", () => {
    heard.push("pressed");
    marked(() => void (card.dataset.selected = ""));
  });
  window.addEventListener(
    "keydown",
    (event) =>
      void heard.push(event instanceof window.KeyboardEvent ? event.key : ""),
  );
  window.document.body.append(card);
  return { page: window.document as unknown as Document, heard };
};

describe("a scene bringing its note into view", () => {
  test("practice steps only press controls inside their current board, even if the real window has matching controls", () => {
    const { page, heard } = pageOf(1100);
    const clock = manualClock(FIXTURE_NOW);
    const behind = page.createElement("button");
    behind.textContent = "Settings";
    behind.onclick = () => {
      heard.push("real settings");
    };
    const root = page.createElement("section");
    const inside = page.createElement("button");
    inside.textContent = "Settings";
    inside.onclick = () => {
      heard.push("sample settings");
    };
    root.append(inside);
    page.body.append(behind, root);
    const { stage } = sceneClient(HERO, clock, page, () => root);
    stage.press(["Settings"]);
    stage.bring(NOTE, [], "everywhere");
    clock.advance(4000);
    expect(heard).toEqual(["sample settings"]);
  });

  test("a press never opens a dropdown whose name starts with the same word", () => {
    const { page, heard } = pageOf(1100);
    const clock = manualClock(FIXTURE_NOW);
    const dropdown = page.createElement("button");
    dropdown.setAttribute("role", "combobox");
    dropdown.setAttribute("aria-label", "Settings topic");
    dropdown.onclick = () => {
      heard.push("dropdown");
    };
    page.body.append(dropdown);
    const { stage } = sceneClient(HERO, clock, page, () => page);
    stage.press(["Settings"]);
    clock.advance(4000);
    expect(heard).toEqual([]);
  });

  test("on a phone-wide page it presses the note, which brings it in, then once the note shows as selected lets it go so no ring is left", () => {
    const { page, heard } = pageOf(560);
    const clock = manualClock(FIXTURE_NOW);
    sceneClient(HERO, clock, page, () => page).stage.bring(NOTE, [], "phone");
    clock.advance(1000);
    expect(heard).toEqual(["pressed", "Escape"]);
  });

  test("when the note shows as selected only some tries after the press, Escape still follows once it does", () => {
    const clock = manualClock(FIXTURE_NOW);
    const { page, heard } = pageOf(
      560,
      (mark) => void clock.setTimeout(mark, 400),
    );
    sceneClient(HERO, clock, page, () => page).stage.bring(NOTE, [], "phone");
    clock.advance(1000);
    expect(heard).toEqual(["pressed", "Escape"]);
  });

  test("on a desk-wide page the note is already in view and nothing is pressed", () => {
    const { page, heard } = pageOf(1200);
    const clock = manualClock(FIXTURE_NOW);
    sceneClient(HERO, clock, page, () => page).stage.bring(NOTE, [], "phone");
    clock.advance(1000);
    expect(heard).toEqual([]);
  });
});
