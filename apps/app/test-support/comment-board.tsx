import { expect } from "bun:test";
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";

import {
  answered,
  failed,
  fakeClient,
} from "../../../packages/client/src/fake";
import type { TendyId } from "../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixtureBodies } from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import { seqIds } from "../../../packages/world/src/fake";
import { useDrafting } from "../src/comments/book";
import { namingIn } from "../src/comments/naming";
import { Surface } from "../src/descriptions/description";
import { GARDEN_IN_VIEW } from "../src/descriptions/live";
import { windowOf } from "../src/descriptions/window";
import { NOWHERE } from "../src/shell/tabs";
import type { Box } from "../src/transcript/scroll";
import { portsFor, SEEN_SEATS, windowFactsOn } from "./descriptions/ports";
import { recordedPresses } from "./descriptions/seen-live";
import { answersBodies } from "./pages";
import { fakeScroll } from "./scroll";

export const BOARD_TALK =
  'root = Stack("stack", [Conversation("Talk", [Asks("inside"), Tendies("Working here"), Regions()])])';

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const SIZES: Readonly<
  Record<string, { readonly width: number; readonly height: number }>
> = {
  "data-card-bar": { width: 80, height: 32 },
  "data-spot-box": { width: 300, height: 200 },
  "data-spot-held": { width: 300, height: 200 },
  "data-composer-at": { width: 304, height: 160 },
};

const whoOf =
  (data: Data) =>
  (hand: { readonly kind: string; readonly tendy?: TendyId }) =>
    hand.kind === "person"
      ? "you"
      : (data.tendies.find((one) => one.id === hand.tendy)?.name ?? hand.kind);

export const boardWith = async (
  first: Data,
  here: TendyId,
  boxes: Readonly<Record<string, Box>>,
  wide: number,
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "comments.send": () => answered({ sent: 1 }),
      "comments.reply": () => answered({ replied: "th" }),
      "comments.resolve": () => answered({ resolved: "th" }),
      "comments.delete": (input: { readonly thread: string }) =>
        input.thread === "th-refused"
          ? failed(
              409,
              "invalid",
              "the thread is kept in a shape this version cannot read",
            )
          : answered({ deleted: input.thread }),
      "comments.clear": () => answered({ cleared: 1 }),
      "boards.page": answersBodies(fixtureBodies()),
    },
  });
  const scroll = fakeScroll();
  scroll.wide = wide;
  scroll.tall = 900;
  scroll.extent = { width: 760, height: 1400 };
  scroll.boxOf = (element) =>
    boxes[
      element.getAttribute("data-card") ??
        ["drawing", "bubble", "zoom", "canvas-send"].find((mark) =>
          element.hasAttribute(`data-${mark}`),
        ) ??
        ""
    ] ?? NOTHING;
  scroll.sizeOf = (element) =>
    Object.entries(SIZES).find(([mark]) => element.hasAttribute(mark))?.[1] ??
    null;
  const recorded = recordedPresses(client.call);
  const ids = seqIds();
  const given: { set: (data: Data) => void } = { set: () => {} };
  const facts = windowFactsOn(client.call, first.pages);
  function Drawn() {
    const [data, setData] = useState(first);
    given.set = setData;
    const drafting = useDrafting(client.call, ids, data, NOWHERE);
    const window = windowOf({
      ...facts,
      scroll,
      comments: {
        drafting,
        threads: data.threads,
        waiting: data.waiting,
        whoOf: whoOf(data),
        naming: namingIn(data),
        now: FIXTURE_NOW,
      },
    });
    return (
      <Surface
        text={BOARD_TALK}
        ports={{
          ...portsFor(
            { data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
            recorded.presses,
            () => {},
          ),
          window,
          seats: {
            ...SEEN_SEATS,
            beside: { ...SEEN_SEATS.beside, drawn: () => () => {} },
          },
        }}
      />
    );
  }
  const view = render(<Drawn />);
  await waitFor(() =>
    expect(view.container.querySelector("[data-card]")).not.toBeNull(),
  );
  return {
    view,
    scroll,
    rerender: (data: Data) => act(() => given.set(data)),
    sent: () =>
      client.calls
        .filter((call) => call.name === "comments.send")
        .map((call) => call.input),
    called: (name: string) =>
      client.calls
        .filter((call) => call.name === name)
        .map((call) => call.input),
  };
};

export const listOpened = (container: HTMLElement): HTMLElement => {
  fireEvent.click(
    within(
      container.querySelector<HTMLElement>("[data-comment-bar]")!,
    ).getByRole("button", { name: /^Comments/ }),
  );
  return container.querySelector<HTMLElement>("[data-comment-panel]")!;
};
