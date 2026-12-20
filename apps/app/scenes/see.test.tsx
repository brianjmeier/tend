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
import { DESK_SCREENS } from "../test-support/screens";
import { ANSWER_AFTER_MS, SEE } from "./see";

afterEach(cleanup);

const graph = async (): Promise<HTMLElement> =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>("[data-graph]");
    if (found === null) throw new Error("Plotmate's graph is not on the page.");
    return found;
  });

const node = (id: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-node="${id}"]`)!;

describe("the see scene on the landing page", () => {
  test("Plotmate's board draws what blocks the release, Sprig in it as its card, and pressing Sprig opens Sprig with its own board and talk; the thread on it opens already read", async () => {
    const { unscripted } = playedScene(SEE, DESK_SCREENS);
    const drawn = await graph();
    const ids = [...drawn.querySelectorAll("[data-node]")].map((one) =>
      one.getAttribute("data-node"),
    );
    const fresh = document.body.textContent!.includes("1 new reply");
    await act(
      async () =>
        void fireEvent.click(
          within(node("t-sprig")).getByRole("button", { name: "Sprig" }),
        ),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Tests for the 429 path: now",
      ),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        "Adding the tests for the 429 path now.",
      ),
    );
    expect([ids, fresh, unscripted]).toEqual([
      ["retry", "limit", "t-sprig", "copy", "release"],
      false,
      [],
    ]);
  });

  test("the thread already on the drawing opens from its pin, and a reply in it is answered there", async () => {
    const { clock, unscripted } = playedScene(SEE, DESK_SCREENS);
    await graph();
    await act(async () => clock.advance(SEE.steps[0]!.at));
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: /^Comment 1 .*on What blocks the release/,
          }),
        ),
    );
    const thread = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        '[data-thread="th-release"]',
      );
      if (found === null) throw new Error("The thread on Release is not open.");
      return found;
    });
    const before = [
      thread.textContent!.includes("Why is the release blocked?"),
      thread.textContent!.includes("Moss is writing the 429 message."),
    ];
    const reply = within(thread).getByRole("textbox");
    await act(
      async () =>
        void fireEvent.change(reply, {
          target: { value: "Why is it still waiting?" },
        }),
    );
    await act(
      async () =>
        void fireEvent.keyDown(reply, { key: "Enter", metaKey: true }),
    );
    await act(async () => clock.advance(ANSWER_AFTER_MS));
    await waitFor(() =>
      expect(
        document.querySelector('[data-thread="th-release"]')!.textContent,
      ).toContain("The release needs both the rate limit and the 429 message."),
    );
    expect([
      before,
      document
        .querySelector('[data-thread="th-release"]')!
        .textContent!.includes("Why is it still waiting?"),
      unscripted,
    ]).toEqual([[true, true], true, []]);
  });

  test("a comment left on the drawing opens a thread on it, and Plotmate answers in that thread", async () => {
    const { clock, unscripted } = playedScene(SEE, DESK_SCREENS);
    await graph();
    await act(
      async () =>
        void fireEvent.click(
          within(node("copy")).getByRole("heading", { name: "429 page copy" }),
        ),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: /^Comment on What blocks the release/,
          }),
        ),
    );
    const box = within(document.body).getByRole("textbox", { name: "Comment" });
    await act(
      async () =>
        void fireEvent.change(box, {
          target: { value: "Why does this wait?" },
        }),
    );
    await act(
      async () => void fireEvent.keyDown(box, { key: "Enter", metaKey: true }),
    );
    await act(
      async () =>
        void fireEvent.click(
          within(
            document.querySelector<HTMLElement>("[data-canvas-send]")!,
          ).getByRole("button", { name: "Send" }),
        ),
    );
    await act(async () => clock.advance(ANSWER_AFTER_MS));
    await act(
      async () =>
        void fireEvent.click(
          within(document.body).getByRole("button", {
            name: /^Comment 2 \(sent · 1 reply.*on What blocks the release/,
          }),
        ),
    );
    const thread = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        '[data-thread="th-new-1"]',
      );
      if (found === null) throw new Error("The new thread is not open.");
      return found;
    });
    expect([
      thread.textContent!.includes("Why does this wait?"),
      thread.textContent!.includes(
        "The release needs both the rate limit and the 429 message.",
      ),
    ]).toEqual([true, true]);
    expect(unscripted).toEqual([]);
  });
});
