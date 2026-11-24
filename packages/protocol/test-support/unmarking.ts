import type { Cryptography } from "../../world/src/index"

export const unmarking = (crypto: Cryptography): Cryptography => ({
  ...crypto,
  sealer: async (key) => {
    const real = await crypto.sealer(key)
    return { seal: (nonce, plain) => real.seal(nonce, new Uint8Array(plain.length)), open: real.open }
  },
})
