import {
  SettingId,
  type Answer,
  type Json,
  tendJobId,
} from "../../../../packages/protocol/src/index";
import {
  decodeKeyPair,
  keptKeyPair,
} from "../../../../packages/protocol/src/keys";
import {
  PHONE_ON_SETTING,
  PHONE_RELAY_SETTING,
  pairingLinkOf,
  relayOriginRefusal,
  type Pairing,
  type PhoneDevice,
  type PhoneLine,
  type PhoneShown,
} from "../../../../packages/protocol/src/phone";
import { routeIdOf } from "../../../../packages/protocol/src/relay";
import { sealFingerprint } from "../../../../packages/protocol/src/seal";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { SettingDecl } from "../../../../packages/tend/src/declare";
import {
  FileError,
  stampOf,
  type KeyPair,
  type Serve,
  type World,
} from "../../../../packages/world/src/index";
import { notifications } from "./notifications";
import { providers } from "./providers";
import type { Report } from "../scope/task";
import type { Read } from "../serve/index";
import { serially } from "../scope/serial";
import { announcer, type AnnounceState } from "./announce";
import { devices as openDevices, NOT_ASKING, type Devices } from "./devices";
import { sealedDoor, type DoorDevices, type PhoneReach } from "./door";
import { phonesInFront } from "./in-front";
import { relayLink, type LinkState, type RelayLink } from "./link";
import { RELAY_HERE_SETTING, type RelayRunner } from "./relay-here";

export const UNPAIRS_ITSELF =
  "a phone removes only itself, from its own sealed line: remove a phone here with Revoke in the phone's settings";

export const PHONE_ON = SettingId.spelled(PHONE_ON_SETTING);
export const PHONE_RELAY = SettingId.spelled(PHONE_RELAY_SETTING);

export const relayRefusal = (value: Json): string | null =>
  value === "" ? null : relayOriginRefusal(value);

export const PHONE_SETTINGS: readonly SettingDecl[] = [
  {
    shownOn: "page",
    job: tendJobId("machines"),
    id: PHONE_ON,
    label: "The phone",
    default: "off",
    control: {
      kind: "select",
      options: [
        { value: "off", words: "Off" },
        { value: "on", words: "On" },
      ],
    },
    refuses: (value) =>
      value === "on" || value === "off" ? null : "the phone is on or off",
    critical: { why: "it lets a phone reach your Tendies", runs: "never" },
  },
  {
    shownOn: "page",
    job: tendJobId("machines"),
    id: PHONE_RELAY,
    label: "The relay's address",
    default: "",
    control: { kind: "text", trims: true },
    refuses: relayRefusal,
    critical: {
      why: "it decides where the phone's messages pass",
      runs: "never",
    },
  },
  RELAY_HERE_SETTING,
];

export type PhoneTurn = {
  readonly on: boolean;
  readonly relay: string;
  readonly here: boolean;
};

export const phoneTurnOf = (on: Json, relay: Json, here: Json): PhoneTurn => ({
  on: on === "on",
  relay: typeof relay === "string" ? relay : "",
  here: here === "on",
});

const dialledRelay = (on: boolean, address: string): string | null =>
  on && address !== "" && relayRefusal(address) === null
    ? new URL(address).origin
    : null;

export type PhoneState =
  | { readonly kind: "off" }
  | { readonly kind: "no-relay" }
  | { readonly kind: "unusable-relay"; readonly why: string }
  | { readonly kind: "failed"; readonly why: string }
  | LinkState;

export type PhoneKeys = {
  readonly signing: KeyPair;
  readonly agreement: KeyPair;
};

export type Phone = {
  notifyWhenIdle(active: () => boolean): ReturnType<typeof notifications>;
  turn(turned: PhoneTurn): Promise<void>;
  state(): PhoneState;
  shown(): Promise<PhoneShown>;
  pair(): Promise<Read<Pairing>>;
  devices(): Promise<readonly PhoneDevice[]>;
  revoke(device: string): Promise<Answer>;
  approve(ask: string): Promise<Answer>;
  decline(ask: string): Promise<Answer>;
  rekey(): Promise<Answer>;
  retry(): void;
  stop(): Promise<void>;
};

export type PhoneOptions = {
  readonly world: Pick<
    World,
    | "clock"
    | "crypto"
    | "files"
    | "lines"
    | "random"
    | "env"
    | "http"
    | "processes"
  >;
  readonly folder: string;
  readonly serve: Serve;
  readonly app: string;
  readonly relayHere: RelayRunner;
  readonly reach: PhoneReach;
  readonly changed: () => void;
  readonly report: Report;
};

const encoder = new TextEncoder();

const keysAt = (folder: string): string => `${folder}/keys.json`;

const jsonOf = (said: string): unknown => {
  try {
    return JSON.parse(said);
  } catch {
    return null;
  }
};

const readKeys = async (
  files: World["files"],
  folder: string,
): Promise<PhoneKeys | null> => {
  let bytes: Uint8Array;
  try {
    bytes = await files.read(keysAt(folder));
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return null;
    throw error;
  }
  const value = jsonOf(new TextDecoder().decode(bytes));
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const signing = decodeKeyPair(record.signing, "sign");
  const agreement = decodeKeyPair(record.agreement, "agree");
  if (signing === null || agreement === null)
    throw new Error(`${keysAt(folder)} does not hold the phone's two keys`);
  return { signing, agreement };
};

const mintKeys = async (
  world: Pick<World, "crypto" | "files">,
  folder: string,
): Promise<PhoneKeys> => {
  const minted: PhoneKeys = {
    signing: await world.crypto.mint("sign"),
    agreement: await world.crypto.mint("agree"),
  };
  await world.files.createDirAll(folder);
  await world.files.writePrivate(
    keysAt(folder),
    encoder.encode(
      JSON.stringify({
        signing: keptKeyPair(minted.signing),
        agreement: keptKeyPair(minted.agreement),
      }),
    ),
  );
  return minted;
};

export const phoneKeys = async (
  world: Pick<World, "crypto" | "files">,
  folder: string,
): Promise<PhoneKeys> =>
  (await readKeys(world.files, folder)) ?? mintKeys(world, folder);

export const fingerprintOf = (
  world: Pick<World, "crypto">,
  keys: PhoneKeys,
): Promise<string> => sealFingerprint(world.crypto, keys.agreement.public);

const routeOf = (
  world: Pick<World, "crypto">,
  keys: PhoneKeys,
): Promise<string> => routeIdOf(world.crypto, keys.signing.public);

const lineOf = (state: PhoneState): PhoneLine => {
  if (state.kind === "up") return { kind: "up" };
  if (state.kind === "stopped") return { kind: "off" };
  return state;
};

const shownDevice = (device: PhoneDevice): PhoneDevice => ({
  id: device.id,
  name: device.name,
  paired: device.paired,
  seen: device.seen,
});

const ANNOUNCING = "announcing this computer on the Wi-Fi";

const NOT_DIALLING =
  "the phone is not on with a relay's address: turn it on and give the relay's address first";

type Running = {
  readonly store: Devices;
  readonly relay: string;
  readonly keys: PhoneKeys;
  readonly route: string;
  readonly fingerprint: string;
  readonly link: RelayLink;
};

export const phone = (options: PhoneOptions): Phone => {
  const { world } = options;
  const delivery = providers(world);
  let turned: PhoneTurn = { on: false, relay: "", here: false };
  let address = "";
  const inFront = phonesInFront(world.clock);
  let running: Running | null = null;
  let failed: string | null = null;
  const inTurn = serially();
  let kept: Promise<Devices> | null = null;
  const lines = new Map<string, Set<() => void>>();
  const announce = announcer({ world, report: options.report });
  let codeEnds: unknown = null;

  const announcedOf = (): AnnounceState =>
    running === null
      ? { kind: "quiet" }
      : {
          kind: "shown",
          relay: running.relay,
          route: running.route,
          seal: running.fingerprint,
          code: running.store.live() !== null,
        };

  const announced = (): Promise<void> => {
    if (codeEnds !== null) world.clock.clearTimeout(codeEnds);
    codeEnds = null;
    const live = running?.store.live() ?? null;
    if (live !== null)
      codeEnds = world.clock.setTimeout(
        reannounce,
        Math.max(0, live.ends - world.clock.now()),
      );
    return announce
      .show(announcedOf())
      .catch((error: unknown) => options.report(ANNOUNCING, error));
  };

  const reannounce = (): void => {
    announced().catch((error: unknown) => options.report(ANNOUNCING, error));
  };

  const told = (): void => {
    options.changed();
    reannounce();
  };

  const deviceStore = (): Promise<Devices> => {
    kept ??= openDevices(world, options.folder).catch((error: unknown) => {
      kept = null;
      throw error;
    });
    return kept;
  };

  const endLines = (id: string | null): void => {
    const ending =
      id === null
        ? [...lines.values()].flatMap((set) => [...set])
        : [...(lines.get(id) ?? [])];
    ending.forEach((end) => end());
  };

  const opened = (id: string, end: () => void): (() => void) => {
    const set = lines.get(id) ?? new Set<() => void>();
    set.add(end);
    lines.set(id, set);
    return () => {
      set.delete(end);
      if (set.size === 0 && lines.get(id) === set) lines.delete(id);
    };
  };

  const remove = async (id: string): Promise<boolean> => {
    const store = await deviceStore();
    if (!(await store.revoke(id))) return false;
    endLines(id);
    options.changed();
    return true;
  };

  const halt = (): void => {
    running?.link.stop();
    running = null;
  };

  const dial = async (relay: string, keys: PhoneKeys): Promise<void> => {
    const store = await deviceStore();
    const route = await routeOf(world, keys);
    const fingerprint = await fingerprintOf(world, keys);
    const subscribe: Devices["subscribe"] = async (id, push) => {
      if (push.kind !== "off" && !delivery.configured(push.kind)) return false;
      const kept = await store.subscribe(id, push);
      if (kept) options.changed();
      return kept;
    };
    const ask: DoorDevices["ask"] = async (key, name) => {
      const asking = await store.ask(key, name);
      if (asking.kind === "refused") return asking;
      return {
        ...asking,
        show: (number) => {
          asking.show(number);
          options.changed();
        },
        withdraw: () => {
          asking.withdraw();
          options.changed();
        },
      };
    };
    const pair: Devices["pair"] = async (code, key, name) => {
      const paired = await store.pair(code, key, name);
      reannounce();
      return paired;
    };
    const draw: Devices["draw"] = () => {
      const drawn = store.draw();
      reannounce();
      if (drawn.kind === "refused") return drawn;
      return {
        ...drawn,
        won: async (key, name) => {
          const paired = await drawn.won(key, name);
          reannounce();
          return paired;
        },
      };
    };
    const doorDevices: DoorDevices = {
      subscribe,
      pair,
      draw,
      ask,
      known: store.known,
      holds: store.holds,
      seen: store.seen,
      opened,
      unpair: remove,
    };
    const link = relayLink({
      relay,
      key: keys.signing,
      route,
      lines: world.lines,
      clock: world.clock,
      crypto: world.crypto,
      door: (carrier) =>
        sealedDoor({
          crypto: world.crypto,
          random: world.random,
          key: keys.agreement,
          fingerprint,
          clock: world.clock,
          serve: options.serve,
          app: options.app,
          devices: doorDevices,
          reach: options.reach,
          inFront,
          carrier,
          report: options.report,
        }),
      changed: options.changed,
      report: options.report,
    });
    running = { store, relay, keys, route, fingerprint, link };
  };

  const started = async (relay: string): Promise<void> => {
    try {
      await dial(relay, await phoneKeys(world, options.folder));
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
      options.report("starting the phone", error);
    }
  };

  const follow = async (next: PhoneTurn): Promise<void> => {
    const dials = await options.relayHere.turn(next.here, next.relay);
    const relay = dialledRelay(next.on, dials);
    const redial = relay !== (running?.relay ?? null);
    const shownSame =
      next.on === turned.on &&
      next.relay === turned.relay &&
      next.here === turned.here;
    turned = next;
    address = dials;
    if (!redial) {
      if (!shownSame) options.changed();
      return;
    }
    halt();
    failed = null;
    if (relay !== null) await started(relay);
    options.changed();
    await announced();
  };

  const state = (): PhoneState => {
    if (!turned.on) return { kind: "off" };
    const unusable = relayRefusal(address);
    if (unusable !== null) return { kind: "unusable-relay", why: unusable };
    if (dialledRelay(turned.on, address) === null) return { kind: "no-relay" };
    if (running === null && failed !== null)
      return { kind: "failed", why: failed };
    return running?.link.state() ?? { kind: "dialling", attempt: 1, why: null };
  };

  const pairingNow = async (store: Devices): Promise<Pairing | null> => {
    const live = store.live();
    if (live === null || running === null) return null;
    return {
      code: live.code,
      ends: stampOf(live.ends),
      link: pairingLinkOf({
        relay: running.relay,
        route: running.route,
        code: live.code,
        seal: running.fingerprint,
      }),
    };
  };

  return {
    notifyWhenIdle: (active) =>
      notifications(world, () => running?.store ?? null, active, delivery),
    turn: (next) => inTurn(() => follow(next)),
    state,
    shown: async () => {
      const store = await deviceStore();
      return {
        on: turned.on,
        relay: turned.relay,
        line: lineOf(state()),
        devices: store.list().map(shownDevice),
        pairing: await pairingNow(store),
        ended: store.ended(),
        ask: store.asking(),
        relayHere: options.relayHere.shown(),
      };
    },
    pair: async () => {
      const store = await deviceStore();
      if (running === null)
        return { kind: "refused", error: "invalid", why: NOT_DIALLING };
      store.start();
      told();
      const pairing = await pairingNow(store);
      return pairing === null
        ? { kind: "refused", error: "invalid", why: NOT_DIALLING }
        : { kind: "read", answer: pairing };
    },
    devices: async () => (await deviceStore()).list().map(shownDevice),
    revoke: async (device) =>
      (await remove(device))
        ? done("revoked", device)
        : refused(
            { kind: "unknown", closest: [] },
            `no phone ${device} is paired with this daemon`,
          ),
    approve: async (ask) => {
      const paired = await (await deviceStore()).approve(ask);
      if (paired.kind === "refused")
        return refused({ kind: "unknown", closest: [] }, paired.why);
      options.changed();
      return done("paired", paired.device.id);
    },
    decline: async (ask) => {
      if (!(await deviceStore()).decline(ask))
        return refused({ kind: "unknown", closest: [] }, NOT_ASKING);
      options.changed();
      return done("declined", ask);
    },
    rekey: () =>
      inTurn(async () => {
        const store = await deviceStore();
        const keys = await mintKeys(world, options.folder);
        await store.forgetAll();
        endLines(null);
        const relay = dialledRelay(turned.on, address);
        halt();
        failed = null;
        if (relay !== null) await dial(relay, keys);
        options.changed();
        await announced();
        return done("rekeyed", await fingerprintOf(world, keys));
      }),
    retry: () => running?.link.retry(),
    stop: () => {
      turned = { on: false, relay: "", here: false };
      address = "";
      halt();
      if (codeEnds !== null) world.clock.clearTimeout(codeEnds);
      codeEnds = null;
      return announce.stop();
    },
  };
};
