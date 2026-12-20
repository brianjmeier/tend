import {
  BuildId,
  isRecord,
  type Json,
} from "../../../../packages/protocol/src/index";
import { FileError, type Files } from "../../../../packages/world/src/index";
import { isPartKey, parsePartKey, type PartKey } from "./key";

const KEPT = 3;

const UNDERSTOOD = 1;

export type OldDocument = {
  readonly document: string;
  readonly revision: number;
  readonly build: BuildId | null;
  readonly values: ReadonlyMap<PartKey, Json>;
};

export type OldRead =
  | { readonly kind: "read"; readonly old: OldDocument }
  | { readonly kind: "unreadable"; readonly documents: readonly string[] }
  | { readonly kind: "absent" };

type Index = {
  readonly version: number;
  readonly revision: number;
  readonly build: BuildId | null;
  readonly parts: ReadonlyMap<PartKey, string>;
};

export const OLD_DOCUMENT = "state.json";

const documentName = (generation: number): string =>
  generation === 0 ? OLD_DOCUMENT : `${OLD_DOCUMENT}.${generation}`;

const partPath = (dir: string, hash: string): string =>
  `${dir}/parts/${hash}.json`;

const HASH = /^[0-9a-f]{64}$/;

const hashOf = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const decodeJson = (bytes: Uint8Array): Json | null => {
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ) as Json;
  } catch {
    return null;
  }
};

const isCount = (value: unknown, least: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= least;

const buildOf = (found: unknown): BuildId | null | "broken" => {
  if (found === undefined || found === null) return null;
  if (typeof found !== "string") return "broken";
  const parsed = BuildId.parse(found);
  return parsed.kind === "id" ? parsed.id : "broken";
};

const decodeIndex = (bytes: Uint8Array): Index | null => {
  const found = decodeJson(bytes);
  if (
    !isRecord(found) ||
    !isCount(found.version, 1) ||
    !isCount(found.revision, 0) ||
    !isRecord(found.parts)
  )
    return null;
  const build = buildOf(found.build);
  if (build === "broken") return null;
  const parts = new Map<PartKey, string>();
  for (const [text, hash] of Object.entries(found.parts)) {
    const key = parsePartKey(text);
    if (!isPartKey(key) || typeof hash !== "string" || !HASH.test(hash))
      return null;
    parts.set(key, hash);
  }
  return { version: found.version, revision: found.revision, build, parts };
};

const readOrNull = async (
  files: Files,
  path: string,
): Promise<Uint8Array | null> => {
  try {
    return await files.read(path);
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return null;
    throw error;
  }
};

const readParts = async (
  files: Files,
  dir: string,
  index: Index,
): Promise<Map<PartKey, Json> | null> => {
  const values = new Map<PartKey, Json>();
  for (const [key, hash] of index.parts) {
    const bytes = await readOrNull(files, partPath(dir, hash));
    const value =
      bytes === null || hashOf(bytes) !== hash ? null : decodeJson(bytes);
    if (value === null) return null;
    values.set(key, value);
  }
  return values;
};

export const readOld = async (files: Files, dir: string): Promise<OldRead> => {
  const present: string[] = [];
  for (let generation = 0; generation <= KEPT; generation += 1) {
    const document = documentName(generation);
    const bytes = await readOrNull(files, `${dir}/${document}`);
    if (bytes !== null) {
      present.push(document);
      const index = decodeIndex(bytes);
      const values =
        index === null || index.version !== UNDERSTOOD
          ? null
          : await readParts(files, dir, index);
      if (index !== null && values !== null)
        return {
          kind: "read",
          old: {
            document,
            revision: index.revision,
            build: index.build,
            values,
          },
        };
    }
  }
  return present.length === 0
    ? { kind: "absent" }
    : { kind: "unreadable", documents: present };
};
