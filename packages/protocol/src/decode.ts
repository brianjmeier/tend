export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

export const canonical = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  const fields = value as { readonly [key: string]: Json };
  return Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map((name) => [name, canonical(fields[name]!)]),
  );
};

export const sameJson = (one: Json, other: Json): boolean =>
  JSON.stringify(canonical(one)) === JSON.stringify(canonical(other));

export type At = string;

export type Refuse = (detail: string) => never;

export type Decode<T> = (value: unknown, where: string, refuse: Refuse) => T;

export type CodecShape = Json;

export type Decoder<T> = { readonly decode: Decode<T> };

export type Shaped<T> = Decoder<T> & { readonly shape: CodecShape };

export type Schemed<T> = Shaped<T> & { readonly schema: Json };

const shapeIn = (decoder: Decoder<unknown>): CodecShape =>
  (decoder as Shaped<unknown>).shape;

export const shaped = <T>(shape: CodecShape, decode: Decode<T>): Shaped<T> => ({
  decode,
  shape,
});

type Kept = {
  <T>(kept: string, now: Shaped<T>, decode: Decode<T>): Shaped<T>;
  <T>(kept: string, now: Decoder<T>, decode: Decode<T>): Decoder<T>;
};

export const keptSince: Kept = <T>(
  kept: string,
  now: Decoder<T>,
  decode: Decode<T>,
): Shaped<T> => shaped({ keptSince: kept, of: shapeIn(now) }, decode);

export const NAMED = "#";

export const shapeNamed = <D extends Shaped<unknown>>(
  name: string,
  decoder: D,
): D => ({ ...decoder, shape: { [NAMED]: name, is: decoder.shape } });

export const eitherShape = (
  decoders: readonly Shaped<unknown>[],
): CodecShape => ({ either: decoders.map((one) => one.shape) });

const schemaOf = (decoder: Decoder<unknown>): Json | null =>
  "schema" in decoder ? (decoder as Schemed<unknown>).schema : null;

const describedAs = <T>(decoder: Shaped<T>, schema: Json | null): Shaped<T> => {
  if (schema === null) return decoder;
  const schemed: Schemed<T> = { ...decoder, schema };
  return schemed;
};

const schemasOf = (
  decoders: Readonly<Record<string, Decoder<unknown>>>,
): Readonly<Record<string, Json>> | null => {
  const schemas = Object.entries(decoders).map(
    ([key, decoder]) => [key, schemaOf(decoder)] as const,
  );
  return schemas.every(([, schema]) => schema !== null)
    ? (Object.fromEntries(schemas) as Record<string, Json>)
    : null;
};

const objectSchema = (properties: Readonly<Record<string, Json>>): Json => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export type Decoded<T> =
  | { readonly kind: "decoded"; readonly value: T }
  | { readonly kind: "refused"; readonly why: string };

class Refusal extends Error {}

const refuseByThrowing: Refuse = (detail) => {
  throw new Refusal(detail);
};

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

export const decodeAt = <T>(
  decoder: Decoder<T>,
  value: unknown,
  where: string,
): Decoded<T> => {
  try {
    return {
      kind: "decoded",
      value: decoder.decode(value, where, refuseByThrowing),
    };
  } catch (error) {
    if (error instanceof Refusal)
      return { kind: "refused", why: error.message };
    throw error;
  }
};

export const decodeWith = <T>(
  decoder: Decoder<T>,
  value: unknown,
): Decoded<T> => decodeAt(decoder, value, "value");

export const decodedOr = <T>(
  decoder: Decoder<T>,
  value: unknown,
  otherwise: T,
): T => {
  const read = decodeWith(decoder, value);
  return read.kind === "decoded" ? read.value : otherwise;
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const declaredIn = <T>(
  record: { readonly [name: string]: T },
  name: string,
): T | null => (Object.hasOwn(record, name) ? record[name]! : null);

export const isIsoStamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

export const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean => {
  let count = 0;
  for (const key in value) {
    if (Object.hasOwn(value, key)) count += 1;
  }
  if (count !== keys.length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    if (!Object.hasOwn(value, keys[i]!)) return false;
  }
  return true;
};

export const expectRecord = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`);
  return value;
};

export const expectList = <Value>(
  value: unknown,
  where: string,
  refuse: Refuse,
  decode: (entry: unknown, at: string, refuse: Refuse) => Value,
): Value[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`);
  const out = new Array<Value>(value.length);
  for (let i = 0; i < value.length; i += 1) {
    out[i] = decode(value[i], `${where}[${i}]`, refuse);
  }
  return out;
};

export const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
  refuse: Refuse,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key))
      refuse(`${where} carries an unknown key "${key}"`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`);
  }
};

export const expectExactRecord = (
  value: unknown,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): Record<string, unknown> => {
  const record = expectRecord(value, where, refuse);
  if (!hasExactKeys(record, keys)) expectKeys(record, keys, [], where, refuse);
  return record;
};

export const expectString = (
  value: unknown,
  where: string,
  refuse: Refuse,
): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`);
  return value;
};

export const expectNonEmptyString = (
  value: unknown,
  where: string,
  refuse: Refuse,
): string => {
  if (typeof value !== "string" || value.length === 0)
    refuse(`${where} must be a non-empty string`);
  return value;
};

export const expectNullableString = (
  value: unknown,
  where: string,
  refuse: Refuse,
): string | null =>
  value === null ? null : expectString(value, where, refuse);

export const expectBoolean = (
  value: unknown,
  where: string,
  refuse: Refuse,
): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`);
  return value;
};

export const expectNonNegativeInteger = (
  value: unknown,
  where: string,
  refuse: Refuse,
): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    refuse(`${where} must be a non-negative integer`);
  return value;
};

export const expectOneOf = <T extends string>(
  value: unknown,
  words: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (!(words as readonly unknown[]).includes(value))
    refuse(`${where} is unknown`);
  return value as T;
};

const isJson = (value: unknown): value is Json => {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (!isJson(value[i])) return false;
    }
    return true;
  }
  if (!isRecord(value)) return false;
  for (const key in value) {
    if (Object.hasOwn(value, key) && !isJson(value[key])) return false;
  }
  return true;
};

export const json: Shaped<Json> = shaped("json", (value, where, refuse) =>
  isJson(value) ? value : refuse(`${where} must be JSON`),
);

export const text: Schemed<string> = {
  decode: expectString,
  schema: { type: "string" },
  shape: "text",
};

export const flag: Shaped<boolean> = shaped("flag", expectBoolean);

export const whole: Shaped<number> = shaped("whole", expectNonNegativeInteger);

export const real: Shaped<number> = shaped("real", (value, where, refuse) =>
  typeof value === "number" && Number.isFinite(value)
    ? value
    : refuse(`${where} must be a number`),
);

const RFC_3339 =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const at: Shaped<At> = shaped("at", (value, where, refuse) =>
  typeof value === "string" && RFC_3339.test(value) && isIsoStamp(value)
    ? value
    : refuse(`${where} must be an RFC 3339 time`),
);

export const words = <T extends string>(choices: readonly T[]): Shaped<T> => {
  const known = new Set<unknown>(choices);
  return shaped({ words: [...choices].sort() }, (value, where, refuse) => {
    if (!known.has(value)) refuse(`${where} is unknown`);
    return value as T;
  });
};

type List = {
  <T>(decoder: Shaped<T>): Shaped<readonly T[]>;
  <T>(decoder: Decoder<T>): Decoder<readonly T[]>;
};

export const list: List = <T>(decoder: Decoder<T>): Shaped<readonly T[]> =>
  shaped({ list: shapeIn(decoder) }, (value, where, refuse) =>
    expectList(value, where, refuse, decoder.decode),
  );

type Nullable = {
  <T>(decoder: Schemed<T>): Schemed<T | null>;
  <T>(decoder: Shaped<T>): Shaped<T | null>;
  <T>(decoder: Decoder<T>): Decoder<T | null>;
};

const orNull = (schema: Json | null): Json | null =>
  schema === null ? null : { anyOf: [schema, { type: "null" }] };

export const nullable: Nullable = (<T>(
  decoder: Decoder<T>,
): Decoder<T | null> =>
  describedAs<T | null>(
    shaped({ nullable: shapeIn(decoder) }, (value, where, refuse) =>
      value === null ? null : decoder.decode(value, where, refuse),
    ),
    orNull(schemaOf(decoder)),
  )) as Nullable;

type Pair = {
  <A, B>(first: Shaped<A>, second: Shaped<B>): Shaped<readonly [A, B]>;
  <A, B>(first: Decoder<A>, second: Decoder<B>): Decoder<readonly [A, B]>;
};

export const pair: Pair = <A, B>(
  first: Decoder<A>,
  second: Decoder<B>,
): Shaped<readonly [A, B]> =>
  shaped(
    { pair: [shapeIn(first), shapeIn(second)] },
    (value: unknown, where: string, refuse: Refuse) => {
      if (!Array.isArray(value) || value.length !== 2)
        refuse(`${where} must be a pair`);
      return [
        first.decode(value[0], `${where}[0]`, refuse),
        second.decode(value[1], `${where}[1]`, refuse),
      ] as const;
    },
  );

type Dict = {
  <K extends string, T>(
    key: Shaped<K>,
    decoder: Shaped<T>,
  ): Shaped<Readonly<Record<K, T>>>;
  <K extends string, T>(
    key: Decoder<K>,
    decoder: Decoder<T>,
  ): Decoder<Readonly<Record<K, T>>>;
};

export const dict: Dict = <K extends string, T>(
  key: Decoder<K>,
  decoder: Decoder<T>,
): Shaped<Readonly<Record<K, T>>> =>
  shaped(
    { dict: { key: shapeIn(key), value: shapeIn(decoder) } },
    (value, where, refuse) => {
      const record = expectRecord(value, where, refuse);
      const out: Record<string, T> = {};
      for (const name in record) {
        if (Object.hasOwn(record, name)) {
          const decodedKey = key.decode(name, `${where} key "${name}"`, refuse);
          setOwn(
            out,
            decodedKey,
            decoder.decode(record[name], `${where}.${name}`, refuse),
          );
        }
      }
      return out as Record<K, T>;
    },
  );

export type Fields<T> = { readonly [K in keyof T]-?: Decoder<T[K]> };

export type ShapedFields<T> = { readonly [K in keyof T]-?: Shaped<T[K]> };

const decodeInto = (
  keys: readonly string[],
  decoders: readonly Decoder<unknown>[],
  record: Record<string, unknown>,
  target: Record<string, unknown>,
  where: string,
  refuse: Refuse,
): void => {
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    setOwn(
      target,
      key,
      decoders[i]!.decode(record[key], `${where}.${key}`, refuse),
    );
  }
};

const fieldShapes = (
  fields: Readonly<Record<string, Decoder<unknown>>>,
): CodecShape =>
  Object.fromEntries(
    Object.entries(fields).map(([key, decoder]) => [key, shapeIn(decoder)]),
  );

export type SchemedFields<T> = { readonly [K in keyof T]-?: Schemed<T[K]> };

type Struct = {
  <T>(fields: SchemedFields<T>): Schemed<T>;
  <T>(fields: ShapedFields<T>): Shaped<T>;
  <T>(fields: Fields<T>): Decoder<T>;
};

export const struct: Struct = (<T>(fields: Fields<T>): Decoder<T> => {
  const keys = Object.keys(fields);
  const decoders = keys.map(
    (key) => (fields as Readonly<Record<string, Decoder<unknown>>>)[key]!,
  );
  const properties = schemasOf(
    fields as Readonly<Record<string, Decoder<unknown>>>,
  );
  return describedAs<T>(
    shaped(
      {
        struct: fieldShapes(
          fields as Readonly<Record<string, Decoder<unknown>>>,
        ),
      },
      (value, where, refuse) => {
        const record = expectExactRecord(value, keys, where, refuse);
        const out: Record<string, unknown> = {};
        decodeInto(keys, decoders, record, out, where, refuse);
        return out as T;
      },
    ),
    properties === null ? null : objectSchema(properties),
  );
}) as Struct;

type Filled = {
  <T>(since: Readonly<Record<string, unknown>>, decoder: Shaped<T>): Shaped<T>;
  <T>(
    since: Readonly<Record<string, unknown>>,
    decoder: Decoder<T>,
  ): Decoder<T>;
};

export const filledSince: Filled = <T>(
  since: Readonly<Record<string, unknown>>,
  decoder: Decoder<T>,
): Shaped<T> => {
  const keys = Object.keys(since);
  return shaped(
    { filledSince: since as Json, of: shapeIn(decoder) },
    (value, where, refuse) => {
      if (!isRecord(value)) return decoder.decode(value, where, refuse);
      let missing = false;
      for (let i = 0; i < keys.length; i += 1) {
        if (!Object.hasOwn(value, keys[i]!)) {
          missing = true;
          break;
        }
      }
      if (!missing) return decoder.decode(value, where, refuse);
      const filled: Record<string, unknown> = {};
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i]!;
        if (!Object.hasOwn(value, key)) setOwn(filled, key, since[key]);
      }
      for (const key in value) {
        if (Object.hasOwn(value, key)) setOwn(filled, key, value[key]);
      }
      return decoder.decode(filled, where, refuse);
    },
  );
};

type KindFilled = {
  <T>(
    kind: string,
    since: Readonly<Record<string, unknown>>,
    decoder: Shaped<T>,
  ): Shaped<T>;
  <T>(
    kind: string,
    since: Readonly<Record<string, unknown>>,
    decoder: Decoder<T>,
  ): Decoder<T>;
};

export const kindFilledSince: KindFilled = <T>(
  kind: string,
  since: Readonly<Record<string, unknown>>,
  decoder: Decoder<T>,
): Shaped<T> => {
  const filled = filledSince(since, decoder);
  return shaped(
    { kindFilledSince: { kind, since: since as Json }, of: shapeIn(decoder) },
    (value, where, refuse) =>
      (isRecord(value) && value.kind === kind ? filled : decoder).decode(
        value,
        where,
        refuse,
      ),
  );
};

type Dropped = {
  <T>(dropped: readonly string[], decoder: Shaped<T>): Shaped<T>;
  <T>(dropped: readonly string[], decoder: Decoder<T>): Decoder<T>;
};

export const droppedSince: Dropped = <T>(
  dropped: readonly string[],
  decoder: Decoder<T>,
): Shaped<T> => {
  const droppedSet = new Set(dropped);
  return shaped(
    { droppedSince: [...dropped], of: shapeIn(decoder) },
    (value, where, refuse) => {
      if (!isRecord(value)) return decoder.decode(value, where, refuse);
      let hasDropped = false;
      for (let i = 0; i < dropped.length; i += 1) {
        if (Object.hasOwn(value, dropped[i]!)) {
          hasDropped = true;
          break;
        }
      }
      if (!hasDropped) return decoder.decode(value, where, refuse);
      const kept: Record<string, unknown> = {};
      for (const key in value) {
        if (Object.hasOwn(value, key) && !droppedSet.has(key))
          setOwn(kept, key, value[key]);
      }
      return decoder.decode(kept, where, refuse);
    },
  );
};

type Refined = {
  <T>(decoder: Shaped<T>, check: (value: T) => string | null): Shaped<T>;
  <T>(decoder: Decoder<T>, check: (value: T) => string | null): Decoder<T>;
};

export const refined: Refined = <T>(
  decoder: Decoder<T>,
  check: (value: T) => string | null,
): Shaped<T> =>
  shaped({ refined: shapeIn(decoder) }, (value, where, refuse) => {
    const decoded = decoder.decode(value, where, refuse);
    const why = check(decoded);
    return why === null ? decoded : refuse(`${where}: ${why}`);
  });

export const boardCoordinate = refined(real, (value) =>
  Number.isSafeInteger(value) ? null : "a board coordinate is a whole number",
);

type Variant<T extends { readonly kind: string }, K extends T["kind"]> = Omit<
  Extract<T, { readonly kind: K }>,
  "kind"
>;

export type Variants<T extends { readonly kind: string }> = {
  readonly [K in T["kind"]]: Fields<Variant<T, K>>;
};

export type SchemedVariants<T extends { readonly kind: string }> = {
  readonly [K in T["kind"]]: SchemedFields<Variant<T, K>>;
};

export type ShapedVariants<T extends { readonly kind: string }> = {
  readonly [K in T["kind"]]: ShapedFields<Variant<T, K>>;
};

type Union = {
  <T extends { readonly kind: string }>(
    variants: SchemedVariants<T>,
  ): Schemed<T>;
  <T extends { readonly kind: string }>(variants: ShapedVariants<T>): Shaped<T>;
  <T extends { readonly kind: string }>(variants: Variants<T>): Decoder<T>;
};

const variantsSchema = (
  variants: Readonly<
    Record<string, Readonly<Record<string, Decoder<unknown>>>>
  >,
): Json | null => {
  const each = Object.entries(variants).map(
    ([kind, fields]) => [kind, schemasOf(fields)] as const,
  );
  if (!each.every(([, properties]) => properties !== null)) return null;
  return {
    oneOf: each.map(([kind, properties]) =>
      objectSchema({ kind: { const: kind }, ...properties }),
    ),
  };
};

type CompiledVariant = {
  readonly keys: readonly string[];
  readonly exactKeys: readonly string[];
  readonly decoders: readonly Decoder<unknown>[];
};

export const union: Union = (<T extends { readonly kind: string }>(
  variants: Variants<T>,
): Decoder<T> => {
  const byKind = new Map<string, CompiledVariant>();
  for (const kind of Object.keys(variants)) {
    const fields = (
      variants as unknown as Readonly<
        Record<string, Readonly<Record<string, Decoder<unknown>>>>
      >
    )[kind]!;
    const keys = Object.keys(fields);
    byKind.set(kind, {
      keys,
      exactKeys: ["kind", ...keys],
      decoders: keys.map((key) => fields[key]!),
    });
  }
  const byName = variants as unknown as Readonly<
    Record<string, Readonly<Record<string, Decoder<unknown>>>>
  >;
  return describedAs<T>(
    shaped(
      {
        union: Object.fromEntries(
          Object.entries(byName).map(([kind, fields]) => [
            kind,
            fieldShapes(fields),
          ]),
        ),
      },
      (value, where, refuse) => {
        const record = expectRecord(value, where, refuse);
        const kind = record.kind;
        const compiled =
          typeof kind === "string" ? byKind.get(kind) : undefined;
        if (compiled === undefined) return refuse(`${where}.kind is unknown`);
        expectExactRecord(record, compiled.exactKeys, where, refuse);
        const out: Record<string, unknown> = { kind };
        decodeInto(
          compiled.keys,
          compiled.decoders,
          record,
          out,
          where,
          refuse,
        );
        return out as unknown as T;
      },
    ),
    variantsSchema(byName),
  );
}) as Union;

export const lazy = <T>(name: string, decoder: () => Shaped<T>): Shaped<T> =>
  shaped({ [NAMED]: name }, (value, where, refuse) =>
    decoder().decode(value, where, refuse),
  );

export const empty: Shaped<{}> = struct<{}>({});

/** A field with words that tell an agent what it is for. */
export const said = <T>(
  decoder: Shaped<T> & { readonly schema: Json },
  description: string,
): Schemed<T> => ({
  ...decoder,
  schema: {
    ...(decoder.schema as Readonly<Record<string, Json>>),
    description,
  },
});
