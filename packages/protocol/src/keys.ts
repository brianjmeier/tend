import {
  AGREE_PUBLIC_BYTES,
  KEY_SECRET_BYTES,
  SIGN_PUBLIC_BYTES,
  type KeyPair,
  type KeyUse,
} from "../../world/src/index";
import { isRecord, shaped, type Shaped } from "./decode";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const BASE64_URL = /^[A-Za-z0-9_-]*$/;

export const base32Of = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) >>> 0;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
};

export const fromBase32 = (text: string): Uint8Array | null => {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const letter of text) {
    const index = BASE32.indexOf(letter);
    if (index === -1) return null;
    value = ((value << 5) | index) >>> 0;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
};

export const base64UrlOf = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

export const fromBase64Url = (text: string): Uint8Array | null => {
  if (!BASE64_URL.test(text) || text.length % 4 === 1) return null;
  const binary = atob(
    text.replaceAll("-", "+").replaceAll("_", "/") +
      "=".repeat((4 - (text.length % 4)) % 4),
  );
  return Uint8Array.from(binary, (letter) => letter.charCodeAt(0));
};

export const bytesOf = (value: unknown, bytes: number): Uint8Array | null => {
  if (typeof value !== "string" || value.length !== Math.ceil((bytes * 4) / 3))
    return null;
  const decoded = fromBase64Url(value);
  return decoded?.length === bytes ? decoded : null;
};

export const isBase64UrlOf = (value: unknown, bytes: number): value is string =>
  bytesOf(value, bytes) !== null;

export type KeptKeyPair = { readonly secret: string; readonly public: string };

export const keptKeyPair = (key: KeyPair): KeptKeyPair => ({
  secret: base64UrlOf(key.secret),
  public: base64UrlOf(key.public),
});

const PUBLIC_KEY_BYTES: Readonly<Record<KeyUse, number>> = {
  agree: AGREE_PUBLIC_BYTES,
  sign: SIGN_PUBLIC_BYTES,
};

export const decodeKeyPair = (value: unknown, use: KeyUse): KeyPair | null => {
  if (!isRecord(value)) return null;
  const secret = bytesOf(value.secret, KEY_SECRET_BYTES);
  const publicKey = bytesOf(value.public, PUBLIC_KEY_BYTES[use]);
  return secret === null || publicKey === null
    ? null
    : { secret, public: publicKey };
};

export const keptKeyPairOf = (use: KeyUse): Shaped<KeyPair> =>
  shaped(
    { keyPair: use },
    (value, _where, refuse) =>
      decodeKeyPair(value, use) ?? refuse(`a kept ${use} key pair`),
  );
