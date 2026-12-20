import type { Cryptography } from "../../world/src/index";

export const unmarking = (crypto: Cryptography): Cryptography => ({
  ...crypto,
  sealer: async (key) => {
    const real = await crypto.sealer(key);
    return {
      seal: (nonce, plain) =>
        real.seal(
          nonce,
          plain.map((byte) => (byte === 0x80 ? 0x81 : byte)),
        ),
      open: real.open,
    };
  },
});
