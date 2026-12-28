import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { wordsGiven } from "../../test-support/words";
import { cardsAfter } from "./cards";
import { PRESSED_AFTER_MS } from "./stood";
import { WaitingCard } from "./waiting-card";

afterEach(cleanup);

test("the overlay points to a valid drawing in Tend and keeps the full report open", async () => {
  const clock = manualClock(FIXTURE_NOW);
  const card = cardsAfter(fixture(), [], FIXTURE_NOW).find(
    (one) => one.ask === "ask-cap",
  )!;
  const show = (visual: string) => (
    <WaitingCard
      waiting={{ card: { ...card, visual }, more: 0 }}
      platform="other"
      clock={clock}
      onAct={() => {}}
      onSkip={() => {}}
      onGone={() => {}}
    />
  );
  const view = render(show('Text("Two limits compared")'), {
    wrapper: wordsGiven([]),
  });
  await act(async () => clock.advance(PRESSED_AFTER_MS));
  const notice = "This question has a drawing. You see it in Tend’s window.";
  expect(view.getByText(notice)).toBeTruthy();
  expect(view.getByText(card.why!).closest("details")).toBeNull();
  expect(view.getByRole("radio", { name: "Per plan" })).toBeTruthy();
  view.rerender(show('root = Text("One")\nroot = Text("Two")'));
  expect(view.queryByText(notice)).toBeNull();
  expect(view.getByText(card.why!).closest("details")).toBeNull();
});
