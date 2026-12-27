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
        <span
          data-sprite=""
          ref={(node) => {
            if (node)
              node.getBoundingClientRect = () =>
                new DOMRect(730, 608, 52.5, 56);
          }}
        />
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

test("the sprout stretches from the rider's head, then returns to the same sprite", async () => {
  const { view, played, events, finish } = arrival("rappel");
  const vine = view.container.querySelector("[data-rider] [data-vine]");
  const leaves = vine!.querySelector("[data-sprout]");
  expect(
    leaves!.querySelector("[data-sprite]")?.getAttribute("data-sprite"),
  ).toBe("role-1");
  const stem = vine!.querySelector("[data-stem]");
  const drop = played.find((one) => one.element === stem)!;
  expect(drop.duration).toBe(900);
  const longAt = (frame: Keyframe) =>
    parseFloat(String(frame.transform).split("(")[1]!);
  expect(longAt(drop.frames[0]!)).toBeLessThan(0.1);
  expect(drop.frames.at(-1)!.transform).toBe("scaleY(1)");
  expect(parseFloat((vine as HTMLElement).style.height)).toBeGreaterThan(26);
  expect(vine!.querySelectorAll("[data-shoots] image").length).toBe(2);
  expect(events).toEqual([]);
  await finish();
  const reel = played.find(
    (one) => one.element === stem && one.duration === 280,
  )!;
  expect(reel.frames[0]!.transform).toBe(drop.frames.at(-1)!.transform);
  expect(reel.frames.at(-1)!.transform).toBe(drop.frames[0]!.transform);
  const opening = played.find(
    (one) => one.element === leaves && one.duration === reel.duration,
  )!;
  expect(opening.frames[0]!.opacity).toBe(0);
  expect(opening.frames.at(-1)!.opacity).toBe(1);
  const touchdown = played.find(
    (one) =>
      one.element.hasAttribute("data-rider") &&
      one.frames.some(({ scale }) => scale !== undefined),
  )!;
  expect(touchdown.frames[0]!.scale).toBe("1 1");
  expect(touchdown.frames.some(({ scale }) => scale !== "1 1")).toBe(true);
  expect(touchdown.frames.at(-1)!.scale).toBe("1 1");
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
    const final = String(peek.frames.at(-1)!.transform);
    const forkTop = parseFloat(final.split(", ")[1]!);
    const scale = parseFloat(final.split("scale(")[1]!);
    expect(forkTop).toBeGreaterThanOrEqual(100);
    expect(forkTop + 60 * scale * (254 / 704)).toBeCloseTo(100 + headroom);
    const layers = played.find(
      (motion) =>
        motion.element === peek.element && motion.frames[0]?.visibility,
    )!;
    expect(layers.frames.at(-1)).toMatchObject({
      visibility: "visible",
      zIndex: 0,
    });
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
