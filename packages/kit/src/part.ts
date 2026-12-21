import { z } from "zod/v4";

import type { Act, Sets } from "../../tend/src/describe";
import { component, Do, type Component } from "./language";
import type { LAYOUTS } from "./parts/stack/stack";
import type { Signed } from "./signature";

export type Holds = "none" | "any" | readonly string[];

export type Sample = { readonly text: string; readonly narrow: boolean };

type Word<K extends string> =
  | { readonly kind: "shown"; readonly word: string }
  | { readonly kind: "named by"; readonly prop: K };

type Declared =
  | Exclude<Act, { readonly sets: "one of" }>
  | { readonly kind: "set"; readonly sets: "one of"; readonly from: string };

export type Control<K extends string = string> = {
  readonly word: Word<K>;
  readonly act: Declared;
};

const PRESSED: Act = { kind: "pressed" };

export const shown = (word: string): Control<never> => ({
  word: { kind: "shown", word },
  act: PRESSED,
});

export const namedBy = <K extends string>(prop: K): Control<K> => ({
  word: { kind: "named by", prop },
  act: PRESSED,
});

export const sets = <K extends string>(
  control: Control<K>,
  value: Exclude<Sets, "one of">,
): Control<K> => ({ word: control.word, act: { kind: "set", sets: value } });

export const oneOf = <K extends string>(
  control: Control<K>,
  from: string,
): Control<K> => ({
  word: control.word,
  act: { kind: "set", sets: "one of", from },
});

type Shape<S extends z.ZodObject> = S["shape"];

type Keys<S extends z.ZodObject> = keyof Shape<S> & string;

type IsAny<T> = 0 extends 1 & T ? true : false;

type Action = z.infer<typeof Do.ref>;

export type ActionKey<S extends z.ZodObject> = {
  [K in Keys<S>]: IsAny<z.infer<Shape<S>[K]>> extends true
    ? never
    : z.infer<Shape<S>[K]> extends Action
      ? K
      : never;
}[Keys<S>];

type WordKey<S extends z.ZodObject> = {
  [K in Keys<S>]: IsAny<z.infer<Shape<S>[K]>> extends true
    ? never
    : z.infer<Shape<S>[K]> extends string
      ? K
      : never;
}[Keys<S>];

type Controls<S extends z.ZodObject> = {
  readonly [K in ActionKey<S>]: Control<WordKey<S>>;
};

export type Part<
  S extends z.ZodObject = z.ZodObject,
  N extends string = string,
> = Component<S> & {
  readonly name: N;
  readonly holds: Holds;
  readonly controls: Readonly<Record<string, Control>>;
  readonly sample: Sample;
  readonly signed: Signed;
};

type Holding = { readonly holds: Holds };

const holding = <T extends z.ZodType>(schema: T, holds: Holds): T & Holding =>
  Object.assign(schema, { holds });

export const holdsAny = holding(z.array(z.any()), "any");

export const holdsOnly = (one: Part, ...more: readonly Part[]) =>
  holding(
    z.array(
      more.length === 0
        ? one.ref
        : z.union([one.ref, ...more.map((each) => each.ref)]),
    ),
    [one, ...more].map((each) => each.name),
  );

export const holdsNamed = (self: string, ...more: readonly Part[]) =>
  holding(z.array(z.any()), [self, ...more.map((each) => each.name)]);

const isHolding = (schema: z.ZodType): schema is z.ZodType & Holding =>
  "holds" in schema;

const holdsOf = (name: string, props: z.ZodObject): Holds => {
  const children = (props.shape as Readonly<Record<string, z.ZodType>>)
    .children;
  if (children === undefined) return "none";
  if (!isHolding(children))
    throw new Error(
      `${name}'s children prop is made with holdsAny or holdsOnly, so the kit knows what it holds`,
    );
  return children.holds;
};

const actionsIn = (props: z.ZodObject): readonly string[] =>
  Object.entries(props.shape as Readonly<Record<string, z.ZodType>>).flatMap(
    ([key, schema]) => (schema === Do.ref ? [key] : []),
  );

const controlsOf = (
  name: string,
  props: z.ZodObject,
  controls: Readonly<Record<string, Control>>,
): Readonly<Record<string, Control>> => {
  const actions = actionsIn(props);
  if (
    JSON.stringify(Object.keys(controls).sort()) !==
    JSON.stringify([...actions].sort())
  )
    throw new Error(
      `${name} names the word of each of its actions (${actions.join(", ")}) and nothing else`,
    );
  return Object.fromEntries(
    actions.map((action) => [action, controls[action]!]),
  );
};

export const part = <const N extends string, S extends z.ZodObject>(shape: {
  readonly name: N;
  readonly description: string;
  readonly props: S;
  readonly controls: Controls<S>;
  readonly sample: Sample;
  readonly signed: Signed;
}): Part<S, N> => ({
  ...component(shape.name, shape.description, shape.props),
  name: shape.name,
  holds: holdsOf(shape.name, shape.props),
  controls: controlsOf(shape.name, shape.props, shape.controls),
  sample: shape.sample,
  signed: shape.signed,
});

export const actionsOf = (one: Part): readonly string[] =>
  Object.keys(one.controls);

export const wordOf = (
  one: Part,
  props: Readonly<Record<string, unknown>>,
  action: string,
): string | null => {
  const control = one.controls[action];
  if (control === undefined) return null;
  if (control.word.kind === "shown") return control.word.word;
  const word = props[control.word.prop];
  return typeof word === "string" && word.length > 0 ? word : null;
};

const optionsIn = (given: unknown): readonly string[] =>
  Array.isArray(given)
    ? given.filter((option): option is string => typeof option === "string")
    : [];

export const actOf = (
  one: Part,
  props: Readonly<Record<string, unknown>>,
  action: string,
): Act => {
  const act = one.controls[action]?.act ?? PRESSED;
  return act.kind === "set" && act.sets === "one of"
    ? { kind: "set", sets: "one of", options: optionsIn(props[act.from]) }
    : act;
};

export const words = z.string().min(1);

export const lines = (...said: readonly string[]): string => said.join("\n");

const sampleAt =
  (widths: "wide" | "both") =>
  (
    layout: (typeof LAYOUTS)[number],
    children: string,
    ...definitions: readonly string[]
  ): Sample => ({
    text: lines(`root = Stack("${layout}", [${children}])`, ...definitions),
    narrow: widths === "both",
  });

export const wideOnly = sampleAt("wide");
export const bothWidths = sampleAt("both");
