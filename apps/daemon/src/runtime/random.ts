import { randomBytes } from "node:crypto"

export type RandomSource = (bytes: number) => Uint8Array

export const secureRandom: RandomSource = (bytes) =>
  new Uint8Array(randomBytes(bytes))
