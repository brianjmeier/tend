import type { Answer, Decoder, Json } from "../../../protocol/src/index";
import type { Tend } from "../tend";

const LEASES = "leases";

export type Changed<T> =
  { readonly kind: "written"; readonly value: T } | { readonly kind: "closed" };

// The codec stays with the toolkit so installing a new SDK does not migrate
// existing records. All callers commit their transition against the latest map.
export function leaseStore<Records>(
  decode: (kept: Json | null) => Records,
  encode: (records: Records) => Json,
) {
  const leasesIn = async (tend: Tend) => decode(await tend.store.get(LEASES));
  async function change<T>(
    tend: Tend,
    step: (records: Records) => readonly [Records, T],
  ): Promise<Changed<T>> {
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
  return { leasesIn, change };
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
