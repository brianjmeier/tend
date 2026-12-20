import type { FilePorts } from "../src/composer/attachments";

export const readFile = async (file: File): Promise<Uint8Array> =>
  new Uint8Array(await file.arrayBuffer());

export const pickingNothing: FilePorts = {
  pick: async () => [],
  read: readFile,
};
