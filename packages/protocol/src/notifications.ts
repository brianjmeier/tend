import { ANDROID_ADDRESS } from "./android-alerts";
import type { Cryptography } from "../../world/src/index";
import { refined, text, union } from "./decode";
import { TendyId } from "./ids";
import { base64UrlOf, bytesOf, isBase64UrlOf } from "./keys";

export const HEARTBEAT_MS = 10_000;
export const ACTIVE_FOR_MS = 25_000;

export type PushAddress =
  | { readonly kind: "hosted"; readonly token: string; readonly key: string }
  | { readonly kind: "fcm"; readonly token: string; readonly key: string }
  | { readonly kind: "apns"; readonly token: string; readonly key: string };
export type PushChoice = PushAddress | { readonly kind: "off" };

const key = refined(text, (value) =>
  isBase64UrlOf(value, 32) ? null : "a notification key is 32 bytes",
);
export const pushChoice = union<PushChoice>({
  off: {},
  hosted: {
    key,
    token: refined(text, (value) =>
      ANDROID_ADDRESS.test(value) ? null : "invalid Android alert address",
    ),
  },
  fcm: {
    key,
    token: refined(text, (value) =>
      /^[a-zA-Z0-9_:.-]{1,4096}$/.test(value)
        ? null
        : "invalid Android push token",
    ),
  },
  apns: {
    key,
    token: refined(text, (value) =>
      /^(?:[a-f0-9]{2}){1,512}$/.test(value)
        ? null
        : "invalid Apple push token",
    ),
  },
});

const encoder = new TextEncoder();
const purpose = encoder.encode("Tend: phone notification routing v1");
const NONCE = 12;
const PADDED = 128;
const TAG = 16;

export const pushKey = async (
  crypto: Cryptography,
  secret: Uint8Array,
  device: string,
): Promise<string> =>
  base64UrlOf(await crypto.derive(secret, encoder.encode(device), purpose, 32));

export const sealTicket = async (
  world: { crypto: Cryptography },
  key: string,
  tendy: TendyId,
): Promise<string> => {
  const raw = bytesOf(key, 32);
  if (raw === null) throw new Error("Invalid push key");
  const nonce = await world.crypto.nonce(NONCE);
  const sealed = await world.crypto.sealer(raw);
  const ticket = await sealed.seal(nonce, encoder.encode(tendy.padEnd(PADDED)));
  return base64UrlOf(new Uint8Array([...nonce, ...ticket]));
};

export const openTicket = async (
  crypto: Cryptography,
  key: string,
  ticket: string,
): Promise<TendyId | null> => {
  const raw = bytesOf(key, 32);
  const bytes = bytesOf(ticket, NONCE + PADDED + TAG);
  if (raw === null || bytes === null) return null;
  const sealed = await crypto.sealer(raw);
  const plain = await sealed.open(bytes.slice(0, NONCE), bytes.slice(NONCE));
  if (plain === null) return null;
  const read = TendyId.parse(new TextDecoder().decode(plain).trimEnd());
  return read.kind === "id" ? read.id : null;
};
