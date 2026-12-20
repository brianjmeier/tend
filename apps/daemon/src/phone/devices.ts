import {
  pushChoice,
  type PushChoice,
} from "../../../../packages/protocol/src/notifications";
import {
  at,
  decodeWith,
  filledSince,
  list,
  struct,
  text,
  type At,
} from "../../../../packages/protocol/src/decode";
import {
  ASK_MS,
  deviceKey,
  deviceNameRefusal,
  NOT_THE_CODE,
  PAIRING_CODE_LETTERS,
  PAIRING_MINUTES,
  type CodeEnded,
  type DeviceKey,
  type PhoneAsk,
  type PhoneDevice,
} from "../../../../packages/protocol/src/phone";
import { fromBase64Url } from "../../../../packages/protocol/src/keys";
import { sealFingerprint } from "../../../../packages/protocol/src/seal";
import {
  FileError,
  nowAt,
  stampOf,
  tokenOf,
  type World,
} from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";

export const PAIRING_MS = PAIRING_MINUTES * 60_000;
export const PAIRING_TRIES = 5;
export const SEEN_EVERY_MS = 60_000;
export const ASK_WINDOW_MS = 10 * 60_000;
export const ASKS_PER_WINDOW = 5;
export const QUIET_MS = 10 * 60_000;

const ASK_ID_BYTES = 8;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export type Device = PhoneDevice & {
  readonly key: DeviceKey;
  readonly push: PushChoice;
};

const device = struct<Device>({
  id: text,
  name: text,
  paired: at,
  seen: at,
  key: deviceKey,
  push: pushChoice,
});

export type Code = { readonly code: string; readonly ends: number };

export type Paired =
  | { readonly kind: "paired"; readonly device: Device }
  | { readonly kind: "refused"; readonly why: string };

export type Drawn =
  | {
      readonly kind: "drawn";
      readonly code: string;
      won(key: DeviceKey, name: string): Promise<Paired>;
    }
  | { readonly kind: "refused"; readonly why: string };

export type AskVerdict =
  | { readonly kind: "approved"; readonly device: Device }
  | { readonly kind: "declined"; readonly why: string };

export type Asking =
  | {
      readonly kind: "held";
      readonly id: string;
      readonly verdict: Promise<AskVerdict>;
      show(number: string): void;
      withdraw(): void;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Devices = {
  list(): readonly Device[];
  start(): Code;
  live(): Code | null;
  ended(): CodeEnded | null;
  pair(code: string, key: DeviceKey, name: string): Promise<Paired>;
  draw(): Drawn;
  ask(key: DeviceKey, name: string): Promise<Asking>;
  asking(): PhoneAsk | null;
  approve(id: string): Promise<Paired>;
  decline(id: string): boolean;
  known(key: DeviceKey): Promise<Device | null>;
  holds(id: string): boolean;
  seen(id: string): Promise<void>;
  subscribe(id: string, push: PushChoice): Promise<boolean>;
  revoke(id: string): Promise<boolean>;
  forgetAll(): Promise<void>;
};

type Live = {
  readonly code: string;
  readonly ends: number;
  tries: number;
  spent: boolean;
  usedBy: string | null;
};

type Pending = {
  readonly id: string;
  readonly device: string;
  readonly key: DeviceKey;
  readonly name: string;
  shown: { readonly number: string; readonly ends: number } | null;
  approving: boolean;
  readonly verdict: Promise<AskVerdict>;
  readonly settle: (verdict: AskVerdict) => void;
};

const NO_CODE = "there is no pairing code now";

const SPENT = "this pairing code no longer works";

const NOT_A_KEY = "the phone's key is not one";

export const ANSWERING_ANOTHER = "the computer is answering another phone";

export const TURNED_AWAY = "the computer turned this phone away";

export const QUIETED =
  "the computer turned this phone away, so it hears this phone again 10 minutes after that";

export const TOO_MANY_ASKS = `phones asked this computer to pair ${ASKS_PER_WINDOW} times in 10 minutes, so it hears the next ask once those minutes pass`;

export const NOT_ASKING = "that phone is no longer asking to pair";

const devicesAt = (folder: string): string => `${folder}/devices.json`;

const readDevices = async (
  files: World["files"],
  folder: string,
): Promise<readonly Device[]> => {
  let bytes: Uint8Array;
  try {
    bytes = await files.read(devicesAt(folder));
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return [];
    throw error;
  }
  const read = decodeWith(
    list(filledSince({ push: { kind: "off" } }, device)),
    JSON.parse(new TextDecoder().decode(bytes)),
  );
  if (read.kind === "refused")
    throw new Error(
      `${devicesAt(folder)} does not hold the paired phones: ${read.why}`,
    );
  return read.value;
};

const deviceIdOf = async (
  world: Pick<World, "crypto">,
  key: DeviceKey,
): Promise<string | null> => {
  const publicKey = fromBase64Url(key);
  return publicKey === null ? null : sealFingerprint(world.crypto, publicKey);
};

export const devices = async (
  world: Pick<World, "clock" | "crypto" | "files" | "random">,
  folder: string,
): Promise<Devices> => {
  let kept = [...(await readDevices(world.files, folder))];
  let live: Live | null = null;
  let pending: Pending | null = null;
  let asks: readonly number[] = [];
  const quiet = new Map<string, number>();

  const inTurn = serially();
  const write = (): Promise<void> =>
    inTurn(async () => {
      await world.files.createDirAll(folder);
      await world.files.writePrivate(
        devicesAt(folder),
        new TextEncoder().encode(JSON.stringify(kept)),
      );
    });

  const drawn = (): string => {
    const bytes = new Uint8Array(PAIRING_CODE_LETTERS);
    world.random.fill(bytes);
    return [...bytes].map((byte) => LETTERS[byte % LETTERS.length]).join("");
  };

  const current = (): Live | null =>
    live !== null && !live.spent && world.clock.now() < live.ends ? live : null;

  const stamp = (): At => nowAt(world.clock);

  const namedApart = (id: string, name: string): string => {
    const mine = kept.find((one) => one.id === id);
    if (mine !== undefined) return mine.name;
    const taken = new Set(kept.map((one) => one.name));
    let number = 1;
    let named = name;
    while (taken.has(named)) {
      number += 1;
      named = `${name} ${number}`;
    }
    return named;
  };

  const tried = (code: string): string | null => {
    if (live === null || world.clock.now() >= live.ends) return NO_CODE;
    if (live.spent || live.tries >= PAIRING_TRIES) return SPENT;
    live.tries += 1;
    if (code === live.code) {
      live.spent = true;
      return null;
    }
    if (live.tries >= PAIRING_TRIES) live.spent = true;
    return NOT_THE_CODE;
  };

  const enrol = (id: string, key: DeviceKey, name: string): Device => {
    const at = stamp();
    const paired: Device = {
      id,
      name: namedApart(id, name),
      paired: at,
      seen: at,
      key,
      push: { kind: "off" },
    };
    kept = [...kept.filter((one) => one.id !== id), paired];
    return paired;
  };

  const named = async (
    key: DeviceKey,
    name: string,
  ): Promise<
    | { readonly kind: "named"; readonly id: string }
    | { readonly kind: "refused"; readonly why: string }
  > => {
    const unnamed = deviceNameRefusal(name);
    if (unnamed !== null) return { kind: "refused", why: unnamed };
    const id = await deviceIdOf(world, key);
    return id === null
      ? { kind: "refused", why: NOT_A_KEY }
      : { kind: "named", id };
  };

  const won = async (
    drawn: Live,
    key: DeviceKey,
    name: string,
  ): Promise<Paired> => {
    const asked = await named(key, name);
    if (asked.kind === "refused") return asked;
    if (live !== drawn || drawn.usedBy !== null)
      return { kind: "refused", why: SPENT };
    const paired = enrol(asked.id, key, name);
    drawn.spent = true;
    drawn.usedBy = paired.name;
    await write();
    return { kind: "paired", device: paired };
  };

  const waiting = (mine: Pending): boolean =>
    pending === mine &&
    mine.shown !== null &&
    world.clock.now() < mine.shown.ends;

  const answerable = (id: string): Pending | null =>
    pending !== null &&
    pending.id === id &&
    !pending.approving &&
    waiting(pending)
      ? pending
      : null;

  const asked = (now: number): string | null => {
    for (const [device, until] of quiet) if (until <= now) quiet.delete(device);
    asks = asks.filter((at) => now - at < ASK_WINDOW_MS);
    if (pending !== null) return ANSWERING_ANOTHER;
    return asks.length >= ASKS_PER_WINDOW ? TOO_MANY_ASKS : null;
  };

  return {
    list: () => kept,
    start: () => {
      live = {
        code: drawn(),
        ends: world.clock.now() + PAIRING_MS,
        tries: 0,
        spent: false,
        usedBy: null,
      };
      return { code: live.code, ends: live.ends };
    },
    live: () => {
      const now = current();
      return now === null ? null : { code: now.code, ends: now.ends };
    },
    ended: () => {
      if (live === null) return null;
      if (live.usedBy !== null) return { kind: "used", device: live.usedBy };
      if (live.spent) return { kind: "spent", tries: live.tries };
      return world.clock.now() >= live.ends ? { kind: "expired" } : null;
    },
    pair: async (code, key, name) => {
      const asked = await named(key, name);
      if (asked.kind === "refused") return asked;
      const why = tried(code);
      if (why !== null) return { kind: "refused", why };
      const paired = enrol(asked.id, key, name);
      if (live !== null) live.usedBy = paired.name;
      await write();
      return { kind: "paired", device: paired };
    },
    draw: () => {
      const drawn = live;
      if (drawn === null || world.clock.now() >= drawn.ends)
        return { kind: "refused", why: NO_CODE };
      if (drawn.spent || drawn.tries >= PAIRING_TRIES)
        return { kind: "refused", why: SPENT };
      drawn.tries += 1;
      if (drawn.tries >= PAIRING_TRIES) drawn.spent = true;
      return {
        kind: "drawn",
        code: drawn.code,
        won: (key, name) => won(drawn, key, name),
      };
    },
    ask: async (key, name) => {
      const said = await named(key, name);
      if (said.kind === "refused") return said;
      const now = world.clock.now();
      if ((quiet.get(said.id) ?? now) > now)
        return { kind: "refused", why: QUIETED };
      const why = asked(now);
      if (why !== null) return { kind: "refused", why };
      asks = [...asks, now];
      const verdict = Promise.withResolvers<AskVerdict>();
      const mine: Pending = {
        id: tokenOf(world.random, ASK_ID_BYTES),
        device: said.id,
        key,
        name,
        shown: null,
        approving: false,
        verdict: verdict.promise,
        settle: verdict.resolve,
      };
      pending = mine;
      return {
        kind: "held",
        id: mine.id,
        verdict: mine.verdict,
        show: (number) => {
          if (pending === mine)
            mine.shown = { number, ends: world.clock.now() + ASK_MS };
        },
        withdraw: () => {
          if (pending === mine) pending = null;
        },
      };
    },
    asking: () => {
      const shown = pending?.shown ?? null;
      if (pending === null || shown === null || world.clock.now() >= shown.ends)
        return null;
      return {
        id: pending.id,
        name: pending.name,
        number: shown.number,
        ends: stampOf(shown.ends),
      };
    },
    approve: async (id) => {
      const mine = answerable(id);
      if (mine === null) return { kind: "refused", why: NOT_ASKING };
      mine.approving = true;
      const before = kept.find((one) => one.id === mine.device);
      const paired = enrol(mine.device, mine.key, mine.name);
      await write();
      if (!waiting(mine)) {
        if (pending === mine) pending = null;
        kept = [
          ...kept.filter((one) => one.id !== mine.device),
          ...(before === undefined ? [] : [before]),
        ];
        await write();
        return { kind: "refused", why: NOT_ASKING };
      }
      pending = null;
      mine.settle({ kind: "approved", device: paired });
      return { kind: "paired", device: paired };
    },
    decline: (id) => {
      const mine = answerable(id);
      if (mine === null) return false;
      pending = null;
      quiet.set(mine.device, world.clock.now() + QUIET_MS);
      mine.settle({ kind: "declined", why: TURNED_AWAY });
      return true;
    },
    known: async (key) => {
      const id = await deviceIdOf(world, key);
      return kept.find((one) => one.id === id) ?? null;
    },
    holds: (id) => kept.some((one) => one.id === id),
    seen: async (id) => {
      const one = kept.find((each) => each.id === id);
      if (
        one === undefined ||
        world.clock.now() - Date.parse(one.seen) < SEEN_EVERY_MS
      )
        return;
      kept = kept.map((each) =>
        each.id === id ? { ...each, seen: stamp() } : each,
      );
      await write();
    },
    subscribe: async (id, push) => {
      const existing = kept.find((one) => one.id === id);
      if (!existing) return false;
      const current = existing.push;
      if (push.kind === "off" && current.kind === "off") return true;
      if (
        push.kind !== "off" &&
        current.kind === push.kind &&
        current.key === push.key &&
        current.token === push.token
      )
        return true;
      kept = kept.map((one) => {
        if (one.id === id) return { ...one, push };
        if (
          push.kind !== "off" &&
          one.push.kind === push.kind &&
          one.push.token === push.token
        )
          return { ...one, push: { kind: "off" } };
        return one;
      });
      await write();
      return true;
    },
    revoke: async (id) => {
      if (!kept.some((one) => one.id === id)) return false;
      kept = kept.filter((one) => one.id !== id);
      await write();
      return true;
    },
    forgetAll: async () => {
      kept = [];
      live = null;
      await write();
    },
  };
};
