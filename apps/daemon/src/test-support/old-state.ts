import type { BuildId, Json } from "../../../../packages/protocol/src/index";
import type { Files } from "../../../../packages/world/src/index";

export type OldPart = readonly [string, Json];

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const hashOf = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

export const oldDocument = async (
  files: Files,
  dir: string,
  generation: string,
  revision: number,
  build: BuildId | null,
  parts: readonly OldPart[],
): Promise<void> => {
  const index: Record<string, string> = {};
  for (const [at, value] of parts) {
    const bytes = bytesOf(JSON.stringify(value));
    index[at] = hashOf(bytes);
    await files.writePrivate(`${dir}/parts/${hashOf(bytes)}.json`, bytes);
  }
  await files.writePrivate(
    `${dir}/${generation}`,
    bytesOf(JSON.stringify({ version: 1, revision, build, parts: index })),
  );
};
