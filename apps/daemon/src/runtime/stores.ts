import type { Json } from "../../../../packages/protocol/src/index";
import {
  changeBetween,
  type StoreChange,
} from "../../../../packages/tend/src/followed";
import type {
  Store,
  Stored,
  Written,
} from "../../../../packages/tend/src/tend";
import { hexOf } from "../../../../packages/world/src/index";
import {
  directKeysUnderIfIndexed,
  isSegment,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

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
  isSegment(text) && !(text.charCodeAt(0) === 120 && text.charCodeAt(1) === 46)
    ? text
    : encoded(text);

export const unsegment = (text: string): string => {
  if (text.startsWith(UNITS)) return unitsOf(text.slice(UNITS.length));
  return text.startsWith(ENCODED) ? unhex(text.slice(ENCODED.length)) : text;
};

export const partKey = (path: readonly string[]): PartKey => {
  const len = path.length;
  if (len === 2) return `${segment(path[0]!)}/${segment(path[1]!)}` as PartKey;
  if (len === 3)
    return `${segment(path[0]!)}/${segment(path[1]!)}/${segment(path[2]!)}` as PartKey;
  if (len === 1) return segment(path[0]!) as PartKey;
  let out = "";
  for (let i = 0; i < len; i += 1) {
    if (i > 0) out += "/";
    out += segment(path[i]!);
  }
  return out as PartKey;
};

const WRITTEN: Written = { kind: "written" };

// Direct keys under a prefix share the exact cached array from the state engine until that prefix changes.
const decodedUnder = new WeakMap<readonly PartKey[], readonly string[]>();
// Wrapped or mock documents without a prefix index still share per-scope lists per key listing.
const scopesOf = new WeakMap<
  readonly PartKey[],
  Map<string, readonly string[]>
>();

const keysUnder = (doc: Doc, prefix: string): readonly string[] => {
  const raw = directKeysUnderIfIndexed(doc, prefix);
  if (raw !== null) {
    const known = decodedUnder.get(raw);
    if (known !== undefined) return known;
    if (raw.length === 0) return [];
    const keys = raw.map((part) => unsegment(part.slice(prefix.length))).sort();
    decodedUnder.set(raw, keys);
    return keys;
  }
  const listing = doc.keys();
  const scopes = scopesOf.get(listing) ?? new Map<string, readonly string[]>();
  scopesOf.set(listing, scopes);
  const known = scopes.get(prefix);
  if (known !== undefined) return known;
  const keys = listing
    .filter(
      (part) => part.startsWith(prefix) && !part.includes("/", prefix.length),
    )
    .map((part) => unsegment(part.slice(prefix.length)))
    .sort();
  scopes.set(prefix, keys);
  return keys;
};

export const storeOver = (writer: Writer, scope: readonly string[]): Store =>
  toldStoreOver(writer, scope, () => {});

export const toldStoreOver = (
  writer: Writer,
  scope: readonly string[],
  told: (change: StoreChange) => void,
): Store => {
  const prefix = `${partKey(scope)}/`;
  const keyOf = (key: string): PartKey => `${prefix}${segment(key)}` as PartKey;
  const storedIn = (doc: Doc): Stored => ({
    get: (key) => doc.part(keyOf(key)),
    keys: () => [...keysUnder(doc, prefix)],
  });
  const land = async (
    change: (now: Stored) => ReadonlyMap<string, Json | null>,
  ): Promise<Written> => {
    let before: ReadonlyMap<string, Json | null> = new Map();
    const after = await writer.commit((doc) => {
      const now = storedIn(doc);
      const next = [...change(now)];
      before = new Map(next.map(([key]) => [key, now.get(key)]));
      return new Map(next.map(([key, value]) => [keyOf(key), value]));
    });
    const changed = changeBetween(
      before.keys(),
      (key) => before.get(key) ?? null,
      storedIn(after).get,
    );
    if (changed !== null) told(changed);
    return WRITTEN;
  };
  return {
    get: async (key) => storedIn(writer.doc()).get(key),
    keys: async () => storedIn(writer.doc()).keys(),
    transact: land,
    put: (key, value) => land(() => new Map([[key, value]])),
    remove: (key) => land(() => new Map([[key, null]])),
    update: (key, change) =>
      land((now) => new Map([[key, change(now.get(key))]])),
  };
};
