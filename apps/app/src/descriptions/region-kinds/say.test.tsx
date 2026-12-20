import "../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
  waiting,
  type Frame,
} from "../../../../../packages/client/src/fake";
import { TendyId } from "../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../packages/view/src/fake";
import type { Data } from "../../../../../packages/view/src/index";
import {
  HOME_TEMPLATE,
  LEAD_TEMPLATE,
} from "../../../../../toolkits/board/index";
import { GARDEN_IN_VIEW } from "../live";
import { recordedPresses } from "../../../test-support/descriptions/seen-live";
import { drawnWith, portsFor } from "../../../test-support/descriptions/ports";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const POPPY = TendyId.spelled("t-ember");
const HOME = TendyId.spelled("t-juniper");

const DONE: Frame = answered({ kind: "done", done: { delivered: true } });

const drawnSaying = (
  text: string,
  here: TendyId,
  said: () => Frame,
  data: Data,
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "tendies.say": said },
  });
  const recorded = recordedPresses(client.call);
  const told: string[] = [];
  const view = drawnWith(
    text,
    portsFor(
      { data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
      recorded.presses,
      ({ what }) => void told.push(what),
    ),
  );
  const says = () =>
    client.calls
      .filter((call) => call.name === "tendies.say")
      .map((call) => call.input);
  return { view, acts: recorded.seen, told, says };
};

const card = (view: ReturnType<typeof drawnSaying>["view"], name: string) =>
  within(
    view.getByRole("heading", { name }).closest("[data-stop]") as HTMLElement,
  );

const typed = (field: HTMLElement, words: string) => {
  fireEvent.change(field, { target: { value: words } });
  fireEvent.keyDown(field, { key: "Enter" });
};

test("a Tendy's card on Home's list offers Say… with its glyph, which opens a one-line field in place, and Enter sends exactly what the composer sends, opening nothing", async () => {
  const { view, acts, says } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () => DONE,
    fixture(),
  );
  const moss = card(view, "Moss");
  const press = moss.getByRole("button", { name: "Say…" });
  expect(press.querySelector("svg")).not.toBeNull();
  fireEvent.click(press);
  const field = moss.getByRole("textbox", { name: "Say to Moss" });
  expect(field.tagName).toBe("INPUT");
  expect(document.activeElement).toBe(field);
  await act(async () => typed(field, "stop, and reverse that"));
  await waitFor(() =>
    expect(says()).toEqual([
      {
        tendy: MOSS,
        words: "stop, and reverse that",
        id: "id-2",
        goes: "now",
        files: [],
        pointed: [],
      },
    ]),
  );
  expect(acts.filter((one) => "kind" in one && one.kind === "open")).toEqual(
    [],
  );
  await waitFor(() => expect(moss.queryByRole("textbox")).toBeNull());
  expect(moss.getAllByText("Sent to Moss.").length).toBe(1);
  expect(view.queryByRole("dialog")).toBeNull();
});

test("when a Tendy appears twice, opening its inline reply focuses only the field on the card that was pressed", () => {
  const text =
    'root = Stack("stack", [Conversation("Talk", [Plot("t-moss", []), Plots("Growing here", "cards")])])';
  const { view } = drawnSaying(text, HOME, () => DONE, fixture());
  const copies = view
    .getAllByRole("heading", { name: "Moss" })
    .map((heading) => within(heading.closest<HTMLElement>("[data-stop]")!));
  expect(copies).toHaveLength(2);
  for (const copy of copies) {
    fireEvent.click(copy.getByRole("button", { name: "Say…" }));
    const field = copy.getByRole("textbox", { name: "Say to Moss" });
    expect(document.activeElement === field).toBe(true);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(
      document.activeElement === copy.getByRole("button", { name: "Say…" }),
    ).toBe(true);
  }
});

test("Escape closes the field and keeps nothing, and an empty line sends nothing", async () => {
  const { view, says } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () => DONE,
    fixture(),
  );
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  fireEvent.change(moss.getByRole("textbox", { name: "Say to Moss" }), {
    target: { value: "half a thought" },
  });
  fireEvent.keyDown(moss.getByRole("textbox", { name: "Say to Moss" }), {
    key: "Escape",
  });
  expect(moss.queryByRole("textbox")).toBeNull();
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  const again = moss.getByRole("textbox", {
    name: "Say to Moss",
  }) as HTMLInputElement;
  expect(again.value).toBe("");
  await act(async () => typed(again, "   "));
  expect(says()).toEqual([]);
});

test("a refusal from the daemon shows whole in the row, and the typed words are kept in the field", async () => {
  const why =
    "Moss has ended, so nothing more can be said to it; start it over first.";
  const { view } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () =>
      answered({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why },
      }),
    fixture(),
  );
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  await act(async () =>
    typed(
      moss.getByRole("textbox", { name: "Say to Moss" }),
      "while you are there, also the docs",
    ),
  );
  expect(await moss.findByText(why)).toBeTruthy();
  expect(
    (moss.getByRole("textbox", { name: "Say to Moss" }) as HTMLInputElement)
      .value,
  ).toBe("while you are there, also the docs");
  expect(moss.queryByText("Sent to Moss.")).toBeNull();
});

test("a lead's board offers Say… on each Tendy it lists, from the same row", () => {
  const { view } = drawnSaying(LEAD_TEMPLATE, MOSS, () => DONE, fixture());
  const listed = within(view.getByRole("region", { name: "Working here" }));
  const cards = listed.getAllByRole("article");
  expect(cards.length).toBeGreaterThan(0);
  cards.forEach((one) =>
    expect(within(one).getByRole("button", { name: "Say…" })).toBeTruthy(),
  );
});

const WAITING_TO_POPPY: Data = (() => {
  const data = fixture();
  return {
    ...data,
    waiting: [
      ...data.waiting,
      {
        id: "call-9",
        procedure: "tendies.say",
        about: { kind: "tendy", tendy: POPPY },
        machine: "devbox",
        at: "2026-11-11T11:27:00.000Z",
        hand: { kind: "person" },
        from: { kind: "person" },
        refused: null,
      },
    ],
  };
})();

test("a Tendy on another machine is said to through the same call, and a line that waits for the link is said once, by the card's needs, with the field closed", async () => {
  const { view, says } = drawnSaying(
    'root = Stack("stack", [Plot("t-ember", [])])',
    HOME,
    () => waiting("call-9", "devbox"),
    WAITING_TO_POPPY,
  );
  const poppy = card(view, "Poppy");
  fireEvent.click(poppy.getByRole("button", { name: "Say…" }));
  await act(async () =>
    typed(
      poppy.getByRole("textbox", { name: "Say to Poppy" }),
      "pause the deploy",
    ),
  );
  await waitFor(() =>
    expect(says()).toEqual([
      {
        tendy: POPPY,
        words: "pause the deploy",
        id: "id-2",
        goes: "now",
        files: [],
        pointed: [],
      },
    ]),
  );
  await waitFor(() => expect(poppy.queryByRole("textbox")).toBeNull());
  expect(
    poppy
      .getAllByText(/waits for the link to devbox/)
      .map((one) => one.textContent),
  ).toEqual(["Words to Poppy waits for the link to devbox"]);
});

test("a description's own field and press named Say… go to its Tendy as a press, never as a line the person typed", async () => {
  const { view, told, says } = drawnSaying(
    'root = Stack("stack", [TextField("Say…", "", @Do("Say this to Moss."))])',
    MOSS,
    () => DONE,
    fixture(),
  );
  expect(view.queryByRole("textbox", { name: /^Say to / })).toBeNull();
  const field = view.getByRole("textbox", { name: "Say…" });
  await act(async () => typed(field, "stop, and reverse that"));
  expect(told).toEqual(["Say this to Moss."]);
  expect(says()).toEqual([]);
});

test("a try whose answer is lost and the next Enter send the same line with the same id, so the Tendy hears it once", async () => {
  const tries: Array<() => Frame> = [
    () => {
      throw new Error("the socket closed");
    },
    () => DONE,
  ];
  const { view, says } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () => tries.shift()!(),
    fixture(),
  );
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  const field = moss.getByRole("textbox", { name: "Say to Moss" });
  await act(async () => typed(field, "stop, and reverse that"));
  expect(await moss.findByText(/^Your line was not sent/)).toBeTruthy();
  await act(async () =>
    fireEvent.keyDown(moss.getByRole("textbox", { name: "Say to Moss" }), {
      key: "Enter",
    }),
  );
  await waitFor(() => expect(says().length).toBe(2));
  const [first, second] = says() as readonly { readonly id: string }[];
  expect(second!.id).toBe(first!.id);
});

test("on a pointer screen the open field has a named close press and a named glyph send press, and the close press shuts it", () => {
  const { view } = drawnSaying(HOME_TEMPLATE, HOME, () => DONE, fixture());
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  const send = moss.getByRole("button", { name: "Send to Moss" });
  expect([
    send.textContent,
    send.querySelector("svg") !== null,
    moss.queryByRole("button", { name: "Say…" }),
  ]).toEqual(["", true, null]);
  fireEvent.click(moss.getByRole("button", { name: "Cancel message to Moss" }));
  expect([
    moss.queryByRole("textbox"),
    moss.queryAllByRole("button", { name: "Say…" }).length,
  ]).toEqual([null, 1]);
});

test("Enter while the words are still being composed sends nothing", async () => {
  const { view, says } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () => DONE,
    fixture(),
  );
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  const field = moss.getByRole("textbox", { name: "Say to Moss" });
  fireEvent.change(field, { target: { value: "にほん" } });
  await act(async () =>
    fireEvent.keyDown(field, { key: "Enter", isComposing: true }),
  );
  expect(says()).toEqual([]);
  expect(
    (moss.getByRole("textbox", { name: "Say to Moss" }) as HTMLInputElement)
      .value,
  ).toBe("にほん");
});

test("a double Enter sends the line once", async () => {
  const { view, says } = drawnSaying(
    HOME_TEMPLATE,
    HOME,
    () => DONE,
    fixture(),
  );
  const moss = card(view, "Moss");
  fireEvent.click(moss.getByRole("button", { name: "Say…" }));
  const field = moss.getByRole("textbox", { name: "Say to Moss" });
  typed(field, "stop");
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(moss.queryByRole("textbox")).toBeNull());
  expect(says().length).toBe(1);
});
