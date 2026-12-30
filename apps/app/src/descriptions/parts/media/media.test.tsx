import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import { answersOf } from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import type { Act, Data } from "../../../../../../packages/view/src/index";
import {
  drawnWith,
  portsFor,
  pressPort,
  windowOn,
} from "../../../../test-support/descriptions/ports";
import {
  MOSS_GARDEN,
  WREN,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";
import { fakeVisibility } from "../../../../test-support/visibility";
import { GARDEN_IN_VIEW } from "../../live";

afterEach(cleanup);

const FRAME = `media-${"a".repeat(64)}.png`;
const CLIP = `media-${"b".repeat(64)}.mp4`;
const BOARD = `root = Stack("stack", [Media("${FRAME}", "Week view"), Media("${CLIP}", "Picking a week")])`;

const draw = (
  text: string,
  read: Required<Script>["boards.media"],
  data: Data = fixture(),
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: { "boards.media": read },
    stream: [],
  });
  const acts: Act[] = [];
  const ports = portsFor(
    { data, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW },
    pressPort({ sent: (one) => void acts.push(one), answers: client.call }),
    () => {},
  );
  const visibility = fakeVisibility();
  const window = { ...windowOn(client.call, []), visibility };
  const given = { ...ports, window };
  const view = drawnWith(text, given);
  return {
    view,
    acts,
    visibility,
    redraw: (next: string) => view.redraw(next, given),
  };
};

const inHalves = ({ at }: { readonly at: number }) =>
  answered({ data: at === 0 ? "YWJj" : "ZGVm", total: 6 });

const play = (view: ReturnType<typeof draw>["view"]): void =>
  void fireEvent.click(
    view.getByRole("button", { name: "Play Picking a week" }),
  );

describe("a Media", () => {
  test("reads a video only once the person presses play, then plays it in place with its own controls", async () => {
    const reads: string[] = [];
    const { view, acts } = draw(BOARD, (asked) => {
      reads.push(`${asked.tendy}/${asked.media}/${asked.at}`);
      return inHalves(asked);
    });
    await waitFor(() => view.getByAltText("Week view"));
    expect(reads.sort()).toEqual(
      [0, 3].map((at) => `${MOSS_GARDEN}/${FRAME}/${at}`),
    );
    play(view);
    const video = await waitFor(() => view.getByLabelText("Picking a week"));
    expect([
      video.tagName,
      video.hasAttribute("controls"),
      video.hasAttribute("playsinline"),
      video.hasAttribute("autoplay"),
      video.getAttribute("src")?.startsWith("blob:"),
      view.getAllByText("Picking a week").length,
    ]).toEqual(["VIDEO", true, true, true, true, 1]);
    expect(document.activeElement).toBe(video);
    expect(reads.sort()).toEqual(
      [FRAME, CLIP].flatMap((one) =>
        [0, 3].map((at) => `${MOSS_GARDEN}/${one}/${at}`),
      ),
    );
    fireEvent.keyDown(video, { key: "A" });
    expect(acts).toEqual([]);
  });

  test("leaves the focus where the person moved it while a video loaded", async () => {
    const { view } = draw(BOARD, inHalves);
    const box = document.body.appendChild(document.createElement("textarea"));
    play(view);
    box.focus();
    await waitFor(() => view.getByLabelText("Picking a week"));
    expect(document.activeElement).toBe(box);
    box.remove();
  });

  test("opens an image whole and closes it on Escape", async () => {
    const { view } = draw(BOARD, inHalves);
    fireEvent.click(
      await waitFor(() => view.getByRole("button", { name: /Week view/ })),
    );
    const whole = view.getByRole("dialog", { name: "Week view" });
    expect(within(whole).getByAltText("Week view")).toBeTruthy();
    fireEvent.keyDown(whole, { key: "Escape" });
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  });

  test("that is an image is read only once it comes into view, and stays once it has", async () => {
    let reads = 0;
    const { view, visibility, redraw } = draw(
      'root = Stack("stack", [Title("Preview")])',
      (asked) => {
        reads += 1;
        return inHalves(asked);
      },
    );
    act(() => visibility.hideBoxes());
    redraw(BOARD);
    expect([reads, view.getAllByRole("status").length]).toEqual([0, 1]);
    act(() => visibility.showBoxes());
    const image = await waitFor(() => view.getByAltText("Week view"));
    act(() => visibility.hideBoxes());
    expect(view.getByAltText("Week view")).toBe(image);
  });

  test("that cannot be read, stops short or does not play says so and tries again on a press", async () => {
    let linked = false;
    const { view } = draw(BOARD, (asked) => {
      if (asked.media === CLIP) return answered({ data: "", total: 4 });
      return linked
        ? inHalves(asked)
        : failed(503, "unreachable", "devbox is out of reach.");
    });
    play(view);
    await waitFor(() => expect(view.getAllByRole("alert")).toHaveLength(2));
    expect(view.getByText("devbox is out of reach.")).toBeTruthy();
    linked = true;
    fireEvent.click(view.getAllByRole("button", { name: "Try again" })[0]!);
    const image = await waitFor(() => view.getByAltText("Week view"));
    fireEvent.error(image);
    expect(view.getByText("This image could not be shown.")).toBeTruthy();
  });

  test("on a question is read from the Tendy that asked, and the question still takes its keys once it has played", async () => {
    const first = wrenHelpsMoss(fixture());
    const data: Data = {
      ...first,
      asks: first.asks.map((ask) => ({
        ...ask,
        wants: {
          ...answersOf(ask.wants)!,
          argument: {
            kind: "visual",
            statements: `Media("${CLIP}", "Picking a week")`,
          },
        },
      })),
    };
    const from = new Set<string>();
    const { view, acts } = draw(
      'root = Stack("stack", [Decision("ask-cap", [])])',
      (asked) => {
        from.add(asked.tendy);
        return inHalves(asked);
      },
      data,
    );
    play(view);
    view.container
      .querySelector<HTMLElement>("[data-question]")!
      .parentElement!.closest<HTMLElement>("[tabindex]")!
      .focus();
    const video = await waitFor(() => view.getByLabelText("Picking a week"));
    expect(document.activeElement).toBe(video);
    expect([...from]).toEqual([WREN]);
    fireEvent.keyDown(video, { key: " " });
    fireEvent.keyDown(video, { key: "ArrowRight" });
    expect(acts).toEqual([]);
    const picked = () =>
      view
        .getAllByRole("radio")
        .map((one) => one.getAttribute("aria-checked") === "true");
    expect(picked()).not.toContain(true);
    fireEvent.keyDown(video, { key: "b" });
    expect(picked().slice(0, 2)).toEqual([false, true]);
    const choice = document.activeElement!;
    fireEvent.keyDown(video, { key: "Enter" });
    expect(acts).toEqual([]);
    fireEvent.keyDown(choice, { key: "Enter" });
    expect(acts).toMatchObject([{ kind: "answer" }]);
  });
});
