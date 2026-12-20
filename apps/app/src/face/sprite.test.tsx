import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import type { Pose } from "../../../../packages/view/src/index";

import { POSE_SHEET, Sprite } from "./sprite";
import { POSES } from "./sprite-poses";

afterEach(cleanup);

const POSE_NAMES = Object.keys(POSES) as readonly Pose[];

const cell = (holder: Element): HTMLElement =>
  holder.querySelector("[data-sprite] > span") as HTMLElement;

const keyframes = (pose: Pose): readonly string[] => {
  const body = POSE_SHEET.split("\n").find((line) =>
    line.startsWith(`@keyframes tendy-${pose} `),
  )!;
  return [
    ...body.matchAll(/([\d.]+)% \{ background-position: ([^;]+); \}/g),
  ].map((step) => `${step[1]} ${step[2]}`);
};

describe("a Tendy's sprite", () => {
  test("held still, it shows its pose's resting frame from its role's sheet and plays nothing", () => {
    const { container } = render(
      <Sprite palette="role-1" size="mini" pose="presenting" ahead={null} />,
    );
    const sprite = container.querySelector("[data-sprite]") as HTMLElement;

    expect(sprite.getAttribute("data-pose")).toBe("presenting");
    expect(sprite.style.width).toBe("30px");
    expect(sprite.style.height).toBe("32px");
    expect(cell(container).style.backgroundImage).toContain(
      "tendy-sage-dense.webp",
    );
    expect(cell(container).style.backgroundPosition).toBe("-120px -1152px");
    expect(cell(container).hasAttribute("data-plays")).toBe(false);
  });

  test("a Tendy whose role is not listed is drawn greyed and faded, the kit's disabled look, from no sheet of Home's", () => {
    const { container } = render(
      <Sprite palette="unlisted" size="mini" pose="quiet" ahead={null} />,
    );
    expect([
      cell(container)
        .className.split(" ")
        .filter((one) => one === "grayscale" || one === "opacity-40"),
      cell(container).style.backgroundImage.includes("tendy-blue-dense.webp"),
    ]).toEqual([["grayscale", "opacity-40"], false]);
  });

  test("playing, it names the pose it plays and starts as far into the cycle as it is told, so a row of Tendies does not move as one", () => {
    const { container } = render(
      <Sprite palette="home" size="mark" pose="working" ahead={740} />,
    );

    expect(cell(container).getAttribute("data-plays")).toBe("working");
    expect(cell(container).style.animationDelay).toBe("-740ms");
    expect(cell(container).style.backgroundPosition).toBe("0px -576px");
  });

  test("the sheet steps every pose through each of its frames in order, for exactly the pose's cycle", () => {
    for (const pose of POSE_NAMES) {
      const { cells, durationsMs, playback } = POSES[pose];
      const cycle = durationsMs.reduce(
        (total, duration) => total + duration,
        0,
      );
      const steps = keyframes(pose);
      const starts = steps.map((step) => Number(step.split(" ")[0]));

      expect(steps.length).toBe(cells.length + (playback === "once" ? 1 : 0));
      expect(starts).toEqual([...starts].sort((left, right) => left - right));
      expect(starts[1]!).toBeCloseTo((durationsMs[0]! / cycle) * 100, 3);
      expect(POSE_SHEET).toContain(
        `[data-plays="${pose}"] { animation: tendy-${pose} ${cycle}ms step-end ${playback === "once" ? "1 forwards" : "infinite"}; }`,
      );
    }
  });

  test("Quiet, Attentive and Working loop; Presenting plays once and holds its last frame; reduced motion plays none", () => {
    expect(
      POSE_NAMES.filter((pose) => POSES[pose].playback === "loop"),
    ).toEqual(["quiet", "attentive", "working"]);
    expect(keyframes("presenting").at(-1)).toBe("100 -120px -1152px");
    expect(POSE_SHEET).toContain(
      "@media (prefers-reduced-motion: reduce) { [data-plays] { animation: none; } }",
    );
  });
});
