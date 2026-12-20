import { decodeWith, type Decoder } from "../src/decode";

export const decoded = <T>(decoder: Decoder<T>, value: unknown): T => {
  const read = decodeWith(decoder, value);
  if (read.kind === "refused")
    throw new Error(`what came back does not decode: ${read.why}`);
  return read.value;
};
