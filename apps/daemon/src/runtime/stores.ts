import type { Json } from "../../../../packages/protocol/src/index";
import type { Store, Written } from "../../../../packages/tend/src/tend";
import { hexOf } from "../../../../packages/world/src/index";
import {
  parsePartKey,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

const SEGMENT = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/;
const ENCODED = "x.0";
const UNITS = "x.1";
const LONE_SURROGATE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const unhex = (text: string): string =>
  decoder.decode(
    Uint8Array.from(text.match(/../g) ?? [], (pair) =>
      Number.parseInt(pair, 16),
    ),
  );

const unitsOf = (text: string): string =>
  String.fromCharCode(
    ...(text.match(/.{4}/g) ?? []).map((unit) => Number.parseInt(unit, 16)),
  );

// UTF-8 turns an unpaired surrogate into U+FFFD, which would give two keys one part, so such a key is spelled by its UTF-16 units.
const encoded = (text: string): string =>
  LONE_SURROGATE.test(text)
    ? `${UNITS}${Array.from({ length: text.length }, (_, at) => text.charCodeAt(at).toString(16).padStart(4, "0")).join("")}`
    : `${ENCODED}${hexOf(encoder.encode(text))}`;

const segment = (text: string): string =>
  SEGMENT.test(text) && !text.includes("..") && !text.startsWith("x.")
    ? text
    : encoded(text);

export const unsegment = (text: string): string => {
  if (text.startsWith(UNITS)) return unitsOf(text.slice(UNITS.length));
  return text.startsWith(ENCODED) ? unhex(text.slice(ENCODED.length)) : text;
};

export const partKeyIn = (path: readonly string[]): PartKey | null => {
  const found = parsePartKey(path.map(segment).join("/"));
  return typeof found === "string" ? found : null;
};

export const partKey = (path: readonly string[]): PartKey => {
  const found = partKeyIn(path);
  if (found === null)
    throw new Error(
      `${path.join(" / ")} is too long to keep on the state document`,
    );
  return found;
};

const WRITTEN: Written = { kind: "written" };

export const storeOver = (writer: Writer, scope: readonly string[]): Store => {
  const prefix = `${scope.map(segment).join("/")}/`;
  const keyOf = (key: string): PartKey => partKey([...scope, key]);
  const commit = async (
    key: string,
    change: (now: Json | null) => Json | null,
  ): Promise<Written> => {
    const part = keyOf(key);
    await writer.commit((doc) => new Map([[part, change(doc.part(part))]]));
    return WRITTEN;
  };
  const keysIn = (doc: Doc): readonly string[] =>
    doc
      .keys()
      .filter(
        (part) =>
          part.startsWith(prefix) && !part.slice(prefix.length).includes("/"),
      )
      .map((part) => unsegment(part.slice(prefix.length)))
      .sort();
  return {
    get: async (key) => writer.doc().part(keyOf(key)),
    keys: async () => keysIn(writer.doc()),
    transact: async (change) => {
      await writer.commit(
        (doc) =>
          new Map(
            [
              ...change({
                get: (key) => doc.part(keyOf(key)),
                keys: () => keysIn(doc),
              }),
            ].map(([key, value]) => [keyOf(key), value] as const),
          ),
      );
      return WRITTEN;
    },
    put: (key, value) => commit(key, () => value),
    remove: (key) => commit(key, () => null),
    update: (key, change) => commit(key, change),
  };
};
