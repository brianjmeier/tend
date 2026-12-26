import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { answered } from "../../../../packages/client/src/fake";
import { fixture } from "../../../../packages/view/src/fake";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { frame } from "../../test-support/dom";
import { MOSS } from "../../test-support/garden-app-harness";
import { pageAt } from "../../test-support/page";
import { fakeScroll } from "../../test-support/scroll";
import { HOME_OPENING } from "../garden-app";

afterEach(cleanup);

const hiddenReply = async () => {
  const data = fixture();
  const { client, seen, view } = pageAt(
    "one",
    HOME_OPENING,
    data,
    fakeScroll(),
    { "palette.history": () => answered(paletteHistoryOf([])) },
  );
  await act(async () => frame());
  const list = view.getByRole("region", { name: "Conversations" });
  fireEvent.click(within(list).getByRole("button", { name: /^Moss / }));
  await act(async () => frame());
  const back = view.getByRole("button", { name: "Conversations" });
  act(() => seen.hide());
  await act(async () =>
    client.show({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS ? { ...one, line: "All twelve are written." } : one,
      ),
    }),
  );
  const unread = async () => {
    await act(async () => frame());
    const row = view.getByRole("button", { name: /All twelve are written/ });
    return within(row).queryByRole("img", { name: "New" });
  };
  return { back, seen, unread };
};

test("returning to the list leaves a hidden reply unread", async () => {
  const { back, seen, unread } = await hiddenReply();
  fireEvent.click(back);
  act(() => seen.show());
  expect(await unread()).not.toBeNull();
});

test("returning to the open conversation clears its unread mark", async () => {
  const { back, seen, unread } = await hiddenReply();
  act(() => seen.show());
  fireEvent.click(back);
  expect(await unread()).toBeNull();
});
