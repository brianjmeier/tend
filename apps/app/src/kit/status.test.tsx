import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { Status } from "./status";

afterEach(cleanup);

test("a status reads as its words alone, beside a dot, and carries its tone: fine, needs you or off", () => {
  const view = render(
    <>
      <Status tone="fine" words="signed in" />
      <Status tone="needs" words="signed out" />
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
    ["needs", "signed out", true],
    ["off", "unknown", true],
  ]);
});
