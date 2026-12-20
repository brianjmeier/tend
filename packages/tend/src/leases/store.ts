import {
  isRecord,
  type Answer,
  type Decoder,
  type Json,
} from "../../../protocol/src/index";
import type { Tend } from "../tend";
import type { Waits } from "./lease";

const LEASES = "leases";

export type PoolCommand =
  | {
      name: "lease";
      owner: string;
      fields: Record<string, Json>;
      wanted: string;
      workdir: string;
    }
  | { name: "release"; owner: string }
  | {
      name: "keep";
      owner: string;
      kept: boolean;
      touch?: boolean;
      idle?: number;
    }
  | { name: "using"; owner: string; idle: number; touch?: boolean };

export type Changed<T> =
  { readonly kind: "written"; readonly value: T } | { readonly kind: "closed" };

// Drivers own their record codecs. The built-ins talk to a supervised MCP
// worker. The general SDK still supports custom toolkits with a local store.
export function leaseStore<Records>(
  decode: (kept: Json | null) => Records,
  encode: (records: Records) => Json,
) {
  // The previous toolkit store is a one-time migration source. Refuse a
  // lossy decode: an unreadable lease must never become a free port.
  const legacy = (tend: Tend) => async () => {
    const old = await tend.store.get(LEASES);
    const value = encode(decode(old));
    if (
      !isRecord(value) ||
      (old !== null &&
        (!isRecord(old) ||
          Object.keys(old).some((k) => !Object.hasOwn(value, k))))
    )
      throw new Error(
        "Could not import all saved leases. The previous store is unchanged.",
      );
    return value as Record<string, Json>;
  };
  const snapshot = async (tend: Tend) => {
    const reply = await tend.store.pool!("held", {}, legacy(tend));
    if (!isRecord(reply.records) || typeof reply.revision !== "number")
      throw new Error("Leasehold returned an invalid snapshot");
    return { records: decode(reply.records as Json), revision: reply.revision };
  };
  const leasesIn = async (tend: Tend) =>
    tend.store.pool
      ? (await snapshot(tend)).records
      : decode(await tend.store.get(LEASES));

  // User-facing reads need only the caller's record. The worker reports
  // queue position from the very same snapshot as that record.
  async function forOwner(
    tend: Tend,
    owner: string | null,
    limit: number,
  ): Promise<{ records: Records; waits?: Waits | null }> {
    if (!tend.store.pool || !owner) return { records: await leasesIn(tend) };
    const reply = await tend.store.pool(
      "lease_wait",
      { owner, limit },
      legacy(tend),
    );
    if (reply.record === null) return { records: decode(null) };
    if (!isRecord(reply.record)) throw new Error("Missing Leasehold record");
    const records = decode({ [owner]: reply.record as Json });
    const waits = reply.waits;
    if (waits === null) return { records, waits: null };
    if (
      !isRecord(waits) ||
      !["running", "kept", "ahead", "most"].every(
        (key) => Number.isSafeInteger(waits[key]) && Number(waits[key]) >= 0,
      )
    )
      throw new Error("Invalid queue position");
    return { records, waits: waits as Waits };
  }

  async function change<T>(
    tend: Tend,
    step: (records: Records) => readonly [Records, T],
    operation?: PoolCommand,
  ): Promise<Changed<T>> {
    if (tend.store.pool) {
      // Only retry the pure transition. Browser starts, migrations and other
      // external effects are outside this compare-and-swap loop.
      for (let attempt = 0; attempt < 32; attempt++) {
        const { records, revision } = await snapshot(tend);
        const [next, value] = step(records);
        if (next === records) return { kind: "written", value };
        const { name, ...input } = operation ?? {
          name: "driver_publish" as const,
          records: encode(next),
        };
        const reply = await tend.store.pool(
          name,
          { ...input, revision },
          legacy(tend),
        );
        if (!reply.conflict) return { kind: "written", value };
      }
      throw new Error("The lease changed repeatedly. Retry the request.");
    }
    let value!: T;
    const write = await tend.store.update(LEASES, (kept) => {
      const [next, result] = step(decode(kept));
      value = result;
      return encode(next);
    });
    return write.kind === "written"
      ? { kind: "written", value }
      : { kind: "closed" };
  }
  const claimBuild = async (
    tend: Tend,
    owner: string,
    limit: number,
    slots: number,
    resume = false,
  ): Promise<Records | null> => {
    const reply = await tend.store.pool!(
      "driver_claim",
      { owner, limit, slots, resume },
      legacy(tend),
    );
    if (reply.record === null) return null;
    if (!isRecord(reply.record))
      throw new Error("Invalid resource reservation");
    return decode({ [owner]: reply.record as Json });
  };
  return { leasesIn, change, claimBuild, forOwner };
}

export const readSetting = <T>(
  tend: Tend,
  settingId: string,
  as: Decoder<T>,
):
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer } => {
  const setting = tend.setting(settingId, as);
  return setting.kind === "value"
    ? { kind: "read", value: setting.value }
    : {
        kind: "refused",
        answer: { kind: "refused", refusal: setting.refusal },
      };
};

export const settingOf = <T>(
  tend: Tend,
  settingId: string,
  as: Decoder<T>,
): T => {
  const read = readSetting(tend, settingId, as);
  if (read.kind === "refused")
    throw new Error(
      read.answer.kind === "refused"
        ? read.answer.refusal.why
        : `${settingId} could not be read`,
    );
  return read.value;
};

// Different instances can start concurrently. All work affecting a given
// instance, including orphan cleanup, must hold the same filesystem lock.
export const withLeaseLock = async <T>(
  tend: Tend,
  key: string,
  busy: T,
  act: () => Promise<T>,
): Promise<T> => {
  if (tend.folder.kind === "refused") return act();
  const digest = new Bun.CryptoHasher("sha256").update(key).digest("hex");
  const held = await tend.world.files.lock(
    `${tend.folder.path}/.locks/${digest}`,
    key,
  );
  if (held.kind === "held") return busy;
  try {
    return await act();
  } finally {
    await held.lock.release();
  }
};
