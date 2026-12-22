import {
  RegionId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";

export const PLAN = {
  kind: "region",
  region: RegionId.spelled("plan"),
} as const;

export const placedOn = (
  data: Data,
  tendy: TendyId,
  x: number,
  y: number,
): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === tendy
      ? { ...one, board: { ...one.board, places: [{ card: PLAN, x, y }] } }
      : one,
  ),
});
