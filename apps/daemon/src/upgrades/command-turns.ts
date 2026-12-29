import {
  bindsSource,
  isRecord,
  type Json,
  type Region,
} from "../../../../packages/protocol/src/index";
import { keptBoards } from "../boards/index";
import { directKeysUnder, type PartKey, type Writer } from "../state/index";

export const moveCommandTurns = async (writer: Writer): Promise<void> => {
  await writer.commit((doc) => {
    const changes = new Map<PartKey, Json>();
    for (const key of directKeysUnder(doc, "finishing/")) {
      const part = doc.part(key);
      if (!isRecord(part) || !Array.isArray(part.promised)) continue;
      let changed = false;
      const promised = part.promised.map((one: Json) => {
        if (!isRecord(one) || one.toolkit !== "commands" || one.key !== "turn")
          return one;
        changed = true;
        return { ...one, toolkit: "resources" };
      });
      if (changed) changes.set(key, { ...part, promised });
    }
    for (const [key, board] of keptBoards(doc)) {
      let changed = false;
      const moved = (region: Region): Region => {
        if (!bindsSource(region) || region.source.name !== "commands.leases")
          return region;
        changed = true;
        return {
          ...region,
          source: { ...region.source, name: "resources.commands" },
        };
      };
      const regions = board.template.regions.map(moved);
      const proposals = board.proposals.map(({ edit, ...proposal }) => ({
        ...proposal,
        edit:
          edit.kind === "add" ? { ...edit, region: moved(edit.region) } : edit,
      }));
      if (changed)
        changes.set(key, {
          ...board,
          template: { ...board.template, regions },
          proposals,
        });
    }
    return changes;
  });
};
