import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { ScreenContext } from "../screen/on-screen";
import { DESKTOP, type Screen } from "../screen/screen";
import { NextDialog } from "./next-dialog";

afterEach(cleanup);

test("Tend's dialog shows its presses with their keys in a window, and without them on a phone", () => {
  const keysOn = (screen: Screen): number => {
    const view = render(
      <ScreenContext.Provider value={screen}>
        <NextDialog
          waiting={null}
          here={{ kind: "nothing" }}
          onGo={() => {}}
          onStay={() => {}}
        />
      </ScreenContext.Provider>,
    );
    const keys = view.getByRole("dialog").querySelectorAll("kbd").length;
    cleanup();
    return keys;
  };
  expect([keysOn(DESKTOP), keysOn({ kind: "phone", layout: "one" })]).toEqual([
    1, 0,
  ]);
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
