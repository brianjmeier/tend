import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { useOpener } from "./use-overlay-focus";

afterEach(cleanup);

function Opened({ told }: { readonly told: (opener: string | null) => void }) {
  const opener = useOpener();
  told(opener?.id ?? null);
  return null;
}

const openerAfter = (act: (button: HTMLElement) => void): string | null => {
  let opener: string | null = null;
  const page = (open: boolean) => (
    <>
      <button id="press" type="button">
        <span>Open</span>
      </button>
      {open ? <Opened told={(one) => (opener = one)} /> : null}
    </>
  );
  const view = render(page(false));
  act(view.getByRole("button"));
  view.rerender(page(true));
  view.unmount();
  return opener;
};

test("a button pressed with the pointer opened what comes next, though Tend's window gives it no focus; a key or a press elsewhere forgets it", () => {
  expect([
    openerAfter((button) => fireEvent.pointerDown(button.firstElementChild!)),
    openerAfter((button) => {
      fireEvent.pointerDown(button);
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    }),
    openerAfter((button) => {
      fireEvent.pointerDown(button);
      fireEvent.pointerDown(document.body);
    }),
  ]).toEqual(["press", null, null]);
});
