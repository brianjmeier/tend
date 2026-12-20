import "../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createLibrary, Renderer } from "@openuidev/react-lang";

import { Do, KIT_ROOT } from "../../../../../packages/kit/src/index";
import { Badge } from "../../../../../packages/kit/src/parts/badge/badge";
import { manualClock } from "../../../../../packages/world/src/fake";
import { TimersContext } from "../../kit/timers";
import { keyedAfter, troublesOf, TroublesIn } from "../could-not-draw";
import { KIT_DRAWN } from "../drawn";
import { drawn, drawnFrame, DrawnFrom } from "./drawing";
import { PressesIn } from "../presses";
import { CanvasSeatContext } from "../selection";
import {
  pressPort,
  UNSCRIPTED,
} from "../../../test-support/descriptions/ports";
import { seatWith } from "../../../test-support/descriptions/seat";
import type { Act } from "../acts";
import { OnTheMac, renderOnTheMac } from "../../../test-support/reach";

afterEach(cleanup);

const lines = (...said: readonly string[]): string => said.join("\n");

const brokenBadge = () => {
  const seen = { tries: 0, broken: true };
  const Broken = drawn(Badge, ({ props }) => {
    seen.tries += 1;
    if (seen.broken) throw new Error("the badge broke");
    return <span>{props.words}</span>;
  });
  const library = createLibrary({
    root: KIT_ROOT,
    components: [
      ...Object.values(KIT_DRAWN.tend.components).filter(
        (one) => one.name !== Badge.name,
      ),
      Broken,
    ],
    actions: [Do],
  });
  const clock = manualClock(0);
  const said: string[] = [];
  const troubles = troublesOf((line) => said.push(line));
  const caught: string[] = [];
  const drawnAt = (text: string, state: Readonly<Record<string, unknown>>) => (
    <OnTheMac>
      <TimersContext.Provider value={clock}>
        <TroublesIn value={troubles}>
          <DrawnFrom.Provider value={0}>
            <Renderer
              response={text}
              library={library}
              isStreaming={false}
              publishObservability={false}
              initialState={state}
              onError={(errors) =>
                caught.push(
                  ...errors
                    .filter((error) => error.source !== "parser")
                    .map((error) => error.message),
                )
              }
            />
          </DrawnFrom.Provider>
        </TroublesIn>
      </TimersContext.Provider>
    </OnTheMac>
  );
  return { seen, clock, said, caught, drawnAt };
};

const ONE =
  'root = Stack("stack", [Badge("Going", "good"), Text("After the badge")])';

const alertsIn = (container: HTMLElement): readonly string[] =>
  [...container.querySelectorAll('[role="alert"]')].map(
    (alert) => alert.textContent ?? "",
  );

test("a kit part that throws on every render is not drawn again when the library's store changes ten times, which made the library's own boundary reset and draw it each round", () => {
  const { seen, caught, drawnAt } = brokenBadge();
  const text = lines(
    '$words = "one"',
    'root = Stack("stack", [Badge("Going", "good"), Text($words)])',
  );
  const view = render(drawnAt(text, { $words: "one" }));
  const first = seen.tries;
  Array.from({ length: 10 }, (_, at) => `word ${at}`).forEach((words) =>
    view.rerender(drawnAt(text, { $words: words })),
  );

  expect([seen.tries, view.getByText("word 9") !== null, caught]).toEqual([
    first,
    true,
    [],
  ]);
});

test("a part that failed while what it reads was missing draws by itself on the first wait once it can, without a press", () => {
  const { seen, clock, drawnAt } = brokenBadge();
  const view = render(drawnAt(ONE, {}));
  seen.broken = false;
  act(() => clock.advance(999));
  const before = alertsIn(view.container);
  act(() => clock.advance(1));

  expect([
    before,
    alertsIn(view.container),
    view.getByText("Going") !== null,
  ]).toEqual([["Badge could not draw: the badge broke"], [], true]);
});

test("a part that always fails is tried again after 1, 2, 4, 8, 16 and then every 30 seconds, and never sooner", () => {
  const { seen, clock, drawnAt } = brokenBadge();
  render(drawnAt(ONE, {}));
  const waits = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
  const kept = waits.map((wait) => {
    const at = seen.tries;
    act(() => clock.advance(wait - 1));
    const early = seen.tries;
    act(() => clock.advance(1));
    return [early === at, seen.tries > early];
  });

  expect(kept).toEqual(waits.map(() => [true, true]));
});

test("under StrictMode, whose simulated unmount stops the wait, a part that failed while what it reads was missing still draws by itself on the first wait", () => {
  const { seen, clock, drawnAt } = brokenBadge();
  const view = render(<StrictMode>{drawnAt(ONE, {})}</StrictMode>);
  seen.broken = false;
  act(() => clock.advance(1_000));

  expect([alertsIn(view.container), view.getByText("Going") !== null]).toEqual([
    [],
    true,
  ]);
});

test("Try again on the line tries the part at once, and the next try by itself still waits", () => {
  const { seen, clock, drawnAt } = brokenBadge();
  const view = render(drawnAt(ONE, {}));
  const before = seen.tries;
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  const pressed = seen.tries;
  act(() => clock.advance(999));

  expect([pressed > before, seen.tries]).toEqual([true, pressed]);
});

test("ten of one part failing the same way say it once, with their count, and each of the others keeps a small mark whose title is that line", () => {
  const { drawnAt } = brokenBadge();
  const many = `root = Stack("stack", [${Array.from({ length: 10 }, (_, at) => `Badge("Going ${at}", "good")`).join(", ")}])`;
  const view = render(drawnAt(many, {}));
  const line = "Badge could not draw in 10 places: the badge broke";

  expect([
    alertsIn(view.container),
    [...view.container.querySelectorAll("[data-could-not-draw-mark]")].map(
      (mark) => mark.getAttribute("title"),
    ),
  ]).toEqual([[line], Array.from({ length: 9 }, () => line)]);
});

test("a failure is written once for each part and message, not on every try", () => {
  const { clock, said, drawnAt } = brokenBadge();
  render(
    drawnAt(
      'root = Stack("stack", [Badge("Going", "good"), Badge("Gone", "good")])',
      {},
    ),
  );
  act(() => clock.advance(1_000));
  act(() => clock.advance(2_000));

  expect(said).toEqual(["Badge could not draw: the badge broke"]);
});

test("what a part is given is compared by reference first, and by value only when the reference changes; a value that cannot be read keeps the last key", () => {
  const read = { times: 0 };
  const given = { toJSON: () => (read.times += 1) };
  const first = keyedAfter(null, [given]);
  const again = keyedAfter(first, [given]);
  const unreadable = keyedAfter(again, [{ big: 1n }]);

  expect([
    read.times,
    again.key === first.key,
    unreadable.key === first.key,
  ]).toEqual([1, true, true]);
});

test("when the window's frame cannot draw, its line names the window inside the window's padding, and keeps Try again beside a Home press that opens Home", () => {
  const Frame = drawnFrame(Badge, () => {
    throw new Error("the frame broke");
  });
  const library = createLibrary({
    root: KIT_ROOT,
    components: [
      ...Object.values(KIT_DRAWN.tend.components).filter(
        (one) => one.name !== Badge.name,
      ),
      Frame,
    ],
    actions: [Do],
  });
  const acts: Act[] = [];
  const view = renderOnTheMac(
    <TimersContext.Provider value={manualClock(0)}>
      <PressesIn
        presses={pressPort({
          sent: (act) => void acts.push(act),
          answers: UNSCRIPTED,
        })}
      >
        <DrawnFrom.Provider value={0}>
          <Renderer
            response={ONE}
            library={library}
            isStreaming={false}
            publishObservability={false}
            initialState={{}}
            onError={() => {}}
          />
        </DrawnFrom.Provider>
      </PressesIn>
    </TimersContext.Provider>,
  );
  const padded = view.container.querySelector("[data-could-not-draw-window]");
  const presses = view.getAllByRole("button").map((press) => press.textContent);
  fireEvent.click(view.getByRole("button", { name: "Home" }));

  expect([
    alertsIn(view.container),
    padded?.contains(view.getByRole("alert")) ?? false,
    presses,
    acts,
  ]).toEqual([
    ["The window could not draw: the frame broke"],
    true,
    ["Try again", "Home"],
    [{ kind: "open", subject: { kind: "home" } }],
  ]);
});

test("a screen reader hears a failure once: the line is an alert on its first showing only, not on each failed try, and the small marks at the other places are hidden from it", () => {
  const { clock, drawnAt } = brokenBadge();
  const view = render(
    drawnAt(
      'root = Stack("stack", [Badge("Going", "good"), Badge("Gone", "good")])',
      {},
    ),
  );
  const first = alertsIn(view.container);
  act(() => clock.advance(1_000));
  const line = "Badge could not draw in 2 places: the badge broke";

  expect([
    first,
    alertsIn(view.container),
    view.getByText(line) !== null,
    [...view.container.querySelectorAll("[data-could-not-draw-mark]")].map(
      (mark) => [mark.getAttribute("aria-hidden"), mark.getAttribute("title")],
    ),
  ]).toEqual([[line], [], true, [["true", line]]]);
});

test("Try again is at least 40 px tall on touch wherever the line is drawn: the kit's touch height off the canvas, and on a canvas at half zoom its presses are drawn twice as tall so they show the same", () => {
  const { drawnAt } = brokenBadge();
  const seat = seatWith({
    layer: null,
    room: { width: 1200, height: 800 },
    scale: 0.5,
  });
  const off = render(drawnAt(ONE, {}));
  const offPress = off.getByRole("button", { name: "Try again" });
  const offScale = offPress
    .closest<HTMLElement>("[data-could-not-draw-presses]")
    ?.style.getPropertyValue("--unscale");
  cleanup();
  const on = render(
    <CanvasSeatContext.Provider value={seat}>
      {drawnAt(ONE, {})}
    </CanvasSeatContext.Provider>,
  );
  const presses = on
    .getByRole("button", { name: "Try again" })
    .closest<HTMLElement>("[data-could-not-draw-presses]");

  expect([
    offPress.className.split(" ").includes("touch:min-h-11"),
    offScale,
    presses?.style.getPropertyValue("--unscale"),
    presses?.className
      .split(" ")
      .includes("touch:[&>button]:min-h-[calc(44px*var(--unscale))]"),
  ]).toEqual([true, "1", "2", true]);
});
