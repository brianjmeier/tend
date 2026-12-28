import { message, variants, type MessageOf } from "./message";
import {
  at,
  decodeWith,
  flag,
  list,
  nullable,
  refined,
  struct,
  text,
  union,
  whole,
  words,
  type Shaped,
} from "./decode";
import { isRouteId, isRouteNonce, ROUTE_PIPE_BACKLOG_BOUND } from "./relay";
import { base64UrlOf, isBase64UrlOf } from "./keys";
import {
  CPACE_SHARE_BYTES,
  SIGNATURE_BYTES,
  SIGN_PUBLIC_BYTES,
  type Cryptography,
} from "../../world/src/index";
import { relayHere } from "./relay-here";
import {
  encodePlainChunk,
  encodePlainControl,
  SEAL_FINGERPRINT,
  SEAL_FRAME_BOUND,
  SEAL_MARK_BYTES,
} from "./seal";
import type { ProcedureName } from "./procedures";
import type { JobId } from "./ids";
import type { TendJob } from "./settings";

export const LINE_CHUNK_HEADER_BYTES = 5;
export const LINE_PIECE_BYTES = 1024 * 1024;
export const LINE_REQUEST_BYTES_BOUND =
  ROUTE_PIPE_BACKLOG_BOUND - LINE_PIECE_BYTES;
export const LINE_ID_LIMIT = 2 ** 32;
export const LINE_PATH_BOUND = 2048;
export const DOOR_REQUESTS = 16;
export const PROVE_MS = 30_000;
export const ASK_MS = 120_000;
export const ASK_NONCE_BYTES = 32;
export const ASK_NUMBER_DIGITS = 6;

export const DEVICE_NAME_BOUND = 64;
export const PAIRING_CODE_LETTERS = 8;
export const PAIRING_MINUTES = 10;
export const PAIRING_CODE = /^[A-Z2-7]{8}$/;
export const DEVICE_NAME_WORDS =
  "a phone's name holds no control or direction characters: name the phone again in letters, digits and spaces";

export type LineMethod = "GET" | "POST";

const MAY_NOT_CALL = " is not one a phone may call";

export const mayNotCall = (name: string): string => `${name}${MAY_NOT_CALL}`;

export const refusedAtTheDoor = (why: string): boolean =>
  why.length > MAY_NOT_CALL.length &&
  why === mayNotCall(why.slice(0, why.length - MAY_NOT_CALL.length));

export const PHONE_UNPAIRED = "it has not been paired with the computer";
export const PHONE_REVOKED = "this pairing was revoked";
export const PHONE_NOT_PAIRED = "this pairing was revoked or never made";
export const NOT_THE_CODE = "that is not the current pairing code";

export const notPairedHere = (why: string): boolean =>
  why === PHONE_UNPAIRED || why === PHONE_REVOKED || why === PHONE_NOT_PAIRED;

export const PHONE_CALLS: ReadonlySet<ProcedureName> = new Set<ProcedureName>([
  "tendies.list",
  "tendies.state",
  "boards.phonePage",
  "boards.pageFile",
  "tendies.transcript",
  "tendies.above",
  "tendies.find",
  "tendies.whole",
  "tendies.draft",
  "tendies.heldDraft",
  "tendies.sent",
  "asks.list",
  "code.review",
  "code.decide",
  "tendies.say",
  "tendies.begin",
  "tendies.card",
  "tendies.steer",
  "tendies.keepDraft",
  "tendies.replaceDraft",
  "tendies.stop",
  "files.begin",
  "files.append",
  "files.complete",
  "files.stop",
  "files.discard",
  "asks.answer",
  "asks.answeredFrom",
  "asks.dismiss",
  "comments.send",
  "comments.reply",
  "comments.resolve",
  "comments.delete",
  "comments.clear",
  "phone.push",
  "phone.say",
  "phone.errands",
  "phone.errandEnded",
  "person.activity",
  "shares.receive",
  "shares.begin",
  "shares.append",
  "shares.complete",
  "shares.stop",
  "shares.media",
  "phone.unpair",
  "stored.read",
  "stored.write",
  "stored.next",
  "tendies.hosting",
  "resources.read",
  "tendy.options",
  "tendy.pick",
  "tendies.picks",
  "tendies.pin",
  "tendies.unpin",
  "models.recents",
  "models.recent",
  "models.askAgain",
  "gardens.press",
  "settings.list",
  "settings.change",
  "models.startsOn",
  "tendies.start",
  "folders.list",
  "folders.look",
]);

export const PHONE_JOBS: readonly TendJob[] = ["safety"];

export const isPhoneJob = (job: JobId): boolean =>
  PHONE_JOBS.some((one) => one === job);

export const DATA_STREAM = "/v1/data/stream";
/** Not in the wire's mark: a computer from before it answers 404, and the phone asks for the plain stream. So what it carries never changes; another shape takes another path. */
export const PACKED_DATA_STREAM = "/v1/data/stream/packed";

export const PHONE_STREAMS: readonly (readonly [LineMethod, string])[] = [
  ["GET", DATA_STREAM],
  ["POST", "/v1/live"],
];

export type DeviceKey = string;

export type LineAsk =
  | {
      readonly kind: "request";
      readonly id: number;
      readonly method: LineMethod;
      readonly path: string;
      readonly bytes: number;
    }
  | { readonly kind: "abort"; readonly id: number }
  | {
      readonly kind: "pair";
      readonly code: string;
      readonly key: DeviceKey;
      readonly name: string;
      readonly signature: string;
    }
  | {
      readonly kind: "prove";
      readonly key: DeviceKey;
      readonly signature: string;
    }
  | {
      readonly kind: "ask";
      readonly key: DeviceKey;
      readonly name: string;
      readonly commitment: string;
      readonly signature: string;
    }
  | { readonly kind: "reveal"; readonly nonce: string }
  | { readonly kind: "cpace"; readonly share: string }
  | {
      readonly kind: "confirm";
      readonly key: DeviceKey;
      readonly name: string;
      readonly confirm: string;
      readonly signature: string;
    };

export type LineTold =
  | { readonly kind: "answer"; readonly id: number; readonly status: number }
  | { readonly kind: "end"; readonly id: number }
  | { readonly kind: "cut"; readonly id: number; readonly why: string }
  | { readonly kind: "challenge"; readonly nonce: string }
  | {
      readonly kind: "admitted";
      readonly device: string;
      readonly name: string;
      readonly confirm: string | null;
    }
  | { readonly kind: "denied"; readonly why: string }
  | { readonly kind: "drawn"; readonly nonce: string }
  | { readonly kind: "cpace"; readonly share: string };

const lineId: Shaped<number> = refined(whole, (id) =>
  id < LINE_ID_LIMIT ? null : "an id of a line is below 2^32",
);

const path: Shaped<string> = refined(text, (said) =>
  said.startsWith("/") && said.length <= LINE_PATH_BOUND
    ? null
    : "a path starts with / and is at most 2048 characters",
);

const requestBytes: Shaped<number> = refined(whole, (bytes) =>
  bytes <= LINE_REQUEST_BYTES_BOUND
    ? null
    : `a request carries at most ${LINE_REQUEST_BYTES_BOUND} bytes`,
);

const status: Shaped<number> = refined(whole, (code) =>
  code >= 100 && code <= 599 ? null : "a status is between 100 and 599",
);

export const deviceKey: Shaped<DeviceKey> = refined(text, (said) =>
  isBase64UrlOf(said, SIGN_PUBLIC_BYTES)
    ? null
    : `a phone's key is ${SIGN_PUBLIC_BYTES} bytes in base64url`,
);

const signature: Shaped<string> = refined(text, (said) =>
  isBase64UrlOf(said, SIGNATURE_BYTES)
    ? null
    : `a signature is ${SIGNATURE_BYTES} bytes in base64url`,
);

const deviceName: Shaped<string> = refined(text, (said) =>
  said.trim() !== "" && said.length <= DEVICE_NAME_BOUND
    ? null
    : `a phone's name is 1 to ${DEVICE_NAME_BOUND} characters`,
);

export const deviceNameRefusal = (name: string): string | null =>
  /\p{C}/u.test(name) ? DEVICE_NAME_WORDS : null;

const pairingCode: Shaped<string> = refined(text, (said) =>
  said.length <= 64 ? null : "a pairing code is short",
);

const nonce: Shaped<string> = refined(text, (said) =>
  isRouteNonce(said) ? null : "a nonce is 43 base64url letters",
);

const bytes32 = (what: string): Shaped<string> =>
  refined(text, (said) =>
    isBase64UrlOf(said, 32) ? null : `${what} is 32 bytes in base64url`,
  );

const share: Shaped<string> = refined(text, (said) =>
  isBase64UrlOf(said, CPACE_SHARE_BYTES)
    ? null
    : `a share is ${CPACE_SHARE_BYTES} bytes in base64url`,
);

export const lineAsk = union<LineAsk>({
  request: {
    id: lineId,
    method: words<LineMethod>(["GET", "POST"]),
    path,
    bytes: requestBytes,
  },
  abort: { id: lineId },
  pair: { code: pairingCode, key: deviceKey, name: deviceName, signature },
  prove: { key: deviceKey, signature },
  ask: {
    key: deviceKey,
    name: deviceName,
    commitment: bytes32("a commitment"),
    signature,
  },
  reveal: { nonce: bytes32("a nonce") },
  cpace: { share },
  confirm: {
    key: deviceKey,
    name: deviceName,
    confirm: bytes32("a confirmation"),
    signature,
  },
});

export const lineTold = union<LineTold>({
  answer: { id: lineId, status },
  end: { id: lineId },
  cut: { id: lineId, why: text },
  challenge: { nonce },
  admitted: {
    device: text,
    name: text,
    confirm: nullable(bytes32("a confirmation")),
  },
  denied: { why: text },
  drawn: { nonce: bytes32("a nonce") },
  cpace: { share },
});

export const pairMessage = (
  fingerprint: string,
  session: string,
  code: string,
  challenge: string,
): Uint8Array =>
  new TextEncoder().encode(
    `tend-phone-pair/3.${fingerprint}.${session}.${code}.${challenge}`,
  );

export const proveMessage = (
  fingerprint: string,
  session: string,
  challenge: string,
): Uint8Array =>
  new TextEncoder().encode(
    `tend-phone-line/3.${fingerprint}.${session}.${challenge}`,
  );

export const askMessage = (
  fingerprint: string,
  session: string,
  challenge: string,
  commitment: string,
): Uint8Array =>
  new TextEncoder().encode(
    `tend-phone-ask/3.${fingerprint}.${session}.${challenge}.${commitment}`,
  );

export const confirmMessage = (
  fingerprint: string,
  session: string,
  challenge: string,
  confirm: string,
): Uint8Array =>
  new TextEncoder().encode(
    `tend-phone-cpace/3.${fingerprint}.${session}.${challenge}.${confirm}`,
  );

const COMMIT_LABEL = "tend-phone-commit/3";
const NUMBER_LABEL = "tend-phone-number/3";
const CPACE_LABEL = "tend-cpace/3";
const CONFIRM_LABEL = "tend-cpace-confirm/3";

export const PAIRING_LABELS: readonly string[] = [
  COMMIT_LABEL,
  NUMBER_LABEL,
  CPACE_LABEL,
  CONFIRM_LABEL,
];

const encoder = new TextEncoder();

const lengthed = (...parts: readonly string[]): Uint8Array<ArrayBuffer> => {
  const encoded = parts.map((part) => encoder.encode(part));
  const out = new Uint8Array(
    encoded.reduce((total, part) => total + 4 + part.length, 0),
  );
  const view = new DataView(out.buffer);
  encoded.reduce((at, part) => {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    return at + 4 + part.length;
  }, 0);
  return out;
};

export const commitmentOf = async (
  crypto: Pick<Cryptography, "digest">,
  nonce: Uint8Array,
): Promise<string> =>
  base64UrlOf(await crypto.digest(lengthed(COMMIT_LABEL, base64UrlOf(nonce))));

export const askNumberOf = async (
  crypto: Pick<Cryptography, "derive" | "digest">,
  fingerprint: string,
  session: string,
  key: DeviceKey,
  phoneNonce: Uint8Array,
  daemonNonce: Uint8Array,
): Promise<string> => {
  const drawn = await crypto.derive(
    lengthed(base64UrlOf(phoneNonce), base64UrlOf(daemonNonce)),
    await crypto.digest(lengthed(key)),
    lengthed(NUMBER_LABEL, fingerprint, session),
    8,
  );
  const whole =
    new DataView(drawn.buffer, drawn.byteOffset, 8).getBigUint64(0) %
    10n ** BigInt(ASK_NUMBER_DIGITS);
  return whole.toString().padStart(ASK_NUMBER_DIGITS, "0");
};

export const cpaceGenerator = (
  code: string,
  fingerprint: string,
  session: string,
): Uint8Array => lengthed(CPACE_LABEL, code, fingerprint, session);

export type CpaceTags = { readonly phone: string; readonly daemon: string };

export const cpaceTagsOf = async (
  crypto: Pick<Cryptography, "derive" | "digest">,
  met: Uint8Array,
  fingerprint: string,
  session: string,
  phoneShare: string,
  daemonShare: string,
): Promise<CpaceTags> => {
  const tags = await crypto.derive(
    met,
    await crypto.digest(
      lengthed(fingerprint, session, phoneShare, daemonShare),
    ),
    lengthed(CONFIRM_LABEL),
    64,
  );
  return {
    phone: base64UrlOf(tags.subarray(0, 32)),
    daemon: base64UrlOf(tags.subarray(32)),
  };
};

export const sameTag = (one: string, other: string): boolean => {
  if (one.length !== other.length) return false;
  let differ = 0;
  for (let at = 0; at < one.length; at += 1)
    differ |= one.charCodeAt(at) ^ other.charCodeAt(at);
  return differ === 0;
};

export const PAIR_SCHEME = "tend:";

export type PairingLink = {
  readonly relay: string;
  readonly route: string;
  readonly code: string;
  readonly seal: string;
};

export const pairingLinkOf = (link: PairingLink): string => {
  const query = new URLSearchParams({
    relay: link.relay,
    route: link.route,
    code: link.code,
    seal: link.seal,
  });
  return `${PAIR_SCHEME}//pair?${query.toString()}`;
};

export const RELAY_IN_THE_CLEAR =
  "plain http would carry the line in the clear, so it is taken only for a relay on this machine (127.0.0.1, ::1 or localhost): write the relay's https address instead, such as https://relay.example";

export const RELAY_WORDS =
  "the relay's address is an http or https address with no path, such as https://relay.example";

const ON_THIS_MACHINE = ["127.0.0.1", "[::1]", "localhost"];

export const relayOriginRefusal = (value: unknown): string | null => {
  if (typeof value !== "string" || !URL.canParse(value)) return RELAY_WORDS;
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  )
    return RELAY_WORDS;
  return url.protocol === "http:" && !ON_THIS_MACHINE.includes(url.hostname)
    ? RELAY_IN_THE_CLEAR
    : null;
};

const isRelayOrigin = (said: string): boolean =>
  relayOriginRefusal(said) === null && new URL(said).origin === said;

export type PairingPlace = Pick<PairingLink, "relay" | "route" | "seal">;

export const isPairingPlace = (place: PairingPlace): boolean =>
  isRelayOrigin(place.relay) &&
  isRouteId(place.route) &&
  SEAL_FINGERPRINT.test(place.seal);

type ParsedPairingUrl = Pick<
  URL,
  "protocol" | "host" | "pathname" | "searchParams"
>;

const isPairAddress = (url: ParsedPairingUrl): boolean => {
  if (url.protocol !== PAIR_SCHEME) return false;
  if (url.host === "pair") return url.pathname === "" || url.pathname === "/";
  return (
    url.host === "" && (url.pathname === "//pair" || url.pathname === "//pair/")
  );
};

export const readPairingUrl = (url: ParsedPairingUrl): PairingLink | null => {
  if (!isPairAddress(url)) return null;
  const read = (name: string): string => url.searchParams.get(name) ?? "";
  const link: PairingLink = {
    relay: read("relay"),
    route: read("route"),
    code: read("code"),
    seal: read("seal"),
  };
  return isPairingPlace(link) && PAIRING_CODE.test(link.code) ? link : null;
};

export const readPairingLink = (said: string): PairingLink | null => {
  let url: URL;
  try {
    url = new URL(said);
  } catch {
    return null;
  }
  return readPairingUrl(url);
};

export const PHONE_ON_SETTING = "phone.on";
export const PHONE_RELAY_SETTING = "phone.relay";

export type PhoneOn = { readonly machine: string };
export const phoneOn = struct<PhoneOn>({ machine: text });

export type DeviceOn = { readonly machine: string; readonly device: string };
export const deviceOn = struct<DeviceOn>({ machine: text, device: text });

export type PhoneLine = MessageOf<typeof phoneLine>;
export const phoneLine = variants({
  off: {},
  "no-relay": {},
  "unusable-relay": { why: text },
  dialling: { attempt: whole, why: nullable(text) },
  refused: { why: text },
  taken: {},
  failed: { why: text },
  up: {},
});

export type PhoneDevice = MessageOf<typeof phoneDevice>;
export const phoneDevice = message({
  id: text,
  name: text,
  paired: at,
  seen: at,
});

export type Pairing = MessageOf<typeof pairing>;
export const pairing = message({ code: text, link: text, ends: at });

export type CodeEnded = MessageOf<typeof codeEnded>;
export const codeEnded = variants({
  used: { device: text },
  spent: { tries: whole },
  expired: {},
});

export type PhoneAsk = MessageOf<typeof phoneAsk>;
export const phoneAsk = message({
  id: text,
  name: text,
  number: text,
  ends: at,
});

export type AskOn = { readonly machine: string; readonly ask: string };
export const askOn = struct<AskOn>({ machine: text, ask: text });

export type PhoneShown = MessageOf<typeof phoneShown>;
export const phoneShown = message({
  on: flag,
  relay: text,
  line: phoneLine,
  devices: list(phoneDevice),
  pairing: nullable(pairing),
  ended: nullable(codeEnded),
  ask: nullable(phoneAsk),
  relayHere,
});

const readJson = (said: string): unknown => {
  try {
    return JSON.parse(said);
  } catch {
    return undefined;
  }
};

export const readLineAsk = (said: string): LineAsk | null => {
  const read = decodeWith(lineAsk, readJson(said));
  return read.kind === "decoded" ? read.value : null;
};

export const readLineTold = (said: string): LineTold | null => {
  const read = decodeWith(lineTold, readJson(said));
  return read.kind === "decoded" ? read.value : null;
};

export const lineControl = (said: LineAsk | LineTold): Uint8Array =>
  encodePlainControl(JSON.stringify(said));

export const linePieces = (
  id: number,
  bytes: Uint8Array,
): readonly Uint8Array[] => {
  const room =
    Math.min(LINE_PIECE_BYTES - SEAL_MARK_BYTES, SEAL_FRAME_BOUND) -
    LINE_CHUNK_HEADER_BYTES;
  const pieces: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += room)
    pieces.push(encodePlainChunk(id, bytes.subarray(at, at + room)));
  return pieces;
};
