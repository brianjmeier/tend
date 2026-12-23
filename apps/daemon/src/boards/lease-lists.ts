import {
  bindsSource,
  isRecord,
  RESOURCES_REGION,
  settled,
  type GardenBoard,
  type Json,
  type Region,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey, Writer } from "../state/index";
import { keptBoards } from "./index";

export const LEASE_LISTS_TURNED = partKey(["upgrades", "lease-lists"]);

const LISTS: readonly string[] = [
  "databases.leases",
  "browsers.leases",
  "servers.leases",
];

const isLeaseList = (region: Region): boolean =>
  bindsSource(region) && LISTS.includes(region.source.name);

// A garden's board draws this one only under its Details, so a card that stood in the open gives Resources its place.
const IN_DETAILS = "databases";

export const withResources = (board: GardenBoard): GardenBoard | null => {
  const { regions } = board.template;
  const lists = regions.filter(isLeaseList);
  const place = lists.find((one) => one.id !== IN_DETAILS) ?? lists[0];
  if (place === undefined) return null;
  const shown = regions.some(
    (one) => one.component === RESOURCES_REGION.component,
  );
  const next = regions.flatMap((region) => {
    if (!isLeaseList(region)) return [region];
    return region === place && !shown
      ? [{ ...RESOURCES_REGION, id: region.id }]
      : [];
  });
  return settled(board, { ...board.template, regions: next }, board.proposals);
};

// The marker holds each board as it was, by its key, so what this replaced can be put back.
export const turnLeaseLists = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(LEASE_LISTS_TURNED) !== null) return;
  await writer.commit((doc) => {
    const turned = keptBoards(doc).flatMap(([key, board]) => {
      const next = withResources(board);
      return next === null
        ? []
        : [{ key, was: doc.part(key)!, next: next as unknown as Json }];
    });
    return new Map<PartKey, Json>([
      ...turned.map(({ key, next }) => [key, next] as const),
      [
        LEASE_LISTS_TURNED,
        Object.fromEntries(turned.map(({ key, was }) => [key, was])),
      ],
    ]);
  });
};

export const withoutKeptBoards = (
  doc: Doc,
  gone: (garden: string) => boolean,
): readonly (readonly [PartKey, Json])[] => {
  const kept = doc.part(LEASE_LISTS_TURNED);
  if (!isRecord(kept)) return [];
  const boards = Object.entries(kept);
  const left = boards.filter(([key]) => !key.split("/").some(gone));
  return left.length === boards.length
    ? []
    : [[LEASE_LISTS_TURNED, Object.fromEntries(left) as Json]];
};
