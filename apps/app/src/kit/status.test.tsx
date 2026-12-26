import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { Status } from "./status";

afterEach(cleanup);

test("a status reads as its words alone, beside a dot, and carries its tone: fine, waits on you, a caution or off", () => {
  const view = render(
    <>
      <Status tone="fine" words="signed in" />
      <Status tone="waits" words="signed out" />
      <Status tone="warn" words="not running" />
      <Status tone="off" words="unknown" />
    </>,
  );
  const shown = [
    ...view.container.querySelectorAll<HTMLElement>("[data-status]"),
  ];
  expect(
    shown.map((one) => [
      one.getAttribute("data-tone"),
      one.textContent,
      one.querySelector("[aria-hidden]") !== null,
    ]),
  ).toEqual([
    ["fine", "signed in", true],
    ["waits", "signed out", true],
    ["warn", "not running", true],
    ["off", "unknown", true],
  ]);
});

test("a status that waits on you wears the waits mark beside plain words, and a caution wears another shape and its own colour", () => {
  const view = render(
    <>
      <Status tone="waits" words="signed out" />
      <Status tone="warn" words="not running" />
    </>,
  );
  const looks = [
    ...view.container.querySelectorAll<HTMLElement>("[data-status]"),
  ].map((one) => {
    const mark = one.querySelector("[aria-hidden]")!;
    return {
      waits: mark.classList.contains("bg-waits"),
      round: mark.classList.contains("rounded-full"),
      plain: one.classList.contains("text-ink"),
    };
  });
  expect(looks).toEqual([
    { waits: true, round: true, plain: true },
    { waits: false, round: false, plain: false },
  ]);
});
