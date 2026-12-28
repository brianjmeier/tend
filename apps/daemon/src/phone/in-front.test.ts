import { expect, test } from "bun:test";

import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { phonesInFront } from "./in-front";

const PHONE = "a phone";
const TABLET = "a tablet";
const [OLD, NEW, ITS] = [{}, {}, {}];

const opened = () => phonesInFront(manualClock(FAKE_START));

test("a phone in front stays so while another says it is not, and is not once it says so itself", () => {
  const fronts = opened();
  expect([
    fronts.read(TABLET, ITS, false),
    fronts.read(PHONE, OLD, true),
    fronts.read(TABLET, ITS, false),
    fronts.read(PHONE, OLD, false),
    fronts.read(TABLET, ITS, false),
  ]).toEqual([false, true, true, false, false]);
});

test("what a phone says on its new line stands over what it said on an old one nobody closed", () => {
  const fronts = opened();
  fronts.read(PHONE, OLD, true);
  expect(fronts.read(PHONE, NEW, false)).toBe(false);
});

test("an old line that ends late takes nothing from what the phone said on its new one, and the new one's end does", () => {
  const fronts = opened();
  fronts.read(PHONE, OLD, true);
  fronts.read(PHONE, NEW, true);
  fronts.ended(PHONE, OLD);
  const after = fronts.read(TABLET, ITS, false);
  fronts.ended(PHONE, NEW);
  expect([after, fronts.read(TABLET, ITS, false)]).toEqual([true, false]);
});
