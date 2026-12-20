import { expect, test } from "bun:test";

import type { Pose } from "../../../../packages/view/src/index";
import { POSES, SHEET } from "./sprite-poses";

type ManifestFrame = {
  readonly pose: string;
  readonly frame: number;
  readonly row: number;
  readonly column: number;
};

type Manifest = {
  readonly grid: {
    readonly columns: number;
    readonly rows: number;
    readonly frameWidth: number;
    readonly frameHeight: number;
  };
  readonly poses: Readonly<
    Record<
      string,
      {
        readonly frames: number;
        readonly durationsMs: readonly number[];
        readonly playback: string;
        readonly staticFrame: number;
      }
    >
  >;
  readonly framesmeta: Readonly<Record<string, readonly ManifestFrame[]>>;
};

const manifest: Manifest = await Bun.file(
  new URL("./poses.manifest.json", import.meta.url),
).json();

const POSE_NAMES = Object.keys(POSES) as readonly Pose[];

type Played = {
  readonly cells: readonly number[];
  readonly frames: number;
  readonly durationsMs: readonly number[];
  readonly playback: string;
  readonly still: number;
};

type Grid = {
  readonly columns: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
};

const manifestPose = (pose: Pose): Played => {
  const { frames, durationsMs, playback, staticFrame } = manifest.poses[pose]!;
  const cells = manifest.framesmeta
    .canonical!.filter((frame) => frame.pose === pose)
    .sort((left, right) => left.frame - right.frame)
    .map((frame) => frame.row * manifest.grid.columns + frame.column);
  return { cells, frames, durationsMs, playback, still: staticFrame };
};

const appPose = (pose: Pose): Played => {
  const { cells, durationsMs, playback, still } = POSES[pose];
  return { cells, frames: cells.length, durationsMs, playback, still };
};

test("the sheet the app plays has the grid of the sprite bundle, at a quarter of its cell size", () => {
  const sheet: Grid = SHEET;
  expect(sheet).toEqual({
    columns: manifest.grid.columns,
    rows: manifest.grid.rows,
    cellWidth: manifest.grid.frameWidth / 4,
    cellHeight: manifest.grid.frameHeight / 4,
  });
});

test("every pose the app plays steps through the bundle's cells, for the bundle's durations and playback, and rests on its still frame", () => {
  expect(POSE_NAMES.map(appPose)).toEqual(POSE_NAMES.map(manifestPose));
});
