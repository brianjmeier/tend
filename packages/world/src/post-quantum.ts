import { ristretto255, ristretto255_hasher } from "@noble/curves/ed25519.js";
import { bytesToNumberLE } from "@noble/curves/utils.js";
import { ml_kem768_x25519 } from "@noble/post-quantum/hybrid.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

import { platform, systemRandom } from "./crypto";
import { KEY_SECRET_BYTES, type Cryptography, type Random } from "./index";

const ENCAPSULATION_RANDOM_BYTES = 64;

const SIGNING_RANDOM_BYTES = 32;

const SCALAR_RANDOM_BYTES = 64;

const CPACE_DST = "tend-cpace/3 ristretto255";

const SCALARS = ristretto255.Point.Fn;

const drawn = (random: Random, length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  random.fill(bytes);
  return bytes;
};

const unlessThrown = <T>(work: () => T): T | null => {
  try {
    return work();
  } catch {
    return null;
  }
};

const scalarOf = (random: Random): bigint => {
  const scalar = SCALARS.create(
    bytesToNumberLE(drawn(random, SCALAR_RANDOM_BYTES)),
  );
  return scalar === 0n ? scalarOf(random) : scalar;
};

export const cryptographyOf = (random: Random): Cryptography => ({
  mint: async (use) => {
    const secret = drawn(random, KEY_SECRET_BYTES);
    return {
      secret,
      public: (use === "agree" ? ml_kem768_x25519 : ml_dsa65).keygen(secret)
        .publicKey,
    };
  },
  encapsulate: async (publicKey) =>
    unlessThrown(() => {
      const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(
        publicKey,
        drawn(random, ENCAPSULATION_RANDOM_BYTES),
      );
      return { cipherText, secret: sharedSecret };
    }),
  decapsulate: async (secret, cipherText) =>
    unlessThrown(() => ml_kem768_x25519.decapsulate(cipherText, secret)),
  sign: async (secret, message) =>
    ml_dsa65.sign(message, ml_dsa65.keygen(secret).secretKey, {
      extraEntropy: drawn(random, SIGNING_RANDOM_BYTES),
    }),
  verify: async (publicKey, message, signature) =>
    unlessThrown(() => ml_dsa65.verify(signature, message, publicKey)) ?? false,
  nonce: async (length) => drawn(random, length),
  cpaceShare: async (generator) => {
    const scalar = scalarOf(random);
    return {
      secret: SCALARS.toBytes(scalar),
      public: ristretto255_hasher
        .hashToCurve(generator, { DST: CPACE_DST })
        .multiply(scalar)
        .toBytes(),
    };
  },
  cpaceMeet: async (secret, theirs) =>
    unlessThrown(() => {
      const met = ristretto255.Point.fromBytes(theirs).multiply(
        SCALARS.fromBytes(secret),
      );
      return met.is0() ? null : met.toBytes();
    }),
  ...platform,
});

export const systemCryptography: Cryptography = cryptographyOf(systemRandom);
