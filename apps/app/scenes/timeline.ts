import type { Script } from "../../../packages/client/src/fake";
import type {
  LiveLine,
  TendyId,
  Thread,
} from "../../../packages/protocol/src/index";
import type { Data } from "../../../packages/view/src/index";
import type { Clock, Timers } from "../../../packages/world/src/index";
import { zoomWords } from "../src/descriptions/drawn";
import type { CLOSED as BUBBLE_CLOSED } from "../src/descriptions/drawn";
import { BOARD_BEHIND } from "../src/talks/held";
import type { Opening } from "../src/shell/tabs";

export type Stage = {
  readonly show: (data: Data) => void;
  readonly tell: (tendy: TendyId, line: LiveLine) => void;
  readonly press: (names: readonly string[]) => void;
  readonly bring: (
    note: string,
    first: readonly string[],
    where: "phone" | "everywhere",
  ) => void;
};

export type Kept = typeof BUBBLE_CLOSED;

export type Bubble = {
  readonly tendy: TendyId;
  readonly kept: Kept;
  readonly keptOnPhone: Kept;
};

export type Step = {
  readonly at: number;
  readonly play: (stage: Stage) => void;
};

const pressedFirst = (names: readonly string[]): Step => ({
  at: 0,
  play: (stage) => stage.press(names),
});

/** A phone opens on the talk, so there the board is one press further. */
export const openedFirst = (name: string): Step =>
  pressedFirst([name, BOARD_BEHIND]);

const zoomsTo = (percents: readonly number[]): readonly string[] =>
  percents.map((percent) => zoomWords("out", { kind: "to", percent }));

export const broughtIn = (
  note: string,
  zoomedTo: readonly number[],
  at: number,
): Step => ({
  at,
  play: (stage) => stage.bring(note, zoomsTo(zoomedTo), "phone"),
});

export const zoomedOutTo = (percents: readonly number[]): Step =>
  pressedFirst(zoomsTo(percents));

export type Scene = {
  readonly title: string;
  readonly opening: Opening;
  readonly bubbles: readonly Bubble[];
  readonly read: readonly Thread[];
  readonly first: Data;
  readonly heard: (tendy: TendyId) => LiveLine;
  readonly script: (stage: Stage, clock: Clock) => Script;
  readonly steps: readonly Step[];
};

export type Playing = { readonly hurried: () => void };

export const played = (
  steps: readonly Step[],
  stage: Stage,
  timers: Timers,
  still: boolean,
): Playing => {
  const left = new Map<Step, unknown>();
  const play = (step: Step): void => {
    left.delete(step);
    step.play(stage);
  };
  if (still) steps.forEach(play);
  else
    steps.forEach((step) =>
      left.set(
        step,
        timers.setTimeout(() => play(step), step.at),
      ),
    );
  return {
    hurried: () =>
      [...left.entries()].forEach(([step, handle]) => {
        timers.clearTimeout(handle);
        play(step);
      }),
  };
};
