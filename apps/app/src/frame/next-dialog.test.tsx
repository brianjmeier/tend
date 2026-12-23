import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { NextDialog } from "./next-dialog";

afterEach(cleanup);

test("on a touch screen Tend's dialog shows its presses without their keys", () => {
  const view = render(
    <NextDialog
      waiting={null}
      here={{ kind: "nothing" }}
      onGo={() => {}}
      onStay={() => {}}
    />,
  );
  const keys = [...view.getByRole("dialog").querySelectorAll("kbd")].map(
    (kbd) => kbd.parentElement!.className.split(" "),
  );
  expect(keys.length).toBe(1);
  expect(keys.every((held) => held.includes("touch:hidden"))).toBe(true);
});

test("when the Tendy here is the one that waits, the dialog names it instead of saying nothing here needs you", () => {
  const view = render(
    <NextDialog
      waiting={null}
      here={{ kind: "only", name: "Moss" }}
      onGo={() => {}}
      onStay={() => {}}
    />,
  );
  expect(view.getByRole("dialog").textContent).toContain(
    "Only Moss needs you here.",
  );
  expect(view.getByRole("dialog").textContent).not.toContain(
    "Nothing in this garden needs you.",
  );
});
