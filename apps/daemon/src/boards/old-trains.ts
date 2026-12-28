import {
  bindsSource,
  settled,
  type GardenBoard,
  type Json,
  type Region,
} from "../../../../packages/protocol/src/index";
import type { PartKey, Writer } from "../state/index";
import { keptBoards } from "./index";

// Versions before 0.1.0 drew a garden's merge train. The pr toolkit carries over what was on one, in toolkits/pr/old-trains.ts, and this goes with that file.
const TRAIN = "pr.train";

const isTrain = (region: Region): boolean =>
  bindsSource(region)
    ? region.source.name === TRAIN
    : region.component === TRAIN;

/** The board without its merge train, drawn or proposed, or null where it has none. */
export const withoutTrain = (board: GardenBoard): GardenBoard | null => {
  const regions = board.template.regions.filter((one) => !isTrain(one));
  const proposals = board.proposals.filter(
    ({ edit }) => edit.kind !== "add" || !isTrain(edit.region),
  );
  return regions.length === board.template.regions.length &&
    proposals.length === board.proposals.length
    ? null
    : settled(board, { ...board.template, regions }, proposals);
};

export const forgetTrains = async (writer: Writer): Promise<void> => {
  const left = keptBoards(writer.doc()).flatMap(
    ([key, board]): (readonly [PartKey, Json])[] => {
      const next = withoutTrain(board);
      return next === null ? [] : [[key, next as unknown as Json]];
    },
  );
  if (left.length > 0) await writer.commit(() => new Map(left));
};
