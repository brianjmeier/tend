import { tipSaid } from "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { PHONE_CALLS } from "../../../../../../packages/protocol/src/phone";
import {
  EVERY_CALL,
  offeredBy,
} from "../../../../../../packages/view/src/offered";
import {
  drawnLive,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";
import { frameFor } from "../../../shipped/frame";
import { printedFor } from "../../../shell/keys";

const GARDEN_STRIP = 'root = Stack("stack", [Head([])])';

afterEach(cleanup);

test("Out steps from the garden in view to the garden around it", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("row", [Out("Out")])',
    fixture(),
    TendyId.spelled("t-quiet-heron"),
  );
  fireEvent.click(view.getByRole("button", { name: "Out" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
    },
  ]);
});

test("Out drawn alone looks as the strip at a garden's head draws it: the ‹ glyph alone, named Out, with its key in the app's tip and no browser title", async () => {
  const { view } = drawnLiveAt(
    'root = Stack("row", [Out("Out")])',
    fixture(),
    TendyId.spelled("t-quiet-heron"),
  );
  const out = view.getByRole("button", { name: "Out" });
  fireEvent.focus(out);
  expect([
    out.textContent,
    [...out.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
    out.hasAttribute("title"),
    tipSaid(await view.findByRole("tooltip")),
  ]).toEqual(["", ["chevron_l"], false, ["Out", printedFor("out", "none")]]);
});

test("at Home there is nowhere out to go, so Out is not drawn at all, for the eye or a screen reader", () => {
  const { view } = drawnLive('root = Stack("row", [Out("Out")])', fixture());
  expect([
    view.queryByRole("button", { name: "Out", hidden: true }) === null,
    view.container.textContent,
  ]).toEqual([true, ""]);
});

test("the strip at a garden's head holds Out inside a garden and not at Home, and the frame's top bar holds none, on the Mac and through the relay alike", () => {
  const outsIn = (
    text: string,
    at: TendyId | null,
    place: string,
  ): readonly string[] => {
    const { view } =
      at === null
        ? drawnLive(text, fixture())
        : drawnLiveAt(text, fixture(), at);
    const names = [
      ...view.container.querySelector(place)!.querySelectorAll("button"),
    ].map(
      (button) => button.getAttribute("aria-label") ?? button.textContent ?? "",
    );
    cleanup();
    return names.filter((name) => name.startsWith("Out"));
  };
  const moss = TendyId.spelled("t-moss");
  const phone = offeredBy((name) => PHONE_CALLS.has(name));
  const mac = offeredBy(EVERY_CALL);
  expect([
    outsIn(GARDEN_STRIP, null, "div"),
    outsIn(GARDEN_STRIP, moss, "div"),
    outsIn(frameFor(mac, true), moss, "[data-shell-top]"),
    outsIn(frameFor(phone, true), moss, "[data-shell-top]"),
  ]).toEqual([[], ["Out"], [], []]);
});
