import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/fake";
import { playedScene } from "../test-support/scene";
import { DESK_SCREENS } from "../test-support/screens";
import { NOT_IN_THIS_PREVIEW, sceneClient } from "./client";
import { DECIDE, MERGE_ASK, MERGED_AFTER_MS } from "./decide";

afterEach(cleanup);

const body = () => within(document.body);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-body]")!;

const fernsCard = (): HTMLElement => {
  const card = document.querySelector<HTMLElement>('[data-ask="ask-merge-41"]');
  if (card === null) throw new Error("Fern's card is not on the page.");
  return card;
};

const pressedT = async (): Promise<void> => {
  await waitFor(() =>
    expect(document.querySelector("[data-need]")).not.toBeNull(),
  );
  await act(async () => void fireEvent.keyDown(shell(), { key: "t" }));
  const need = document.activeElement as HTMLElement;
  expect(need.getAttribute("data-need")).toBe("you");
  await act(async () => void fireEvent.click(need));
};

const answeredNow = async (): Promise<void> => {
  const card = await waitFor(fernsCard);
  for (const name of ["Now", "Add", "Yes"])
    await act(
      async () =>
        void fireEvent.click(within(card).getByRole("radio", { name })),
    );
  await act(
    async () =>
      void fireEvent.click(
        within(card).getByRole("button", { name: /^Answer/ }),
      ),
  );
};

describe("the decide scene on the landing page", () => {
  test("Plotmate opens, Fern's ask arrives on its step, and T then its need lands on her card with its three questions", async () => {
    const { clock, unscripted } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    expect(document.querySelector('[data-ask="ask-merge-41"]')).toBeNull();
    await act(async () => clock.advance(DECIDE.steps[0]!.at));
    await pressedT();
    const card = await waitFor(fernsCard);
    expect(
      [
        "Merge #41 now, or wait?",
        "Add a line to the changelog?",
        "Tell Moss once it is in?",
      ].map((question) => within(card).queryByText(question) !== null),
    ).toEqual([true, true, true]);
    expect(unscripted).toEqual([]);
  });

  test("answering shows Fern merging, then idle with #41 in, and every call on the way is scripted", async () => {
    const { clock, playing, unscripted } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await pressedT();
    await answeredNow();
    await waitFor(() =>
      expect(document.body.textContent).toContain("Merging #41 now."),
    );
    const tendingWhileMerging = document.body.textContent!.includes("Tending");
    await act(async () => clock.advance(MERGED_AFTER_MS));
    await waitFor(() =>
      expect(document.body.textContent).toContain("#41 is in."),
    );
    expect([
      tendingWhileMerging,
      document.body.textContent!.includes("Tending"),
    ]).toEqual([true, false]);
    expect(unscripted).toEqual([]);
  });

  test("Take back opens Fern's question again before she merges", async () => {
    const { playing } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await pressedT();
    await answeredNow();
    await act(
      async () =>
        void fireEvent.click(
          await body().findByRole("button", { name: /^Take back/ }),
        ),
    );
    await waitFor(() =>
      expect(
        document.querySelector('[data-ask="ask-merge-41"]'),
      ).not.toBeNull(),
    );
    expect(document.body.textContent).toContain("the question is open again");
  });

  test("saying something to Fern keeps the draft, sends it and has her answer, with no call left unscripted", async () => {
    const { playing, unscripted } = playedScene(DECIDE, DESK_SCREENS);
    await waitFor(shell);
    playing.hurried();
    await pressedT();
    const message = await body().findByRole("textbox", { name: "Message" });
    await act(
      async () =>
        void fireEvent.change(message, {
          target: { value: "Check the 429 copy too" },
        }),
    );
    await act(async () => void fireEvent.keyDown(message, { key: "Enter" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Noted. I will keep that in the review.",
      ),
    );
    expect(unscripted).toEqual([]);
  });

  test("a call the scene does not script is refused in plain words, never by its procedure name", async () => {
    const clock = manualClock(FIXTURE_NOW);
    const { client } = sceneClient(DECIDE, clock, document, () => document);
    const called = await client.call("asks.dismiss", { ask: MERGE_ASK });
    expect(JSON.stringify(called)).toBe(
      JSON.stringify({ kind: "unknown", why: NOT_IN_THIS_PREVIEW }),
    );
  });
});
