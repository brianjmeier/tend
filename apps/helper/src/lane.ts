import type { Lane } from "../../../packages/pipe/src/index";
import type { Wire } from "../../../packages/world/src/index";

const carried = async (
  from: AsyncIterable<Uint8Array>,
  wire: Wire,
): Promise<void> => {
  for await (const chunk of from) {
    if (!(await wire.write(chunk))) break;
  }
  await wire.end();
};

const heard = async (
  wire: Wire,
  write: (bytes: Uint8Array) => Promise<void>,
): Promise<void> => {
  for await (const chunk of wire.incoming) await write(chunk);
};

export const handOver = async (
  wire: Wire,
  lane: Lane,
  from: AsyncIterable<Uint8Array>,
  write: (bytes: Uint8Array) => Promise<void>,
): Promise<void> => {
  if (!(await wire.write(new TextEncoder().encode(`${lane}\n`)))) return;
  const down = heard(wire, write);
  await Promise.race([down, carried(from, wire).then(() => down)]);
};
