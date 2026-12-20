import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef, useState } from "react";

import { focusAskedWhile, noneScrolled } from "../../test-support/focus";
import {
  RETURNS_WHEN_LOST,
  useCover,
  useOpener,
  useOverlayFocus,
  useReturnsFocus,
} from "./use-overlay-focus";

afterEach(cleanup);

function Covering({ onClose }: { readonly onClose: () => void }) {
  const cover = useCover("button", onClose);
  return (
    <div data-testid="dim" {...cover}>
      <div role="dialog" aria-label="Ask">
        <p>Words</p>
        <button type="button">Keep</button>
      </div>
    </div>
  );
}

function Opens({ child }: { readonly child: "cover" | "note" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button">Elsewhere</button>
      {open && child === "cover" ? (
        <Covering onClose={() => setOpen(false)} />
      ) : null}
      {open && child === "note" ? (
        <Note onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function Note({ onClose }: { readonly onClose: () => void }) {
  useReturnsFocus(useOpener(), RETURNS_WHEN_LOST);
  return (
    <button type="button" onClick={onClose}>
      Done
    </button>
  );
}

test("a cover takes focus in, closes on Esc and on its dim but not on what it holds, and gives focus back to what opened it", () => {
  const view = render(<Opens child="cover" />);
  const opener = view.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Keep" }),
  );
  fireEvent.click(view.getByText("Words"));
  expect(view.queryByRole("dialog")).not.toBeNull();
  fireEvent.keyDown(view.getByRole("button", { name: "Keep" }), {
    key: "Escape",
  });
  expect([view.queryByRole("dialog"), document.activeElement]).toEqual([
    null,
    opener,
  ]);
  fireEvent.click(opener);
  fireEvent.click(view.getByTestId("dim"));
  expect([view.queryByRole("dialog"), document.activeElement]).toEqual([
    null,
    opener,
  ]);
});

test("something that returns focus only when it was lost gives it back if the person was inside, and leaves it where they moved to", () => {
  const view = render(<Opens child="note" />);
  const opener = view.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  view.getByRole("button", { name: "Done" }).focus();
  act(() => fireEvent.click(view.getByRole("button", { name: "Done" })));
  expect(document.activeElement).toBe(opener);
  fireEvent.click(opener);
  const elsewhere = view.getByRole("button", { name: "Elsewhere" });
  elsewhere.focus();
  act(() => fireEvent.click(view.getByRole("button", { name: "Done" })));
  expect(document.activeElement).toBe(elsewhere);
});

function Overlay({ into }: { readonly into: string }) {
  const root = useRef<HTMLDivElement>(null);
  const keyed = useOverlayFocus(root, into, () => false);
  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Picker"
      tabIndex={-1}
      onKeyDown={keyed}
    >
      <button type="button" disabled>
        Off
      </button>
      <input type="search" aria-label="Search" />
    </div>
  );
}

test("an overlay takes focus without scrolling the window, into its first usable match or else onto itself", async () => {
  const asked = await focusAskedWhile(() => {
    render(<Overlay into="input" />);
    cleanup();
    render(<Overlay into="a" />);
  });
  expect([asked.map((one) => one.by), noneScrolled(asked)]).toEqual([
    ["Search", "Picker"],
    true,
  ]);
});
