import { chooseOption, optionsIn } from "../../test-support/select";
import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { fixture } from "../../../../packages/view/src/fake";
import { answered } from "../../../../packages/client/src/fake";
import {
  body,
  callsTo,
  mountedIn,
  MOSS,
  NO_TRANSCRIPT,
  talkedTo,
} from "../../test-support/garden-app-harness";

afterEach(cleanup);

test("Move garden… in the palette asks for a new parent above the composer, without a dialog or losing the current message", async () => {
  const { client } = mountedIn(MOSS, {
    stream: [fixture()],
    script: {
      ...NO_TRANSCRIPT,
      "tendies.move": () => answered({ kind: "done", done: { moved: MOSS } }),
    },
  });
  await talkedTo(MOSS);
  const message = (await body().findByRole("textbox", {
    name: "Message",
  })) as HTMLTextAreaElement;
  fireEvent.change(message, { target: { value: "Keep this note" } });
  expect(body().queryByRole("button", { name: /^Move / })).toBeNull();
  const jump = () =>
    body().getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
  );
  await act(
    async () => void fireEvent.change(jump(), { target: { value: "> move" } }),
  );
  await act(async () => void fireEvent.keyDown(jump(), { key: "Enter" }));
  const move = within(body().getByRole("group", { name: "Move Moss" }));
  const target = move.getByRole("combobox", { name: "Garden" });
  expect(
    target
      .closest(".overflow-y-auto")
      ?.parentElement?.hasAttribute("data-composer-column"),
  ).toBe(true);
  expect(await optionsIn(target)).not.toContain("Linden");
  await chooseOption(target, "Fern");
  expect(callsTo(client, "tendies.move")).toEqual([]);
  fireEvent.change(move.getByRole("textbox", { name: "Why" }), {
    target: { value: "These tasks belong together" },
  });
  fireEvent.click(move.getByRole("button", { name: "Ask to move" }));
  await waitFor(() =>
    expect(callsTo(client, "tendies.move")).toEqual([
      { tendy: MOSS, parent: "t-fern", why: "These tasks belong together" },
    ]),
  );
  expect(message.value).toBe("Keep this note");
});
