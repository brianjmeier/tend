import {
  memoryKeep,
  type Keep,
  type KeptRead,
} from "../../../packages/client/src/pairing";
import type { Ids } from "../../../packages/world/src/index";
import {
  keptOnPhone,
  savedOn,
  type KeptOnPhone,
  type KeptPorts,
  type PageStorage,
} from "../src/phone/kept";
import { storageKeeps } from "../src/descriptions/starts";
import { memoryLast, type LastSeen } from "../src/phone/last-seen";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { memorySends } from "./files";

export const memoryStorage = (
  first: Readonly<Record<string, string>>,
): PageStorage & { readonly held: ReadonlyMap<string, string> } => {
  const held = new Map(Object.entries(first));
  return {
    held,
    get length() {
      return held.size;
    },
    key: (at) => [...held.keys()][at] ?? null,
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, text) => void held.set(key, text),
    removeItem: (key) => void held.delete(key),
  };
};

/** Names no two of which are the same, also over a restart. */
const placeIds = (): Ids => {
  let minted = 0;
  return { mint: () => `place-${(minted += 1)}` };
};

/** The storage of one phone, which outlives the app. */
export const phoneStorage = (
  record: Keep,
  first: Readonly<Record<string, string>>,
) => {
  const local = memoryStorage(first);
  const sends = memorySends();
  const clock = manualClock(FAKE_START);
  const ports: KeptPorts = {
    record,
    local,
    session: memoryStorage({}),
    swept: async (goes) => sends.sweep(goes),
    last: () => memoryLast(null),
    sends: sends.page,
    notes: () => storageKeeps(local),
    ids: placeIds(),
    timers: clock,
    said: () => {},
  };
  return { ports, clock, held: local.held, files: sends.files };
};

export const keptInMemory = (
  record: Keep = memoryKeep(),
  last: LastSeen = memoryLast(null),
): KeptOnPhone => {
  const { ports } = phoneStorage(record, {});
  return keptOnPhone(ports, savedOn(record, ports.local), last);
};

export const pairingOn = (record: Keep): KeptRead => {
  const saved = savedOn(record, memoryStorage({}));
  if (saved.kind === "paired") return { kind: "kept", pairing: saved.pairing };
  return saved.kind === "spoiled" ? { kind: "spoiled" } : { kind: "none" };
};
