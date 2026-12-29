import {
  isRecord,
  placeWordsOf,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import { noticed, type Noticing } from "../upgrades/notice";

// Earlier toolkit leases belong to the machine where they were created.
// Never send their credentials, paths or commands, or adopt their processes.
const NOTIFIED = partKey(["upgrades", "legacy-lease-notice"]);
const mayRemain = (lease: unknown) => {
  if (!isRecord(lease) || !isRecord(lease.state)) return false;
  const { state } = lease;
  return (
    state.kind === "ready" ||
    state.kind === "stopped" ||
    state.kind === "leaving" ||
    (state.kind === "asked" && state.building === true) ||
    isRecord(lease.built) ||
    typeof lease.envFile === "string"
  );
};

export const warnLegacyLeases = (
  noticing: Noticing,
  machine: string,
): Promise<void> =>
  noticed(noticing, NOTIFIED, async () => {
    const doc = noticing.writer.doc();
    const pools = ["browsers", "databases", "servers"].filter((pool) => {
      const leases = doc.part(partKey(["tools", pool, "leases"]));
      return isRecord(leases) && Object.values(leases).some(mayRemain);
    });
    return pools.length === 0
      ? null
      : `An earlier version of Tend recorded resources on ${placeWordsOf(machine)} (${pools.join(", ")}). Leasehold cannot manage them. Tell the person to check that machine and back up any data they need before releasing resources with the earlier version. Leave cleanup to the person.`;
  });
