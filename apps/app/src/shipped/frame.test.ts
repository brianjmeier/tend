import { expect, test } from "bun:test";

import { problemsIn } from "../../../../packages/kit/src/check";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered";
import { frameFor } from "./frame";

const ON_THE_MAC = offeredBy(EVERY_CALL);

const THROUGH_THE_RELAY = offeredBy((name) => PHONE_CALLS.has(name));

test("Tend's own frame is a description the kit draws whole, whatever the client may do", () => {
  expect([
    problemsIn(frameFor(ON_THE_MAC, true)),
    problemsIn(frameFor(THROUGH_THE_RELAY, true)),
  ]).toEqual([[], []]);
});

test("the frame has no foot: its Shell holds the sidebar and the outlet, and no Tendy", () => {
  expect([
    frameFor(ON_THE_MAC, true).includes("frame = Shell([side, Outlet()])"),
    frameFor(ON_THE_MAC, true).includes("Tendy("),
    frameFor(THROUGH_THE_RELAY, true).includes("Tendy("),
  ]).toEqual([true, false, false]);
});

test("the frame offers the theme only to a client that keeps one", () => {
  expect([
    frameFor(ON_THE_MAC, true).includes("Theme()"),
    frameFor(THROUGH_THE_RELAY, true).includes("Theme()"),
  ]).toEqual([true, false]);
});

test("the frame names Jump once", () => {
  expect([
    frameFor(ON_THE_MAC, true).match(/Jump\(/g)?.length,
    frameFor(THROUGH_THE_RELAY, true).match(/Jump\(/g)?.length,
  ]).toEqual([1, 1]);
});

test("the frame names the machines in its sidebar's foot only while the page reaches Tend, and is drawn whole either way", () => {
  expect([
    frameFor(ON_THE_MAC, true).includes('Machines("line")'),
    frameFor(ON_THE_MAC, false).includes('Machines("line")'),
    problemsIn(frameFor(ON_THE_MAC, false)),
  ]).toEqual([true, false, []]);
});

test("the frame offers the Archive in its sidebar's foot, beside Settings, only to a client that may read the archive", () => {
  expect([
    frameFor(ON_THE_MAC, true).includes(
      'Open("Settings", "settings", "settings"), Open("Archive", "archive", "archive")',
    ),
    frameFor(THROUGH_THE_RELAY, true).includes("Archive"),
  ]).toEqual([true, false]);
});

test("the sidebar's foot opens Settings and not the kit, which opens from Settings", () => {
  expect(
    [ON_THE_MAC, THROUGH_THE_RELAY].map((offered) => [
      frameFor(offered, true).includes(
        'Open("Settings", "settings", "settings")',
      ),
      frameFor(offered, true).includes('"kit")'),
    ]),
  ).toEqual([
    [true, false],
    [true, false],
  ]);
});

test("the frame opens Home from the head of its sidebar, between the wordmark and Jump, whatever the client may do", () => {
  expect(
    [ON_THE_MAC, THROUGH_THE_RELAY].map((offered) =>
      frameFor(offered, true).includes(
        'Wordmark("Tend", "sprout", "initial"), Open("Home", "home", "home"), Jump("Jump")',
      ),
    ),
  ).toEqual([true, true]);
});
