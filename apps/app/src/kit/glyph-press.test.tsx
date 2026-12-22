import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { GlyphPress } from "./glyph-press";
import type { IconName } from "./icons";

afterEach(cleanup);

const clicked = (glyph: IconName): number => {
  let presses = 0;
  const view = render(
    <GlyphPress
      glyph={glyph}
      words="Press"
      keys={null}
      look="row"
      current={false}
      disabled={false}
      onPress={() => (presses += 1)}
    />,
    { wrapper: Timed },
  );
  const button = view.getByRole("button", { name: "Press" });
  fireEvent.click(button, { detail: 1 });
  fireEvent.click(button, { detail: 2 });
  view.unmount();
  return presses;
};

test("the second click of a double click removes nothing more, since the next row has moved under the pointer", () => {
  expect([clicked("trash"), clicked("chevron_d")]).toEqual([1, 2]);
});
