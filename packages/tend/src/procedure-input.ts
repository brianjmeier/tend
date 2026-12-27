import {
  decodeWith,
  PROCEDURES,
  type Answer,
  type InputOf,
  type Json,
  type Schemed,
  type ToolProcedureName,
} from "../../protocol/src/index";
import { refused } from "./answers";
import { keyHintOf, shapeHintOf, type ToolInputSchema } from "./tool-schema";

export type InputRead<T> =
  | { readonly kind: "decoded"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

const propertiesOf = (schema: Json): Readonly<Record<string, Json>> =>
  (schema as { readonly properties: Readonly<Record<string, Json>> })
    .properties;

export const toolSchemaOf = (input: Schemed<unknown>): ToolInputSchema => {
  const { required } = input.schema as { required?: readonly string[] };
  return Object.fromEntries(
    Object.entries(propertiesOf(input.schema)).map(([key, field]) => [
      key,
      {
        type: "schema",
        schema: field,
        ...(required && !required.includes(key) ? { optional: true } : {}),
      },
    ]),
  );
};

const keyWords = (
  why: string,
  input: Schemed<unknown>,
  taker: string,
): string => {
  const properties = propertiesOf(input.schema);
  const wrong = /^value\.([A-Za-z]+)/.exec(why)?.[1];
  const missing = /^value is missing "([A-Za-z]+)"/.exec(why)?.[1];
  const key = wrong ?? missing;
  const schema = key === undefined ? undefined : properties[key];
  if (key === undefined || schema === undefined)
    return `the input is not one ${taker} takes: it takes ${shapeHintOf(toolSchemaOf(input))}`;
  return `the ${key} ${wrong === undefined ? "is missing" : "given is not one it takes"}: ${keyHintOf(key, schema)}`;
};

export const inputRead = <T>(
  input: Schemed<T>,
  given: unknown,
  taker: string,
): InputRead<T> => {
  const read = decodeWith(input, given);
  return read.kind === "decoded"
    ? { kind: "decoded", value: read.value }
    : {
        kind: "refused",
        answer: refused("invalid", keyWords(read.why, input, taker)),
      };
};

export const procedureInput = <N extends ToolProcedureName>(
  name: N,
  given: unknown,
  taker: string,
): InputRead<InputOf<N>> =>
  inputRead(
    PROCEDURES[name].input as unknown as Schemed<InputOf<N>>,
    given,
    taker,
  );
