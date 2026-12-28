import {
  AGREE_CIPHER_BYTES,
  AGREE_PUBLIC_BYTES,
  type Cryptography,
  type KeyPair,
  type Sealer,
} from "../../world/src/index";
import { isRecord } from "./decode";
import { base32Of, base64UrlOf, fromBase32 } from "./keys";
import { ROUTE_FRAME_BOUND } from "./relay";

export const SEAL_VERSION = 3;
export const SEAL_TAG_BYTES = 16;
export const SEAL_STEPS = [256, 1024, 4096] as const;
export const SEAL_STEP_ABOVE = 16 * 1024;
export const SEAL_MARK_BYTES = 1;
const PADDED_BOUND = ROUTE_FRAME_BOUND - SEAL_TAG_BYTES;
export const SEAL_FRAME_BOUND = PADDED_BOUND - SEAL_MARK_BYTES;
export const SEAL_FINGERPRINT_BYTES = 20;
export const SEAL_FINGERPRINT = /^[a-z2-7]{32}$/;

export const SEAL_HELLO_BYTES = 1 + AGREE_PUBLIC_BYTES + SEAL_FINGERPRINT_BYTES;
export const SEAL_WELCOME_BYTES = 1 + AGREE_PUBLIC_BYTES + AGREE_CIPHER_BYTES;
export const SEAL_FINISH_BYTES = 1 + AGREE_CIPHER_BYTES;
const NONCE_BYTES = 12;
const KEY_BYTES = 32;
const INFO = new TextEncoder().encode(`tend seal v${SEAL_VERSION}`);
const END_MARK = 0x80;
const KIND_CONTROL = 0;
const KIND_CHUNK = 1;
const CHUNK_HEADER_BYTES = 1 + 4;

export type Seal = {
  readonly session: string;
  seal(plain: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
  open(sealed: Uint8Array): Promise<Uint8Array>;
};

type SealOpenBreak =
  | "a frame larger than the seal carries"
  | "a frame too short to be sealed"
  | "a frame that is not the next one from the other end"
  | "a frame with no end mark";

export type SealBreak =
  | SealOpenBreak
  | "that is not a daemon's fingerprint"
  | "this hello was already finished"
  | "not a welcome this seal knows"
  | "the welcome is another daemon's"
  | "the welcome's key or secret is not one";

const NOT_A_FRAME = "a frame that is not one";

export type SealReadBroken =
  `The seal is broken: ${SealOpenBreak}.` | typeof NOT_A_FRAME;

export type SealRefusal =
  | "not a hello this seal knows"
  | "the phone expects another daemon"
  | "the hello's key is not one"
  | "not a finish this seal knows";

export class SealBroken extends Error {
  constructor(why: SealBreak) {
    super(`The seal is broken: ${why}.`);
    this.name = "SealBroken";
  }
}

class SealOpenBroken extends SealBroken {
  readonly words: SealReadBroken;
  constructor(why: SealOpenBreak) {
    super(why);
    this.words = `The seal is broken: ${why}.`;
  }
}

export const concat = (
  ...parts: readonly Uint8Array[]
): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const sameBytes = (one: Uint8Array, other: Uint8Array): boolean => {
  if (one.length !== other.length) return false;
  let differ = 0;
  for (let at = 0; at < one.length; at += 1) differ |= one[at]! ^ other[at]!;
  return differ === 0;
};

const fingerprintBytes = async (
  crypto: Cryptography,
  publicKey: Uint8Array,
): Promise<Uint8Array> =>
  (await crypto.digest(publicKey)).subarray(0, SEAL_FINGERPRINT_BYTES);

export const sealFingerprint = async (
  crypto: Cryptography,
  publicKey: Uint8Array,
): Promise<string> => base32Of(await fingerprintBytes(crypto, publicKey));

const nonceFor = (counter: bigint): Uint8Array => {
  const nonce = new Uint8Array(NONCE_BYTES);
  new DataView(nonce.buffer).setBigUint64(4, counter);
  return nonce;
};

type Side = "daemon" | "phone";

type Sealers = {
  readonly send: Sealer;
  readonly hear: Sealer;
  readonly session: string;
};

type Secrets = { readonly toPhone: Uint8Array; readonly toDaemon: Uint8Array };

const sealersFor = async (
  crypto: Cryptography,
  side: Side,
  secrets: Secrets,
  transcript: Uint8Array,
): Promise<Sealers> => {
  const keys = await crypto.derive(
    concat(secrets.toPhone, secrets.toDaemon),
    await crypto.digest(transcript),
    INFO,
    3 * KEY_BYTES,
  );
  const phoneToDaemon = await crypto.sealer(keys.subarray(0, KEY_BYTES));
  const daemonToPhone = await crypto.sealer(
    keys.subarray(KEY_BYTES, 2 * KEY_BYTES),
  );
  const session = base64UrlOf(keys.subarray(2 * KEY_BYTES));
  return side === "daemon"
    ? { send: daemonToPhone, hear: phoneToDaemon, session }
    : { send: phoneToDaemon, hear: daemonToPhone, session };
};

const paddedBytes = (plain: number): number =>
  SEAL_STEPS.find((step) => plain + SEAL_MARK_BYTES <= step) ??
  Math.min(
    Math.ceil((plain + SEAL_MARK_BYTES) / SEAL_STEP_ABOVE) * SEAL_STEP_ABOVE,
    PADDED_BOUND,
  );

const padded = (plain: Uint8Array): Uint8Array => {
  const out = new Uint8Array(paddedBytes(plain.length));
  out.set(plain);
  out[plain.length] = END_MARK;
  return out;
};

const unpadded = (bytes: Uint8Array): Uint8Array | null => {
  let mark = bytes.length - 1;
  while (mark >= 0 && bytes[mark] === 0) mark -= 1;
  return mark >= 0 && bytes[mark] === END_MARK ? bytes.subarray(0, mark) : null;
};

type Counted = Pick<Seal, "seal" | "open">;

const countedOf = (sealers: Sealers): Counted => {
  let sent = 0n;
  let heard = 0n;
  return {
    seal: async (plain) => {
      const nonce = nonceFor(sent);
      sent += 1n;
      return sealers.send.seal(nonce, plain);
    },
    open: async (sealed) => {
      if (sealed.length < SEAL_TAG_BYTES)
        throw new SealOpenBroken("a frame too short to be sealed");
      if (sealed.length > ROUTE_FRAME_BOUND)
        throw new SealOpenBroken("a frame larger than the seal carries");
      const plain = await sealers.hear.open(nonceFor(heard), sealed);
      if (plain === null)
        throw new SealOpenBroken(
          "a frame that is not the next one from the other end",
        );
      heard += 1n;
      return plain;
    },
  };
};

const sealOf = (session: string, counted: Counted): Seal => ({
  session,
  seal: async (plain) => {
    if (plain.length > SEAL_FRAME_BOUND)
      throw new SealBroken("a frame larger than the seal carries");
    return counted.seal(padded(plain));
  },
  open: async (sealed) => {
    const plain = unpadded(await counted.open(sealed));
    if (plain === null) throw new SealOpenBroken("a frame with no end mark");
    return plain;
  },
});

export type DaemonSealed =
  | { readonly kind: "opened"; readonly seal: Seal }
  | { readonly kind: "refused"; readonly why: SealRefusal };

export type DaemonWelcome =
  | {
      readonly kind: "welcomed";
      readonly welcome: Uint8Array;
      finish(finished: Uint8Array): Promise<DaemonSealed>;
    }
  | { readonly kind: "refused"; readonly why: SealRefusal };

export type Welcomed = Extract<DaemonWelcome, { readonly kind: "welcomed" }>;

export const daemonSeal = async (
  crypto: Cryptography,
  key: KeyPair,
  hello: Uint8Array,
): Promise<DaemonWelcome> => {
  if (hello.length !== SEAL_HELLO_BYTES || hello[0] !== SEAL_VERSION)
    return { kind: "refused", why: "not a hello this seal knows" };
  if (
    !sameBytes(
      await fingerprintBytes(crypto, key.public),
      hello.subarray(1 + AGREE_PUBLIC_BYTES),
    )
  )
    return { kind: "refused", why: "the phone expects another daemon" };
  const toPhone = await crypto.encapsulate(
    hello.subarray(1, 1 + AGREE_PUBLIC_BYTES),
  );
  if (toPhone === null)
    return { kind: "refused", why: "the hello's key is not one" };
  const welcome = concat(
    Uint8Array.of(SEAL_VERSION),
    key.public,
    toPhone.cipherText,
  );
  return {
    kind: "welcomed",
    welcome,
    finish: async (finished) => {
      const toDaemon =
        finished.length === SEAL_FINISH_BYTES && finished[0] === SEAL_VERSION
          ? await crypto.decapsulate(key.secret, finished.subarray(1))
          : null;
      if (toDaemon === null)
        return { kind: "refused", why: "not a finish this seal knows" };
      const sealers = await sealersFor(
        crypto,
        "daemon",
        { toPhone: toPhone.secret, toDaemon },
        concat(hello, welcome, finished),
      );
      return {
        kind: "opened",
        seal: sealOf(sealers.session, countedOf(sealers)),
      };
    },
  };
};

export type PhoneFinished = {
  readonly finished: Uint8Array<ArrayBuffer>;
  readonly seal: Seal;
};

export type PhoneHello = {
  readonly hello: Uint8Array<ArrayBuffer>;
  finish(welcome: Uint8Array): Promise<PhoneFinished>;
};

export const phoneHello = async (
  crypto: Cryptography,
  fingerprint: string,
): Promise<PhoneHello> => {
  const expected = SEAL_FINGERPRINT.test(fingerprint)
    ? fromBase32(fingerprint)
    : null;
  if (expected === null || expected.length !== SEAL_FINGERPRINT_BYTES)
    throw new SealBroken("that is not a daemon's fingerprint");
  const oneTime = await crypto.mint("agree");
  const hello = concat(Uint8Array.of(SEAL_VERSION), oneTime.public, expected);
  let spent = false;
  return {
    hello,
    finish: async (welcome) => {
      if (spent) throw new SealBroken("this hello was already finished");
      spent = true;
      if (welcome.length !== SEAL_WELCOME_BYTES || welcome[0] !== SEAL_VERSION)
        throw new SealBroken("not a welcome this seal knows");
      const daemonKey = welcome.subarray(1, 1 + AGREE_PUBLIC_BYTES);
      if (!sameBytes(await fingerprintBytes(crypto, daemonKey), expected))
        throw new SealBroken("the welcome is another daemon's");
      const toPhone = await crypto.decapsulate(
        oneTime.secret,
        welcome.subarray(1 + AGREE_PUBLIC_BYTES),
      );
      const toDaemon = await crypto.encapsulate(daemonKey);
      if (toPhone === null || toDaemon === null)
        throw new SealBroken("the welcome's key or secret is not one");
      const finish = concat(Uint8Array.of(SEAL_VERSION), toDaemon.cipherText);
      const sealers = await sealersFor(
        crypto,
        "phone",
        { toPhone, toDaemon: toDaemon.secret },
        concat(hello, welcome, finish),
      );
      return {
        finished: finish,
        seal: sealOf(sealers.session, countedOf(sealers)),
      };
    },
  };
};

export type PlainFrame =
  | { readonly kind: "control"; readonly text: string }
  | { readonly kind: "chunk"; readonly id: number; readonly data: Uint8Array };

export const encodePlainControl = (text: string): Uint8Array =>
  concat(Uint8Array.of(KIND_CONTROL), new TextEncoder().encode(text));

export const encodePlainChunk = (id: number, data: Uint8Array): Uint8Array => {
  const frame = new Uint8Array(CHUNK_HEADER_BYTES + data.length);
  frame[0] = KIND_CHUNK;
  new DataView(frame.buffer).setUint32(1, id);
  frame.set(data, CHUNK_HEADER_BYTES);
  return frame;
};

const controlText = (bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

export const decodePlain = (frame: Uint8Array): PlainFrame | null => {
  if (frame[0] === KIND_CONTROL) {
    const text = controlText(frame.subarray(1));
    return text === null ? null : { kind: "control", text };
  }
  if (frame[0] === KIND_CHUNK && frame.length >= CHUNK_HEADER_BYTES) {
    return {
      kind: "chunk",
      id: new DataView(frame.buffer, frame.byteOffset + 1, 4).getUint32(0),
      data: frame.subarray(CHUNK_HEADER_BYTES),
    };
  }
  return null;
};

export type ControlHead = Readonly<Record<string, unknown>> & {
  readonly t: string;
};

export const controlHeadOf = (text: string): ControlHead | null => {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) && typeof value.t === "string"
      ? (value as ControlHead)
      : null;
  } catch {
    return null;
  }
};

export type SealedRead =
  | { readonly kind: "frame"; readonly frame: PlainFrame }
  | { readonly kind: "broken"; readonly why: SealReadBroken };

export const readSealed = async (
  seal: Seal,
  sealed: Uint8Array,
): Promise<SealedRead> => {
  try {
    const frame = decodePlain(await seal.open(sealed));
    return frame === null
      ? { kind: "broken", why: NOT_A_FRAME }
      : { kind: "frame", frame };
  } catch (error) {
    if (error instanceof SealOpenBroken)
      return { kind: "broken", why: error.words };
    throw error;
  }
};
