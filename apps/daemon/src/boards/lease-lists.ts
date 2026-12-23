import {
  bindsSource,
  RESOURCES_REGION,
  settled,
  type BoundRegion,
  type GardenBoard,
  type Json,
  type Region,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";
import { keptBoards } from "./index";

export const LEASE_LISTS_TURNED = partKey(["upgrades", "lease-lists"]);

const LISTS: Readonly<Record<string, string>> = {
  "databases.leases": "Databases",
  "browsers.leases": "Browsers",
  "servers.leases": "Servers",
};

const isLeaseList = (region: Region): region is BoundRegion =>
  bindsSource(region) && Object.hasOwn(LISTS, region.source.name);

const turned = (region: BoundRegion): Region => ({
  ...RESOURCES_REGION,
  id: region.id,
  title:
    region.title === LISTS[region.source.name]
      ? RESOURCES_REGION.title
      : region.title,
});

export const withResources = (board: GardenBoard): GardenBoard | null => {
  const { regions } = board.template;
  const first = regions.findIndex(isLeaseList);
  if (first === -1) return null;
  const shown = regions.some(
    (one) => one.component === RESOURCES_REGION.component,
  );
  const next = regions.flatMap((region, at) => {
    if (!isLeaseList(region)) return [region];
    return at === first && !shown ? [turned(region)] : [];
  });
  return settled(board, { ...board.template, regions: next }, board.proposals);
};

export const turnLeaseLists = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(LEASE_LISTS_TURNED) !== null) return;
  await writer.commit((doc) => {
    const boards = keptBoards(doc).flatMap(([key, board]) => {
      const next = withResources(board);
      return next === null ? [] : [[key, next as unknown as Json] as const];
    });
    return new Map<PartKey, Json>([...boards, [LEASE_LISTS_TURNED, true]]);
  });
};
