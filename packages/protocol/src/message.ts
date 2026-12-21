import {
  struct,
  union,
  type Decoder,
  type Fields,
  type Schemed,
  type SchemedFields,
  type Shaped,
  type ShapedFields,
} from "./decode";

export const message: {
  <T>(fields: SchemedFields<T>): Schemed<Readonly<T>>;
  <T>(fields: ShapedFields<T>): Shaped<Readonly<T>>;
  <T>(fields: Fields<T>): Decoder<Readonly<T>>;
} = struct;

export type MessageOf<D extends Decoder<unknown>> = ReturnType<D["decode"]>;

type Branches<D> = Record<
  string,
  Record<string, D> & { readonly kind?: never }
> &
  Record<number | symbol, never>;
type Cases<T extends Record<string, Record<string, Decoder<unknown>>>> = {
  [K in keyof T]: {
    readonly [P in keyof T[K] | "kind"]: P extends "kind"
      ? K
      : MessageOf<T[K][P]>;
  };
}[keyof T];
export const variants: {
  <T extends Branches<Schemed<unknown>>>(cases: T): Schemed<Cases<T>>;
  <T extends Branches<Shaped<unknown>>>(cases: T): Shaped<Cases<T>>;
  <T extends Branches<Decoder<unknown>>>(cases: T): Decoder<Cases<T>>;
} = union;
