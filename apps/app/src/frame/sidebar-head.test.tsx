import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { fixture } from "../../../../packages/view/src/fake";
import { drawnLive } from "../../test-support/descriptions/seen-live";
import { WINDOW_REACH } from "../kit/offered";
import { frameFor } from "../shipped/frame";

afterEach(cleanup);

const hidden = (node: Node): boolean =>
  node instanceof Element && node.getAttribute("aria-hidden") === "true";

const heard = (node: Node): string => {
  if (hidden(node)) return "";
  if (node.nodeType === node.TEXT_NODE) return node.textContent ?? "";
  return [...node.childNodes].map(heard).join("");
};

test("the frame's sidebar is headed by Tend's wordmark, the sprout as its T and end in the hand face, heard as Tend, and no heading or press says it again", () => {
  const { view } = drawnLive(frameFor(WINDOW_REACH.offered, true), fixture());
  const side = within(view.getByRole("navigation", { name: "Gardens" }));
  const mark = view
    .getByRole("navigation", { name: "Gardens" })
    .querySelector<HTMLElement>("[data-wordmark]")!;
  expect([
    mark.dataset.glyphAt,
    heard(mark),
    mark.querySelector('[aria-hidden="true"]')!.textContent,
  ]).toEqual(["initial", "Tend", "end"]);
  expect(mark.querySelector('[aria-hidden="true"]')!.className).toContain(
    "type-wordmark",
  );
  expect(side.queryByRole("heading", { name: "Tend" })).toBeNull();
  expect(side.queryByRole("button", { name: "Tend" })).toBeNull();
});
