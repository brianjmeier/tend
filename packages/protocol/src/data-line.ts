import {
  decodeAt,
  dict,
  list,
  shaped,
  struct,
  text,
  union,
  whole,
  type Decoder,
  type Shaped,
} from "./decode";

export type Lists = { readonly [part: string]: readonly unknown[] };

export type ItemChange = { readonly at: number; readonly item: unknown };

export type PartChange = {
  readonly part: string;
  readonly length: number;
  readonly items: readonly ItemChange[];
};

export type DataLine =
  | {
      readonly kind: "whole";
      readonly sequence: number;
      readonly data: Readonly<Record<string, readonly unknown[]>>;
    }
  | {
      readonly kind: "changed";
      readonly sequence: number;
      readonly parts: readonly PartChange[];
    };

const anything: Shaped<unknown> = shaped("anything", (value) => value);

const itemChange = struct<ItemChange>({ at: whole, item: anything });

const partChange = struct<PartChange>({
  part: text,
  length: whole,
  items: list(itemChange),
});

export const dataLine: Shaped<DataLine> = union<DataLine>({
  whole: { sequence: whole, data: dict(text, list(anything)) },
  changed: { sequence: whole, parts: list(partChange) },
});

export type Texts = { readonly [part: string]: readonly string[] };

const setOwn = (
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void => {
  if (key === "__proto__")
    Object.defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  else target[key] = value;
};

const itemsTextOf = (items: readonly unknown[]): readonly string[] => {
  const len = items.length;
  const out = new Array<string>(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = JSON.stringify(items[i]);
  }
  return out;
};

export const textsOf = (document: Lists): Texts => {
  const out: Record<string, readonly string[]> = {};
  for (const part in document) {
    if (Object.hasOwn(document, part))
      setOwn(out, part, itemsTextOf(document[part]!));
  }
  return out;
};

const wholeText = (now: Texts, sequence: number): string => {
  const parts: string[] = [];
  for (const part in now) {
    if (Object.hasOwn(now, part))
      parts.push(`${JSON.stringify(part)}:[${now[part]!.join(",")}]`);
  }
  return `{"kind":"whole","sequence":${sequence},"data":{${parts.join(",")}}}`;
};

const NOTHING: readonly string[] = [];

const partText = (
  part: string,
  was: readonly string[],
  items: readonly string[],
): string | null => {
  if (was === items) return null;
  const len = items.length;
  let changed: string[] | null = null;
  for (let at = 0; at < len; at += 1) {
    const item = items[at]!;
    if (was[at] !== item) {
      if (changed === null) changed = [];
      changed.push(`{"at":${at},"item":${item}}`);
    }
  }
  if (changed === null && was.length === len) return null;
  return `{"part":${JSON.stringify(part)},"length":${len},"items":[${changed === null ? "" : changed.join(",")}]}`;
};

export const lineBetween = (
  sent: Texts | null,
  now: Texts,
  sequence: number,
): string => {
  if (sent === null) return wholeText(now, sequence);
  const parts: string[] = [];
  for (const part in now) {
    if (Object.hasOwn(now, part)) {
      const was = Object.hasOwn(sent, part) ? sent[part]! : NOTHING;
      const said = partText(part, was, now[part]!);
      if (said !== null) parts.push(said);
    }
  }
  return `{"kind":"changed","sequence":${sequence},"parts":[${parts.join(",")}]}`;
};

export type Parts<D extends Lists> = {
  readonly [K in keyof D]: Decoder<D[K][number]>;
};

export type RefusalCause = "unknown-part" | "malformed";

export type Applied<D> =
  | { readonly kind: "applied"; readonly document: D }
  | {
      readonly kind: "refused";
      readonly cause: RefusalCause;
      readonly why: string;
    };

class Refusal extends Error {
  constructor(
    why: string,
    readonly cause: RefusalCause,
  ) {
    super(why);
  }
}

const refuse = (cause: RefusalCause, why: string): never => {
  throw new Refusal(why, cause);
};

const decodedItem = <T>(
  decoder: Decoder<T>,
  part: string,
  at: number,
  item: unknown,
): T => {
  const read = decodeAt(decoder, item, `${part}[${at}]`);
  return read.kind === "decoded"
    ? read.value
    : refuse("malformed", `item ${at} of ${part} does not decode: ${read.why}`);
};

const decoderOf = <D extends Lists>(
  decoders: Parts<D>,
  part: string,
  where: string,
): Decoder<unknown> =>
  Object.hasOwn(decoders, part)
    ? (decoders[part] as Decoder<unknown>)
    : refuse(
        "unknown-part",
        `${where} names a part, ${part}, that the document does not have`,
      );

const wholeOf = <D extends Lists>(
  data: Readonly<Record<string, readonly unknown[]>>,
  decoders: Parts<D>,
): D => {
  for (const part in data) {
    if (Object.hasOwn(data, part)) decoderOf(decoders, part, "the whole line");
  }
  const out: Record<string, readonly unknown[]> = {};
  for (const part in decoders) {
    if (Object.hasOwn(decoders, part)) {
      if (!Object.hasOwn(data, part))
        refuse("malformed", `the whole line is missing the part ${part}`);
      const items = data[part]!;
      const decoder = decoders[part] as Decoder<unknown>;
      const decoded = new Array<unknown>(items.length);
      for (let at = 0; at < items.length; at += 1) {
        decoded[at] = decodedItem(decoder, part, at, items[at]);
      }
      setOwn(out, part, decoded);
    }
  }
  return out as unknown as D;
};

const changedPart = (
  held: readonly unknown[],
  change: PartChange,
  decoder: Decoder<unknown>,
): readonly unknown[] => {
  const { part, length, items } = change;
  for (let i = 0; i < items.length; i += 1) {
    const at = items[i]!.at;
    if (at >= length)
      refuse(
        "malformed",
        `item ${at} of ${part} is past its length, ${length}`,
      );
  }
  const next = new Array<unknown>(length);
  const copied = Math.min(length, held.length);
  for (let at = 0; at < copied; at += 1) {
    next[at] = held[at];
  }
  const grown =
    length > held.length ? new Uint8Array(length - held.length) : null;
  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i]!;
    next[entry.at] = decodedItem(decoder, part, entry.at, entry.item);
    if (grown !== null && entry.at >= held.length)
      grown[entry.at - held.length] = 1;
  }
  if (grown !== null) {
    for (let i = 0; i < grown.length; i += 1) {
      if (grown[i] === 0)
        refuse(
          "malformed",
          `item ${held.length + i} of ${part} is neither held nor sent, so ${part} would have a gap`,
        );
    }
  }
  return next;
};

const changedOf = <D extends Lists>(
  held: D,
  parts: readonly PartChange[],
  decoders: Parts<D>,
): D => {
  if (parts.length === 0) return held;
  const out: Record<string, readonly unknown[]> = {};
  for (const part in held) {
    if (Object.hasOwn(held, part)) setOwn(out, part, held[part]!);
  }
  for (let i = 0; i < parts.length; i += 1) {
    const change = parts[i]!;
    const decoder = decoderOf(decoders, change.part, "a changed line");
    const before = Object.hasOwn(held, change.part) ? held[change.part]! : [];
    setOwn(out, change.part, changedPart(before, change, decoder));
  }
  return out as D;
};

export const appliedTo = <D extends Lists>(
  held: D | null,
  line: DataLine,
  decoders: Parts<D>,
): Applied<D> => {
  try {
    if (line.kind === "whole")
      return { kind: "applied", document: wholeOf(line.data, decoders) };
    if (held === null)
      return {
        kind: "refused",
        cause: "malformed",
        why: "a changed line came before any whole line, so there is nothing to change",
      };
    return { kind: "applied", document: changedOf(held, line.parts, decoders) };
  } catch (error) {
    if (error instanceof Refusal)
      return { kind: "refused", cause: error.cause, why: error.message };
    throw error;
  }
};
