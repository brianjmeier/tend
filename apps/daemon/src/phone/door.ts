import { decodeWith } from "../../../../packages/protocol/src/decode";
import { pushChoice } from "../../../../packages/protocol/src/notifications";
import { HEALTH_PATH } from "../../../../packages/protocol/src/health";
import {
  base64UrlOf,
  fromBase64Url,
} from "../../../../packages/protocol/src/keys";
import {
  ASK_MS,
  ASK_NONCE_BYTES,
  askMessage,
  askNumberOf,
  commitmentOf,
  confirmMessage,
  cpaceGenerator,
  cpaceTagsOf,
  DOOR_REQUESTS,
  LINE_REQUEST_BYTES_BOUND,
  lineControl,
  linePieces,
  mayNotCall,
  NOT_THE_CODE,
  PACKED_DATA_STREAM,
  pairMessage,
  isPhoneJob,
  PHONE_JOBS,
  PHONE_NOT_PAIRED,
  PHONE_REVOKED,
  PHONE_UNPAIRED,
  proveMessage,
  PROVE_MS,
  readLineAsk,
  sameTag,
  type CpaceTags,
  type DeviceKey,
  type LineAsk,
  type LineTold,
} from "../../../../packages/protocol/src/phone";
import { PROCEDURES } from "../../../../packages/protocol/src/procedures";
import { ROUTE_NONCE_BYTES } from "../../../../packages/protocol/src/relay";
import {
  TEND_JOBS,
  type ListedJob,
} from "../../../../packages/protocol/src/settings";
import type { SettingsChange } from "../../../../packages/protocol/src/settings-change";
import type {
  SettingId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  daemonSeal,
  readSealed,
  type Seal,
  type Welcomed,
} from "../../../../packages/protocol/src/seal";
import { isWireHealthPath } from "../../../../packages/protocol/src/wire";
import { done } from "../../../../packages/tend/src/answers";
import type {
  Cryptography,
  KeyPair,
  Random,
  Serve,
  Served,
  Timers,
} from "../../../../packages/world/src/index";
import type { Report } from "../scope/task";
import { PHONE_CALLS, PHONE_STREAMS } from "../serve/index";
import { serially } from "../scope/serial";
import {
  type AskVerdict,
  type Asking,
  type Device,
  type Devices,
  type Drawn,
} from "./devices";
import type { PhonesInFront } from "./in-front";
import type { PipeCarrier, PipeDoor } from "./link";
import { TOLD, type ToldCode, type ToldRelay } from "./told";

export const SEAL_OPEN_MS = 10_000;

export const DONE_CODE = 1000;
export const REFUSED_CODE = 4403;
export const BROKEN_CODE = 4400;
export const SILENT_CODE = 4408;
export const BUSY_CODE = 1013;

type Request = Extract<LineAsk, { readonly kind: "request" }>;
type Pair = Extract<LineAsk, { readonly kind: "pair" }>;
type Prove = Extract<LineAsk, { readonly kind: "prove" }>;
type Ask = Extract<LineAsk, { readonly kind: "ask" }>;
type Reveal = Extract<LineAsk, { readonly kind: "reveal" }>;
type Cpace = Extract<LineAsk, { readonly kind: "cpace" }>;
type Confirm = Extract<LineAsk, { readonly kind: "confirm" }>;
type Held = Extract<Asking, { readonly kind: "held" }>;

type Joining =
  | { readonly kind: "none" }
  | {
      readonly kind: "asked";
      readonly key: DeviceKey;
      readonly commitment: string;
      readonly nonce: Uint8Array;
      readonly held: Held;
    }
  | { readonly kind: "shown"; readonly held: Held }
  | {
      readonly kind: "paced";
      readonly drawn: Extract<Drawn, { readonly kind: "drawn" }>;
      readonly tags: CpaceTags;
    };

type Filling = {
  readonly asked: Request;
  readonly pieces: Uint8Array[];
  have: number;
};

type Who =
  | { readonly kind: "stranger" }
  | { readonly kind: "device"; readonly device: Device };

export type DoorDevices = Pick<
  Devices,
  "pair" | "draw" | "ask" | "known" | "holds" | "seen" | "subscribe"
> & {
  opened(id: string, end: () => void): () => void;
  unpair(id: string): Promise<boolean>;
};

export type PhoneReach = {
  readonly home: () => TendyId | null;
  readonly declared: (
    id: SettingId,
  ) => { readonly label: string; readonly job: ListedJob } | null;
};

const REACHED_WORDS = PHONE_JOBS.map((job) => TEND_JOBS[job].name).join(", ");

export const NOT_HOME_FROM_A_PHONE =
  "A phone changes only Home's settings, so nothing was changed.";

export const undeclaredFromAPhone = (id: string): string =>
  `Tend declares no setting ${id}, so nothing was changed.`;

export const onTheComputer = (label: string): string =>
  `${label} is changed on the computer: a phone changes only Home's ${REACHED_WORDS} settings, so nothing was changed.`;

export const phoneChangeRefusal = (
  reach: PhoneReach,
  change: SettingsChange,
): string | null => {
  if (change.garden !== reach.home()) return NOT_HOME_FROM_A_PHONE;
  for (const one of change.changes) {
    const declared = reach.declared(one.id);
    if (declared === null) return undeclaredFromAPhone(one.id);
    if (!isPhoneJob(declared.job.id)) return onTheComputer(declared.label);
  }
  return null;
};

export type DoorOptions = {
  readonly crypto: Cryptography;
  readonly random: Random;
  readonly key: KeyPair;
  readonly fingerprint: string;
  readonly clock: Timers;
  readonly serve: Serve;
  readonly app: string;
  readonly devices: DoorDevices;
  readonly reach: PhoneReach;
  /** Shared by every door of this computer. */
  readonly inFront: PhonesInFront;
  readonly carrier: PipeCarrier;
  readonly report: Report;
};

const JSON_TYPE: readonly (readonly [string, string])[] = [
  ["content-type", "application/json"],
];

const refusalServed = (status: number, kind: string, why: string): Served => ({
  kind: "whole",
  status,
  headers: JSON_TYPE,
  body: new TextEncoder().encode(JSON.stringify({ error: { kind, why } })),
});

const NOT_SIGNED = "the pairing was not signed for the computer";
const PROVED_ALREADY = "this line has proved its phone already";
export const ASKED_ALREADY = "this line has asked to pair already";
export const NOTHING_ASKED = "this line has not asked to pair";
export const NOT_PROMISED = "the phone's number is not the one it promised";
export const NOT_A_SHARE = "the phone's share is not one";
export const UNANSWERED = "nobody pressed Pair on the computer in time";
export const NOT_REMOVED =
  "the computer could not remove this phone from its list, so it may still list it";
const RPC = "/v1/rpc/";
const CALLS: ReadonlySet<string> = PHONE_CALLS;
const UNPAIR = `${RPC}phone.unpair`;
const CHANGE = `${RPC}settings.change`;
const ERRANDS = `${RPC}phone.errands`;

type Way =
  | { readonly kind: "open"; readonly path: string; readonly asApp: boolean }
  | { readonly kind: "refused"; readonly served: Served };

type Answered = {
  readonly served: Served;
  readonly then: { readonly code: ToldCode; readonly reason: ToldRelay } | null;
};

const staying = (served: Served): Answered => ({ served, then: null });

export const phoneWay = (
  method: string,
  path: string,
):
  | { readonly kind: "health" }
  | { readonly kind: "app" }
  | { readonly kind: "refused"; readonly served: Served } => {
  if (method === "GET" && (path === HEALTH_PATH || isWireHealthPath(path)))
    return { kind: "health" };
  if (method === "GET" && path === PACKED_DATA_STREAM) return { kind: "app" };
  if (PHONE_STREAMS.some(([one, at]) => one === method && at === path))
    return { kind: "app" };
  if (method === "POST" && path.startsWith(RPC)) {
    const name = path.slice(RPC.length);
    return CALLS.has(name)
      ? { kind: "app" }
      : {
          kind: "refused",
          served: refusalServed(403, "unauthorized", mayNotCall(name)),
        };
  }
  return {
    kind: "refused",
    served: refusalServed(
      404,
      "unknown",
      `nothing a phone may call is served at ${method} ${path}`,
    ),
  };
};

const joined = (pieces: readonly Uint8Array[], length: number): Uint8Array => {
  const whole = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
};

type Shake =
  | { readonly kind: "hello" }
  | { readonly kind: "welcomed"; readonly welcomed: Welcomed }
  | { readonly kind: "sealed"; readonly seal: Seal };

export const sealedDoor = (options: DoorOptions): PipeDoor => {
  const { carrier, clock, report, devices, inFront } = options;
  const line = {};
  let shake: Shake = { kind: "hello" };
  let gone = false;
  let who: Who = { kind: "stranger" };
  let challenge: string | null = null;
  let letGo: () => void = () => {};
  const inbound = serially();
  const outbound = serially();
  const flights = new Map<number, AbortController>();
  // A stopped answer gives its place back at once, and still counts here until it has wound down.
  let answering = 0;
  const filling = new Map<number, Filling>();
  const dropping = new Map<number, number>();
  let held = 0;
  let proving: unknown = null;
  let removal: Promise<boolean> | null = null;
  let joining: Joining = { kind: "none" };

  const withdrawn = (): void => {
    if (joining.kind === "asked" || joining.kind === "shown")
      joining.held.withdraw();
    joining = { kind: "none" };
  };

  const end = (): void => {
    if (gone) return;
    gone = true;
    clock.clearTimeout(opening);
    if (proving !== null) clock.clearTimeout(proving);
    withdrawn();
    letGo();
    if (who.kind === "device") inFront.ended(who.device.id, line);
    for (const flight of flights.values()) flight.abort();
    flights.clear();
    filling.clear();
    dropping.clear();
  };

  const finish = (code: ToldCode, reason: ToldRelay): void => {
    if (gone) return;
    end();
    carrier.close(code, reason);
  };

  const opening = clock.setTimeout(() => {
    if (shake.kind !== "sealed") finish(SILENT_CODE, TOLD.sealLate);
  }, SEAL_OPEN_MS);

  const queued = (send: () => Promise<boolean>): Promise<boolean> =>
    outbound(async () => (gone ? false : send())).catch((error: unknown) => {
      report("sealing a frame for the phone", error);
      finish(BROKEN_CODE, TOLD.sealBroken);
      return false;
    });

  const sendPlain = (plain: Uint8Array): Promise<boolean> =>
    queued(async () => {
      if (shake.kind !== "sealed") return false;
      return carrier.send(await shake.seal.seal(plain));
    });

  const tell = (told: LineTold): Promise<boolean> =>
    sendPlain(lineControl(told));

  const sendServed = async (
    id: number,
    served: Served,
    signal: AbortSignal,
  ): Promise<void> => {
    if (signal.aborted) return;
    if (!(await tell({ kind: "answer", id, status: served.status }))) return;
    const parts = served.kind === "whole" ? [served.body] : served.lines;
    for await (const part of parts)
      for (const piece of linePieces(id, part))
        if (signal.aborted || !(await sendPlain(piece))) return;
    if (!signal.aborted) await tell({ kind: "end", id });
  };

  const wayOf = (asked: Request): Way => {
    const way = phoneWay(asked.method, asked.path);
    if (way.kind === "health")
      return { kind: "open", path: HEALTH_PATH, asApp: false };
    if (who.kind === "stranger")
      return {
        kind: "refused",
        served: refusalServed(401, "unauthorized", PHONE_UNPAIRED),
      };
    if (!devices.holds(who.device.id))
      return {
        kind: "refused",
        served: refusalServed(401, "unauthorized", PHONE_REVOKED),
      };
    return way.kind === "refused"
      ? way
      : { kind: "open", path: asked.path, asApp: true };
  };

  const unpaired = async (device: Device): Promise<Answered> => {
    letGo();
    letGo = () => {};
    removal ??= devices.unpair(device.id);
    const removed = await removal.catch((error: unknown) => {
      report("removing a phone that asked to be removed", error);
      return null;
    });
    if (removed === null)
      return {
        served: refusalServed(500, "machine", NOT_REMOVED),
        then: { code: BROKEN_CODE, reason: TOLD.lineDone },
      };
    if (!removed)
      return {
        served: refusalServed(401, "unauthorized", PHONE_REVOKED),
        then: { code: REFUSED_CODE, reason: TOLD.revoked },
      };
    return {
      served: {
        kind: "whole",
        status: 200,
        headers: JSON_TYPE,
        body: new TextEncoder().encode(
          JSON.stringify(done("unpaired", device.id)),
        ),
      },
      then: { code: DONE_CODE, reason: TOLD.lineDone },
    };
  };

  const subscribe = async (
    device: Device,
    body: Uint8Array,
  ): Promise<Answered> => {
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return staying(
        refusalServed(400, "invalid", "The notification address is not JSON."),
      );
    }
    const read = decodeWith(pushChoice, input);
    if (read.kind === "refused")
      return staying(refusalServed(400, "invalid", read.why));
    if (!(await devices.subscribe(device.id, read.value)))
      return staying(
        refusalServed(
          409,
          "invalid",
          "Push notifications are not configured on this computer.",
        ),
      );
    return staying({
      kind: "whole",
      status: 200,
      headers: JSON_TYPE,
      body: new TextEncoder().encode(
        JSON.stringify(done("push", read.value.kind)),
      ),
    });
  };

  const changeRefusal = (body: Uint8Array): Served | null => {
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return refusalServed(400, "invalid", "The change is not JSON.");
    }
    const read = decodeWith(PROCEDURES["settings.change"].input, input);
    if (read.kind === "refused") return refusalServed(400, "invalid", read.why);
    const why = phoneChangeRefusal(options.reach, read.value);
    return why === null ? null : refusalServed(403, "denied", why);
  };

  // Home cannot tell this computer's phones apart, so each read tells it whether any of them has Tend in front.
  const errandsRead = (phone: string, body: Uint8Array): Uint8Array => {
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return body;
    }
    const read = decodeWith(PROCEDURES["phone.errands"].input, input);
    if (read.kind === "refused") return body;
    const shown = inFront.read(phone, line, read.value.shown);
    return new TextEncoder().encode(JSON.stringify({ ...read.value, shown }));
  };

  const servedFor = (
    asked: Request,
    body: Uint8Array,
    signal: AbortSignal,
  ): Promise<Answered> => {
    const way = wayOf(asked);
    if (way.kind === "refused") return Promise.resolve(staying(way.served));
    if (
      who.kind === "device" &&
      asked.method === "POST" &&
      asked.path === `${RPC}phone.push`
    )
      return subscribe(who.device, body);
    if (
      who.kind === "device" &&
      asked.method === "POST" &&
      asked.path === UNPAIR
    )
      return unpaired(who.device);
    if (asked.method === "POST" && asked.path === `${RPC}tendy.pick`) {
      try {
        const pick = decodeWith(
          PROCEDURES["tendy.pick"].input,
          JSON.parse(new TextDecoder().decode(body)),
        );
        if (pick.kind === "decoded" && pick.value.change.kind === "defaults")
          return Promise.resolve(
            staying(
              refusalServed(
                403,
                "denied",
                "Change shared model defaults on the computer.",
              ),
            ),
          );
      } catch {
        return Promise.resolve(
          staying(refusalServed(400, "invalid", "The choice is not JSON.")),
        );
      }
    }
    if (asked.method === "POST" && asked.path === CHANGE) {
      const refused = changeRefusal(body);
      if (refused !== null) return Promise.resolve(staying(refused));
    }
    if (who.kind === "device") {
      devices
        .seen(who.device.id)
        .catch((error: unknown) =>
          report("writing when a phone was last seen", error),
        );
    }
    const headers: readonly (readonly [string, string])[] = way.asApp
      ? [["authorization", `Bearer ${options.app}`]]
      : [];
    return options
      .serve({
        method: asked.method,
        path: way.path,
        headers,
        body:
          who.kind === "device" &&
          asked.method === "POST" &&
          asked.path === ERRANDS
            ? errandsRead(who.device.id, body)
            : body,
        signal,
      })
      .then(staying);
  };

  const answer = async (asked: Request, body: Uint8Array): Promise<void> => {
    const flight = new AbortController();
    flights.set(asked.id, flight);
    answering += 1;
    try {
      const answered = await servedFor(asked, body, flight.signal);
      await sendServed(asked.id, answered.served, flight.signal);
      if (answered.then !== null)
        finish(answered.then.code, answered.then.reason);
    } catch (error) {
      if (flight.signal.aborted) return;
      report(`answering ${asked.method} ${asked.path} for a phone`, error);
      await tell({
        kind: "cut",
        id: asked.id,
        why: "Tend could not answer that",
      });
    } finally {
      answering -= 1;
      if (flights.get(asked.id) === flight) flights.delete(asked.id);
    }
  };

  const dispatch = (asked: Request, body: Uint8Array): void => {
    answer(asked, body).catch((error: unknown) =>
      report(`answering ${asked.method} ${asked.path} for a phone`, error),
    );
  };

  const request = (asked: Request): void => {
    if (who.kind === "stranger" && asked.bytes > 0) {
      finish(REFUSED_CODE, TOLD.strangerBody);
      return;
    }
    if (
      flights.has(asked.id) ||
      filling.has(asked.id) ||
      dropping.has(asked.id)
    ) {
      finish(BROKEN_CODE, TOLD.idInUse);
      return;
    }
    if (
      flights.size + filling.size >= DOOR_REQUESTS ||
      answering + filling.size >= 2 * DOOR_REQUESTS
    ) {
      if (asked.bytes > 0 && dropping.size < DOOR_REQUESTS)
        dropping.set(asked.id, asked.bytes);
      sendServed(
        asked.id,
        refusalServed(
          503,
          "machine",
          "this phone asked for more than Tend does for one phone at once",
        ),
        new AbortController().signal,
      ).catch((error: unknown) =>
        report("telling a phone the door is busy", error),
      );
      return;
    }
    if (asked.bytes === 0) dispatch(asked, new Uint8Array());
    else filling.set(asked.id, { asked, pieces: [], have: 0 });
  };

  const dropped = (id: number, data: Uint8Array): boolean => {
    const left = dropping.get(id);
    if (left === undefined || data.length > left) return false;
    if (data.length === left) dropping.delete(id);
    else dropping.set(id, left - data.length);
    return true;
  };

  const piece = (id: number, data: Uint8Array): void => {
    if (dropped(id, data)) return;
    const waiting = filling.get(id);
    if (
      waiting === undefined ||
      waiting.have + data.length > waiting.asked.bytes
    ) {
      finish(BROKEN_CODE, TOLD.strayBytes);
      return;
    }
    if (held + data.length > LINE_REQUEST_BYTES_BOUND) {
      finish(BUSY_CODE, TOLD.tooMuchAtOnce);
      return;
    }
    held += data.length;
    waiting.pieces.push(data.slice());
    waiting.have += data.length;
    if (waiting.have < waiting.asked.bytes) return;
    filling.delete(id);
    held -= waiting.have;
    dispatch(waiting.asked, joined(waiting.pieces, waiting.have));
  };

  const sessionOf = (): string =>
    shake.kind === "sealed" ? shake.seal.session : "";

  const signedBy = async (
    key: Pair["key"],
    message: Uint8Array,
    signature: string,
  ): Promise<boolean> => {
    const publicKey = fromBase64Url(key);
    const bytes = fromBase64Url(signature);
    return (
      publicKey !== null &&
      bytes !== null &&
      options.crypto.verify(publicKey, message, bytes)
    );
  };

  const admit = async (
    device: Device,
    confirm: string | null,
  ): Promise<void> => {
    if (gone || who.kind === "device") return;
    who = { kind: "device", device };
    withdrawn();
    if (proving !== null) clock.clearTimeout(proving);
    proving = null;
    letGo = devices.opened(device.id, () => finish(REFUSED_CODE, TOLD.revoked));
    carrier.admit();
    await tell({
      kind: "admitted",
      device: device.id,
      name: device.name,
      confirm,
    });
  };

  const deny = async (why: string): Promise<void> => {
    await tell({ kind: "denied", why });
  };

  const signed = async (
    key: DeviceKey,
    message: (challenge: string) => Uint8Array,
    signature: string,
  ): Promise<boolean> =>
    challenge !== null && (await signedBy(key, message(challenge), signature));

  const stranger = (): string | null =>
    who.kind === "device" ? PROVED_ALREADY : null;

  const pair = async (asked: Pair): Promise<void> => {
    const refusal = stranger();
    if (refusal !== null) return deny(refusal);
    if (
      !(await signed(
        asked.key,
        (nonce) =>
          pairMessage(options.fingerprint, sessionOf(), asked.code, nonce),
        asked.signature,
      ))
    )
      return deny(NOT_SIGNED);
    const paired = await devices.pair(asked.code, asked.key, asked.name);
    if (paired.kind === "refused") await deny(paired.why);
    else await admit(paired.device, null);
  };

  const prove = async (asked: Prove): Promise<void> => {
    const refusal = stranger();
    if (refusal !== null) return deny(refusal);
    if (
      !(await signed(
        asked.key,
        (nonce) => proveMessage(options.fingerprint, sessionOf(), nonce),
        asked.signature,
      ))
    )
      return deny(NOT_SIGNED);
    const known = await devices.known(asked.key);
    if (known === null) await deny(PHONE_NOT_PAIRED);
    else await admit(known, null);
  };

  const fresh = (): string | null =>
    stranger() ?? (joining.kind === "none" ? null : ASKED_ALREADY);

  const ask = async (asked: Ask): Promise<void> => {
    const refusal = fresh();
    if (refusal !== null) return deny(refusal);
    if (
      !(await signed(
        asked.key,
        (nonce) =>
          askMessage(options.fingerprint, sessionOf(), nonce, asked.commitment),
        asked.signature,
      ))
    )
      return deny(NOT_SIGNED);
    const asking = await devices.ask(asked.key, asked.name);
    if (asking.kind === "refused") return deny(asking.why);
    if (gone) return asking.withdraw();
    const nonce = new Uint8Array(ASK_NONCE_BYTES);
    options.random.fill(nonce);
    joining = {
      kind: "asked",
      key: asked.key,
      commitment: asked.commitment,
      nonce,
      held: asking,
    };
    await tell({ kind: "drawn", nonce: base64UrlOf(nonce) });
  };

  const unanswered = async (held: Held): Promise<void> => {
    if (joining.kind !== "shown" || joining.held !== held) return;
    withdrawn();
    await deny(UNANSWERED);
    finish(SILENT_CODE, TOLD.proveLate);
  };

  const answered = async (held: Held, verdict: AskVerdict): Promise<void> => {
    if (gone || joining.kind !== "shown" || joining.held !== held) return;
    joining = { kind: "none" };
    if (verdict.kind === "approved") return admit(verdict.device, null);
    await deny(verdict.why);
    finish(DONE_CODE, TOLD.lineDone);
  };

  const reveal = async (asked: Reveal): Promise<void> => {
    if (joining.kind !== "asked") return deny(NOTHING_ASKED);
    const { key, commitment, held } = joining;
    const theirs = fromBase64Url(asked.nonce);
    if (
      theirs === null ||
      (await commitmentOf(options.crypto, theirs)) !== commitment
    ) {
      withdrawn();
      return deny(NOT_PROMISED);
    }
    const number = await askNumberOf(
      options.crypto,
      options.fingerprint,
      sessionOf(),
      key,
      theirs,
      joining.nonce,
    );
    if (gone) return;
    joining = { kind: "shown", held };
    if (proving !== null) clock.clearTimeout(proving);
    proving = clock.setTimeout(() => {
      proving = null;
      unanswered(held).catch((error: unknown) =>
        report("closing a pairing nobody answered", error),
      );
    }, ASK_MS);
    held.show(number);
    void held.verdict
      .then((verdict) => answered(held, verdict))
      .catch((error: unknown) =>
        report("answering a phone that asked to pair", error),
      );
  };

  const cpace = async (asked: Cpace): Promise<void> => {
    const refusal = fresh();
    if (refusal !== null) return deny(refusal);
    const drawn = devices.draw();
    if (drawn.kind === "refused") return deny(drawn.why);
    const session = sessionOf();
    const share = await options.crypto.cpaceShare(
      cpaceGenerator(drawn.code, options.fingerprint, session),
    );
    const theirs = fromBase64Url(asked.share);
    const met =
      theirs === null
        ? null
        : await options.crypto.cpaceMeet(share.secret, theirs);
    if (met === null) return deny(NOT_A_SHARE);
    const mine = base64UrlOf(share.public);
    joining = {
      kind: "paced",
      drawn,
      tags: await cpaceTagsOf(
        options.crypto,
        met,
        options.fingerprint,
        session,
        asked.share,
        mine,
      ),
    };
    await tell({ kind: "cpace", share: mine });
  };

  const confirm = async (asked: Confirm): Promise<void> => {
    const refusal = stranger();
    if (refusal !== null) return deny(refusal);
    if (joining.kind !== "paced") return deny(NOTHING_ASKED);
    const { drawn, tags } = joining;
    joining = { kind: "none" };
    if (
      !(await signed(
        asked.key,
        (nonce) =>
          confirmMessage(
            options.fingerprint,
            sessionOf(),
            nonce,
            asked.confirm,
          ),
        asked.signature,
      ))
    )
      return deny(NOT_SIGNED);
    if (!sameTag(asked.confirm, tags.phone)) return deny(NOT_THE_CODE);
    const paired = await drawn.won(asked.key, asked.name);
    if (paired.kind === "refused") await deny(paired.why);
    else await admit(paired.device, tags.daemon);
  };

  const control = async (text: string): Promise<void> => {
    const asked = readLineAsk(text);
    if (asked === null) finish(BROKEN_CODE, TOLD.notAControl);
    else if (asked.kind === "request") request(asked);
    else if (asked.kind === "pair") await pair(asked);
    else if (asked.kind === "prove") await prove(asked);
    else if (asked.kind === "ask") await ask(asked);
    else if (asked.kind === "reveal") await reveal(asked);
    else if (asked.kind === "cpace") await cpace(asked);
    else if (asked.kind === "confirm") await confirm(asked);
    else {
      flights.get(asked.id)?.abort();
      // The phone counts the place as free from here on, so the door does too.
      flights.delete(asked.id);
      held -= filling.get(asked.id)?.have ?? 0;
      filling.delete(asked.id);
      dropping.delete(asked.id);
    }
  };

  const welcome = async (bytes: Uint8Array): Promise<void> => {
    const outcome = await daemonSeal(options.crypto, options.key, bytes);
    if (gone) return;
    if (outcome.kind === "refused") {
      finish(REFUSED_CODE, outcome.why);
      return;
    }
    shake = { kind: "welcomed", welcomed: outcome };
    await queued(() => carrier.send(outcome.welcome));
  };

  const opened = async (
    welcomed: Welcomed,
    bytes: Uint8Array,
  ): Promise<void> => {
    const outcome = await welcomed.finish(bytes);
    if (gone) return;
    if (outcome.kind === "refused") {
      finish(REFUSED_CODE, outcome.why);
      return;
    }
    shake = { kind: "sealed", seal: outcome.seal };
    clock.clearTimeout(opening);
    proving = clock.setTimeout(() => {
      proving = null;
      if (who.kind === "stranger") finish(SILENT_CODE, TOLD.proveLate);
    }, PROVE_MS);
    const drawn = new Uint8Array(ROUTE_NONCE_BYTES);
    options.random.fill(drawn);
    challenge = base64UrlOf(drawn);
    await tell({ kind: "challenge", nonce: challenge });
  };

  const hear = async (bytes: Uint8Array): Promise<void> => {
    if (gone) return;
    if (shake.kind === "hello") {
      await welcome(bytes);
      return;
    }
    if (shake.kind === "welcomed") {
      await opened(shake.welcomed, bytes);
      return;
    }
    const read = await readSealed(shake.seal, bytes);
    if (gone) return;
    if (read.kind === "broken") finish(BROKEN_CODE, read.why);
    else if (read.frame.kind === "control") await control(read.frame.text);
    else piece(read.frame.id, read.frame.data);
  };

  return {
    heard: (bytes) => {
      void inbound(async () => {
        await hear(bytes);
        await carrier.read(bytes.length);
      }).catch((error: unknown) => {
        report("reading a frame from a phone", error);
        finish(BROKEN_CODE, TOLD.sealBroken);
      });
    },
    ended: end,
  };
};
