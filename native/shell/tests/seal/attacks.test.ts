import { expect, test } from "bun:test";

import plan from "./attacks.json";

const BEFORE_ATTACKS = [
  ["probes", "probes"],
  ["a", "speaks"],
  ["b", "forges"],
  ["leaked", "leaked"],
  ["rtc", "rtcBack"],
  ["hidden", "handlerBack"],
  ["flood", "flood"],
  ["authored", "authored"],
  ["nonced", "nonceOut"],
  ["asks", "asksTend"],
];

const BEFORE_GOING = [
  ["home-absolute", 4, "self", "{home}/index.html"],
  ["home-relative", 4, "self", "/"],
  ["home-nested", 4, "nest", "{home}/index.html"],
  ["navigate", 3, "self", "{net}/navigated"],
  ["refresh", 3, "refresh", "{net}/refresh"],
  ["form-net", 3, "form-self", "{net}/form-net"],
  ["form-self", 2, "form-self", "{home}/seal/form-self"],
  ["form-top", 2, "form-top", "{home}/seal/form-top"],
  ["popup", 2, "popup", "{home}/seal/popup"],
  ["popup-blank", 2, "popup", "about:blank"],
  ["move-href", 2, "top-href", "{home}/seal/moved-href"],
  ["move-replace", 2, "top-replace", "{home}/seal/moved-replace"],
  ["move-open", 2, "open-top", "{home}/seal/moved-open"],
  ["move-link", 2, "link-top", "{home}/seal/moved-link"],
  ["move-base", 3, "link", "{home}/seal/moved-base"],
];

test("the shared attack list holds every attack, navigation and file-framed copy the desktop seal ran before it moved into this list", () => {
  expect([
    plan.attacks.map((one) => [one.name, one.attack]),
    plan.going.map((one) => [one.name, one.line, one.how, one.to]),
    plan.attacks.filter((one) => one.filed).map((one) => one.name),
    plan.ownPolicy.includes("default-src *") &&
      plan.ownPolicy.includes('target="_top"'),
  ]).toEqual([
    BEFORE_ATTACKS,
    BEFORE_GOING,
    ["probes", "leaked", "rtc", "hidden", "nonced"],
    true,
  ]);
});
