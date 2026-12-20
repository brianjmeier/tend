import type { Random, Sealer, Verifying } from "./index";

const MOST_RANDOM_AT_ONCE = 65_536;

export const systemRandom: Random = {
  fill: (bytes) => {
    for (let at = 0; at < bytes.length; at += MOST_RANDOM_AT_ONCE) {
      crypto.getRandomValues(bytes.subarray(at, at + MOST_RANDOM_AT_ONCE));
    }
  },
};

const owned = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
};

const sealerOf = (key: CryptoKey): Sealer => ({
  seal: async (nonce, plain) =>
    new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: owned(nonce) },
        key,
        owned(plain),
      ),
    ),
  open: async (nonce, sealed) => {
    try {
      return new Uint8Array(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: owned(nonce) },
          key,
          owned(sealed),
        ),
      );
    } catch {
      return null;
    }
  },
});

export const platform = {
  digest: async (bytes: Uint8Array): Promise<Uint8Array> =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", owned(bytes))),
  derive: async (
    secret: Uint8Array,
    salt: Uint8Array,
    info: Uint8Array,
    length: number,
  ): Promise<Uint8Array> => {
    const key = await crypto.subtle.importKey(
      "raw",
      owned(secret),
      "HKDF",
      false,
      ["deriveBits"],
    );
    return new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: owned(salt), info: owned(info) },
        key,
        length * 8,
      ),
    );
  },
  sealer: async (key: Uint8Array): Promise<Sealer> =>
    sealerOf(
      await crypto.subtle.importKey("raw", owned(key), "AES-GCM", false, [
        "encrypt",
        "decrypt",
      ]),
    ),
};

const ML_DSA_65 = { name: "ML-DSA-65" };

export const systemVerifying: Verifying = {
  digest: platform.digest,
  verify: async (publicKey, message, signature) => {
    try {
      const key = await crypto.subtle.importKey(
        "raw-public" as "raw",
        owned(publicKey),
        ML_DSA_65,
        false,
        ["verify"],
      );
      return await crypto.subtle.verify(
        ML_DSA_65,
        key,
        owned(signature),
        owned(message),
      );
    } catch {
      return false;
    }
  },
};
