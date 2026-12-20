import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { NextDialog } from "./next-dialog";

afterEach(cleanup);

test("on a touch screen Tend's dialog shows its presses without their keys", () => {
  const view = render(
    <NextDialog waiting={null} onGo={() => {}} onStay={() => {}} />,
  );
  const keys = [...view.getByRole("dialog").querySelectorAll("kbd")].map(
    (kbd) => kbd.parentElement!.className.split(" "),
  );
  expect(keys.length).toBe(1);
  expect(keys.every((held) => held.includes("touch:hidden"))).toBe(true);
});
