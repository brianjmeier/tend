import {
  struct,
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
