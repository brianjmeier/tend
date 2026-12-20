import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { createRef, type CSSProperties } from "react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import type { Arriving } from "../../arriving";
import { TendyArrival } from "./rappelling";

const animate = Element.prototype.animate;

afterEach(() => {
  cleanup();
  Element.prototype.animate = animate;
});

const arrival = (kind: Arriving["kind"], headroom = 16) => {
  const bubble = createRef<HTMLDivElement>();
  const veil = createRef<HTMLSpanElement>();
  const finished = Promise.withResolvers<Animation>();
  const played: {
    element: Element;
    frames: Keyframe[];
    duration: unknown;
    cancelled: boolean;
  }[] = [];
  Element.prototype.animate = function (frames, timing) {
    const motion = {
      element: this,
      frames: Array.isArray(frames) ? frames : [],
      duration: typeof timing === "number" ? timing : timing?.duration,
      cancelled: false,
    };
    played.push(motion);
    return {
      finished: finished.promise,
      cancel: () => {
        motion.cancelled = true;
      },
    } as Animation;
  };
  const events: string[] = [];
  const from = {
    card: new DOMRect(20, 320, 400, 75),
    peek: new DOMRect(300, 270, 100, 60),
  };
  const arriving = {
    kind,
    tendy: TendyId.spelled("t-moss"),
    from,
    landed: () => events.push("landed"),
  };
  const view = render(
    <>
      <span
        ref={(node) => {
          veil.current = node;
          if (node)
            node.getBoundingClientRect = () => new DOMRect(0, 100, 800, 600);
        }}
      />
      <div
        ref={(node) => {
          bubble.current = node;
          if (node)
            node.getBoundingClientRect = () =>
              new DOMRect(380, 100 + headroom, 400, 500 - headroom);
        }}
        data-bubble=""
        style={{ "--duration-arrival": "180ms" } as CSSProperties}
      />
      <button
        type="button"
        style={
          {
            "--duration-rise": "340ms",
            "--duration-rappel": "900ms",
            "--duration-reel": "280ms",
          } as CSSProperties
        }
      >
        <span data-sprite="" />
        <TendyArrival
          palette="role-1"
          arriving={arriving}
          bubble={bubble}
          veil={veil}
          onDown={() => events.push("down")}
        />
      </button>
    </>,
  );
  return {
    view,
    played,
    events,
    finish: () => act(async () => finished.resolve({} as Animation)),
  };
};

test("the first entrance starts on mount and lands after the vine reels in", async () => {
  const { view, played, events, finish } = arrival("rappel");
  const vine = view.container.querySelector("[data-vine]");
  expect(
    played.some((one) => one.element === vine && one.duration === 900),
  ).toBe(true);
  expect(events).toEqual([]);
  await finish();
  expect(events).toEqual(["down", "landed"]);
});

test.each([16, 120])(
  "with %i px above the chat the whole peek clears the board edge, then the chat returns to its exact bounds",
  (headroom) => {
    const { played } = arrival("rappel", headroom);
    const peek = played.find(
      (motion) =>
        motion.element.hasAttribute("data-peek") && motion.frames[1]?.transform,
    )!;
    const bubble = played.find((motion) =>
      motion.element.hasAttribute("data-bubble"),
    )!;
    const top = parseFloat(String(peek.frames[1]!.transform).split(", ")[1]!);
    const offset = parseFloat(
      String(bubble.frames[1]!.translate).split(" ")[1]!,
    );
    expect(top).toBeGreaterThanOrEqual(106);
    expect(top + 60 * 0.84).toBeCloseTo(100 + headroom + offset);
    expect(offset > 0).toBe(headroom === 16);
    expect(bubble.frames.at(-1)!.translate).toBe("0 0");
    expect(bubble.duration).toBe(peek.duration);
  },
);

test("a repeat shows the bubble and sprite together without mounting a vine or a second Tendy", async () => {
  const { view, played, events, finish } = arrival("brief");
  expect(view.container.querySelector("[data-vine], [data-rider]")).toBeNull();
  expect(
    played
      .filter((one) => one.element.matches("[data-sprite], [data-bubble]"))
      .map((one) => one.duration),
  ).toEqual([180, 180]);
  await finish();
  expect(events).toEqual(["landed"]);
});

test("leaving during the short entrance cancels its animations and never clears the next arrival", async () => {
  const { view, played, events, finish } = arrival("brief");
  view.unmount();
  await finish();
  expect(played.every((one) => one.cancelled)).toBe(true);
  expect(events).toEqual([]);
});
