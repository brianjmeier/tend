import { inflateRawSync } from "node:zlib";

import {
  packedReader,
  putTogether,
  type PackedFirst,
} from "../../../../../packages/protocol/src/packed";

/** What a phone reads from the first line of a packed stream. */
export const plainOf = (sent: Uint8Array): string => {
  const { bytes, length, values } = (packedReader()(sent) as PackedFirst)
    .packed;
  const frame = inflateRawSync(bytes);
  if (frame.length !== length)
    throw new Error(`a frame of ${frame.length} bytes says it has ${length}`);
  return putTogether({
    frame: frame.toString(),
    values: new TextDecoder().decode(values),
  });
};
