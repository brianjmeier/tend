import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent } from "@testing-library/react";

import { answered, type Script } from "../../../../packages/client/src/fake";
import { fixture, planted } from "../../../../packages/view/src/fake";
import {
  body,
  mountedWith,
  NO_TRANSCRIPT,
  NOWHERE_OUTSIDE,
  selected,
  sprout,
  SPROUT,
  startTendy,
  TURNS_AT_ONCE,
} from "../../test-support/garden-app-harness";
import { HOME_OPENING } from "../garden-app";
import { WINDOW_REACH } from "../kit/offered";
import type { Turn } from "../settings/face-turn";

const original = Element.prototype.animate;
afterEach(() => {
  cleanup();
  Element.prototype.animate = original;
});

const mount = async (
  start: Script["tendies.start"],
  turn: Turn = TURNS_AT_ONCE,
) => {
  const app = mountedWith(
    { script: { ...NO_TRANSCRIPT, "tendies.start": start } },
    HOME_OPENING,
    { runs: [] },
    null,
    "other",
    WINDOW_REACH,
    NOWHERE_OUTSIDE,
    turn,
  );
  app.scroll.wide = 1280;
  app.scroll.tall = 720;
  await body().findByRole("button", { name: "New Tendy" });
  startTendy();
  await body().findByRole("button", {
    name: "Runs on: The garden's fallbacks",
  });
  fireEvent.input(body().getByRole("textbox", { name: "What it is for" }), {
    target: { value: "Review the test" },
  });
  return app;
};

const submit = () =>
  act(
    async () =>
      void fireEvent.click(body().getByRole("button", { name: /^Start/ }), {
        detail: 1,
      }),
  );

test("a start confirmed after leaving offers Open, keeping the other garden and its cursor in place", async () => {
  const { client } = await mount(() =>
    answered({ kind: "done", done: { started: SPROUT } }),
  );
  const release = client.holds();
  await submit();
  await act(
    async () =>
      void fireEvent.click(body().getByRole("treeitem", { name: "Moss" })),
  );
  expect(selected()).toBe("Moss");
  const focus = document.activeElement;
  await act(async () => release());
  await act(async () => client.show(planted(fixture(), [sprout])));
  expect(selected()).toBe("Moss");
  expect(document.activeElement).toBe(focus);
  expect(document.querySelector("[data-vine]")).toBeNull();
  await act(
    async () =>
      void fireEvent.click(body().getByRole("button", { name: "Open" })),
  );
  expect(selected()).toBe("sprout");
});

test("a refused background start keeps a persistent Resume action, reason and original brief", async () => {
  const { client, clock } = await mount(() =>
    answered({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: "Check the folder." },
    }),
  );
  const release = client.holds();
  await submit();
  await act(
    async () =>
      void fireEvent.click(body().getByRole("treeitem", { name: "Moss" })),
  );
  await act(async () => release());
  await act(async () => clock.advance(20000));
  expect(selected()).toBe("Moss");
  expect(body().getByText("Check the folder.")).toBeDefined();
  expect(body().getByText("Start failed")).toBeDefined();
  await act(
    async () =>
      void fireEvent.click(body().getByRole("button", { name: "Resume" })),
  );
  expect(
    (
      body().getByRole("textbox", {
        name: "What it is for",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Review the test");
  expect(body().queryByRole("button", { name: "Resume" })).toBeNull();
});

for (const failure of ["refusal", "exception"]) {
  test(`a fast ${failure} leaves the brief editable even when the view transition runs late during a retry`, async () => {
    const changes: (() => void)[] = [];
    const { client } = await mount(
      () => {
        if (failure === "exception") throw new Error("Disconnected");
        return answered({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "Refused" },
        });
      },
      async (change) => {
        changes.push(change);
      },
    );
    await submit();
    const field = () =>
      body().getByRole("textbox", {
        name: "What it is for",
      }) as HTMLTextAreaElement;
    expect(field().value).toBe("Review the test");
    expect(
      body().getByText(failure === "exception" ? /Disconnected/ : "Refused"),
    ).toBeDefined();
    fireEvent.input(field(), { target: { value: "Review the revised test" } });
    const release = client.holds();
    await submit();
    expect(changes).toHaveLength(2);
    act(() => changes[0]!());
    expect(field().value).toBe("Review the revised test");
    await act(async () => release());
    act(() => changes[1]!());
    expect(field().value).toBe("Review the revised test");
  });
}

for (const first of [true, false]) {
  test(`interrupting a ${first ? "first" : "repeat"} entrance by switching tabs consumes it`, async () => {
    const { client, stashed, view } = await mount(() =>
      answered({ kind: "done", done: { started: SPROUT } }),
    );
    stashed.set(
      `tend.bubble.${SPROUT}`,
      JSON.stringify({ open: true, width: 1 / 3, height: 1 }),
    );
    if (!first) stashed.set("tend.tendy.started", "true");
    const style = document.createElement("style");
    style.textContent =
      "[data-tendy-press] { --duration-rappel: 900ms; } [data-bubble] { --duration-arrival: 180ms; }";
    view.container.append(style);
    const running = new Set<Element>();
    Element.prototype.animate = function () {
      running.add(this);
      return {
        finished: new Promise(() => {}),
        cancel: () => running.delete(this),
      } as unknown as Animation;
    };
    await submit();
    await act(async () => client.show(planted(fixture(), [sprout])));
    expect(selected()).toBe("sprout");
    expect(running.size).toBeGreaterThan(0);
    expect(document.querySelector("[data-vine]") !== null).toBe(first);
    await act(
      async () =>
        void fireEvent.click(body().getByRole("tab", { name: /^Home/ })),
    );
    expect(running.size).toBe(0);
    await act(
      async () =>
        void fireEvent.click(body().getByRole("tab", { name: /^sprout/ })),
    );
    expect([selected(), running.size]).toEqual(["sprout", 0]);
  });
}
