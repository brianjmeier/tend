import type { FilePorts, SendKeep } from "../src/composer/attachments";

export const readFile = async (file: Blob): Promise<Uint8Array> =>
  new Uint8Array(await file.arrayBuffer());

/** What a browser keeps between its windows: the files on their way, and whose each message is. */
export const memorySends = () => {
  const files = new Map<string, Blob>();
  const taken = new Set<string>();
  const page = (): SendKeep & { readonly close: () => void } => {
    const mine = new Set<string>();
    const release = (id: string): void => {
      if (mine.delete(id)) taken.delete(id);
    };
    return {
      keep: async (key, blob) => void files.set(key, blob),
      read: async (key, offset, length) => {
        const kept = files.get(key);
        return kept === undefined
          ? null
          : readFile(kept.slice(offset, offset + length));
      },
      dropAllBut: async (keys) => {
        for (const key of [...files.keys()])
          if (!keys.has(key)) files.delete(key);
      },
      drop: async (key) => void files.delete(key),
      claim: async (id) => {
        if (mine.has(id)) return true;
        if (taken.has(id)) return false;
        taken.add(id);
        mine.add(id);
        return true;
      },
      release,
      close: () => [...mine].forEach(release),
    };
  };
  return { files: files as ReadonlyMap<string, Blob>, page };
};

export const pickingNothing: FilePorts = {
  pick: async () => [],
  read: readFile,
  kept: memorySends().page(),
};
