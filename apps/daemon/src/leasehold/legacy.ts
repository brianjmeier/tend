import {
  isRecord,
  placeWordsOf,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Pulse } from "../serve/pulse";
import type { Writer } from "../state/index";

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

export async function warnLegacyLeases(
  writer: Writer,
  machine: string,
  home: () => TendyId | null,
  tell: (id: TendyId, words: string) => Promise<void>,
  changes: Pulse,
  signal: AbortSignal,
) {
  const doc = writer.doc();
  if (doc.part(NOTIFIED) !== null) return;
  const pools = ["browsers", "databases", "servers"].filter((pool) => {
    const leases = doc.part(partKey(["tools", pool, "leases"]));
    return isRecord(leases) && Object.values(leases).some(mayRemain);
  });
  if (!pools.length) return;
  while (!signal.aborted) {
    const recipient = home();
    if (recipient !== null) {
      await tell(
        recipient,
        `An earlier version of Tend recorded resources on ${placeWordsOf(machine)} (${pools.join(", ")}). Leasehold cannot manage them. Tell the person to check that machine and back up any data they need before releasing resources with the earlier version. Leave cleanup to the person.`,
      );
      await writer.commit(() => new Map([[NOTIFIED, true]]));
      return;
    }
    await changes.after(changes.sequence(), signal);
  }
}
