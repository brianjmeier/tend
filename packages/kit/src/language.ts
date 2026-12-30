import {
  createLibrary,
  createParser,
  defineAction,
  defineComponent,
  mergeStatements,
  split,
  tokenize,
  type DefinedComponent,
} from "@openuidev/lang-core";
import { z } from "zod/v4";

import {
  decodeWith,
  pressDone,
  type PressDone,
  type SetValue,
} from "../../protocol/src/index";
import type { Problem } from "./check";

export type Component<S extends z.ZodObject> = DefinedComponent<S, null>;

export const component = <S extends z.ZodObject>(
  name: string,
  description: string,
  props: S,
): Component<S> =>
  defineComponent({ name, description, props, component: null });

export const Do = defineAction({
  name: "Do",
  description:
    'The whole sentence its Tendy is told when the person presses it, written so the Tendy can act on it, such as "Run the migration of the charges table now."',
  params: z.object({ what: z.string().min(1) }),
});

export type Placed = {
  readonly part: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly statement: string | null;
};

export type Said =
  | {
      readonly kind: "call";
      readonly name: string;
      readonly does: string | null;
    }
  | { readonly kind: "expression"; readonly says: string };

export type Value = SetValue;

export type Done = PressDone;

export type Pressed = {
  readonly word: string;
  readonly what: string;
  readonly done: Done;
};

export type Statement = { readonly name: string; readonly removes: boolean };

export type Parsed = {
  readonly root: unknown;
  readonly rootFaulted: boolean;
  readonly statements: number;
  readonly problems: readonly Problem[];
  readonly variables: readonly string[];
  readonly queries: readonly string[];
  readonly mutations: readonly string[];
  readonly unresolved: readonly string[];
  readonly orphaned: readonly string[];
};

export type Language = { readonly parse: (text: string) => Parsed };

const says = (what: unknown): what is string =>
  typeof what === "string" && what.trim().length > 0;

type Node = Readonly<Record<string, unknown>>;

type Fault = {
  readonly message: string;
  readonly statementId?: string;
  readonly component?: string;
};

type Drawn = Fault & { readonly source: string };

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null;

const isElement = (
  value: unknown,
): value is Node & { readonly typeName: string; readonly props: Node } =>
  isNode(value) &&
  value.type === "element" &&
  typeof value.typeName === "string" &&
  isNode(value.props);

const isAst = (value: unknown): value is Node & { readonly k: string } =>
  isNode(value) && !isElement(value) && typeof value.k === "string";

export const placedIn = (value: unknown): Placed | null =>
  isElement(value)
    ? {
        part: value.typeName,
        props: value.props,
        statement:
          typeof value.statementId === "string" ? value.statementId : null,
      }
    : null;

export const placedDeepIn = (value: unknown): readonly Placed[] => {
  if (Array.isArray(value)) return value.flatMap(placedDeepIn);
  const placed = placedIn(value);
  return placed === null
    ? []
    : [placed, ...Object.values(placed.props).flatMap(placedDeepIn)];
};

const SAYING: Readonly<Record<string, (said: Node) => string>> = {
  StateRef: (said) => `reads ${String(said.n)}`,
  RuntimeRef: (said) => `reads ${String(said.n)}`,
  Member: () => "reads a field of something",
  Index: () => "reads an item of something",
  Ternary: () => "is a condition",
  BinOp: (said) => `uses the operator ${String(said.op)}`,
  UnaryOp: (said) => `uses the operator ${String(said.op)}`,
};

const doesOf = (said: Node): string | null => {
  const args = Array.isArray(said.args)
    ? (said.args as readonly unknown[])
    : [];
  const [word] = args;
  return said.name === Do.name &&
    args.length === 1 &&
    isAst(word) &&
    word.k === "Str" &&
    says(word.v)
    ? word.v
    : null;
};

export const saidIn = (value: unknown): Said | null => {
  if (!isAst(value)) return null;
  if (value.k === "Comp")
    return { kind: "call", name: String(value.name), does: doesOf(value) };
  return {
    kind: "expression",
    says: SAYING[value.k]?.(value) ?? `is an expression (${value.k})`,
  };
};

type Step = {
  readonly type?: unknown;
  readonly name?: unknown;
  readonly params?: { readonly what?: unknown };
};

export const doesIn = (value: unknown): string | null => {
  const steps =
    isNode(value) && Array.isArray(value.steps)
      ? (value.steps as readonly Step[])
      : [];
  const [step] = steps;
  const what =
    steps.length === 1 &&
    step !== undefined &&
    step.type === "custom_action" &&
    step.name === Do.name
      ? step.params?.what
      : undefined;
  return says(what) ? what : null;
};

const withParams = <D>(does: D, params: Node): D => {
  const steps =
    isNode(does) && Array.isArray(does.steps)
      ? (does.steps as readonly Node[])
      : [];
  return {
    ...does,
    steps: steps.map((step) => ({
      ...step,
      params: { ...(isNode(step.params) ? step.params : {}), ...params },
    })),
  };
};

export const withDone = <D>(does: D, done: Done): D =>
  withParams(does, { done });

export const withWord = <D>(does: D, word: string): D =>
  withParams(does, { word });

const PRESSED: Done = { kind: "pressed" };

export const pressedIn = (event: {
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>>;
}): Pressed | null => {
  if (
    event.type !== Do.name ||
    typeof event.params.what !== "string" ||
    typeof event.params.word !== "string"
  )
    return null;
  const done = decodeWith(pressDone, event.params.done);
  return {
    word: event.params.word,
    what: event.params.what,
    done: done.kind === "decoded" ? done.value : PRESSED,
  };
};

const problemFrom = (fault: Fault): Problem => {
  if (fault.statementId === undefined)
    return { about: "text", message: fault.message };
  if (fault.component === undefined)
    return {
      about: "statement",
      statement: fault.statementId,
      message: fault.message,
    };
  return {
    about: "part",
    statement: fault.statementId,
    part: fault.component,
    message: fault.message,
  };
};

export const drawnProblems = (faults: readonly Drawn[]): readonly Problem[] =>
  faults.filter((fault) => fault.source !== "parser").map(problemFrom);

export const depthOf = (text: string): number => {
  let now = 0;
  let most = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i]!;
    if (c === "(" || c === "[" || c === "{") {
      now += 1;
      if (now > most) most = now;
      i += 1;
    } else if (c === ")" || c === "]" || c === "}") {
      now -= 1;
      i += 1;
    } else if (c === "#" || (c === "/" && text[i + 1] === "/")) {
      const nl = text.indexOf("\n", i + 1);
      i = nl < 0 ? n : nl + 1;
    } else if (c === '"' || c === "'") {
      i += 1;
      while (i < n) {
        const ch = text[i]!;
        if (ch === "\\") i += 2;
        else if (ch === c) {
          i += 1;
          break;
        } else i += 1;
      }
    } else {
      i += 1;
    }
  }
  return most;
};

export const statementsIn = (text: string): readonly Statement[] =>
  split(tokenize(text)).map((one) => ({
    name: one.id,
    removes: /=\s*null\s*$/.test(text.slice(one.start, one.end)),
  }));

const NAMED: ReadonlySet<number> = new Set([16, 17]);

export const nameCounts = (text: string): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const token of tokenize(text)) {
    if (NAMED.has(token.t) && typeof token.v === "string")
      counts.set(token.v, (counts.get(token.v) ?? 0) + 1);
  }
  return counts;
};

const CALLED = 1;

export const namespaceStatements = (
  text: string,
  prefix: string,
):
  | { readonly statements: string; readonly entry: string }
  | { readonly duplicate: string }
  | "bare"
  | null => {
  const tokens = tokenize(text);
  const names = split(tokens).map((one) => one.id);
  if (!names.length) return "bare";
  if (names.filter((name) => name === "root").length !== 1) return null;
  const defined = new Set<string>();
  for (const name of names) {
    if (defined.has(name)) return { duplicate: name };
    defined.add(name);
  }
  const renamed = tokens.flatMap((token, at) =>
    NAMED.has(token.t) &&
    typeof token.v === "string" &&
    defined.has(token.v) &&
    token.start !== undefined &&
    tokens[at + 1]?.t !== CALLED
      ? [{ start: token.start, name: token.v }]
      : [],
  );
  const statements = renamed.reduceRight(
    (out, one) =>
      `${out.slice(0, one.start)}${prefix}${one.name}${out.slice(one.start + one.name.length)}`,
    text,
  );
  return { statements, entry: `${prefix}root` };
};

export type FirstWords = {
  readonly start: number;
  readonly end: number;
  readonly words: string;
};

export const firstWordsOf = (
  text: string,
  part: string,
): readonly (FirstWords | null)[] => {
  const tokens = tokenize(text);
  return tokens.flatMap((token, at) => {
    if (
      !NAMED.has(token.t) ||
      token.v !== part ||
      token.start === undefined ||
      tokens[at + 1]?.t !== CALLED
    )
      return [];
    const words = tokens[at + 2]?.v;
    const quoted = /^\w+\s*\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/.exec(
      text.slice(token.start),
    );
    if (quoted === null || typeof words !== "string") return [null];
    const end = token.start + quoted[0].length;
    return [{ start: end - quoted[1]!.length, end, words }];
  });
};

export const mergedText = (kept: string, sent: string): string =>
  mergeStatements(kept, sent);

const ON_CANVAS = "onCanvas";

const rootRenamed = (text: string): string => {
  const at = split(tokenize(text)).find((one) => one.id === "root")?.start;
  return at === undefined
    ? text
    : `${text.slice(0, at)}${ON_CANVAS}${text.slice(at + "root".length)}`;
};

const rootChildrenOf = (root: Placed): readonly (Placed | null)[] =>
  root.part === "Stack" && Array.isArray(root.props.children)
    ? root.props.children.map(placedIn)
    : [root];

const canvasRoot = (
  outside: readonly string[],
  inside: readonly string[],
): string =>
  `root = Stack("stack", [${[...outside, `Conversation("Talk", [${inside.join(", ")}])`].join(", ")}])`;

export const canvasedText = (text: string, parsed: Parsed): string => {
  const root = placedIn(parsed.root);
  const placed = placedDeepIn(parsed.root);
  if (root === null || placed.some((one) => one.part === "Conversation"))
    return text;
  const reached = new Set(placed.map((one) => one.statement));
  const faults = parsed.problems.filter((one) => one.about === "part");
  const undrawn = new Set(
    faults.map((one) => one.statement).filter((name) => !reached.has(name)),
  );
  const children = rootChildrenOf(root);
  const named = children.flatMap((child) =>
    child === null || child.statement === null || child.statement === "root"
      ? []
      : [{ part: child.part, statement: child.statement }],
  );
  if (
    named.length < children.length ||
    faults.some((one) => one.statement === "root" && one.part !== root.part)
  )
    return mergedText(rootRenamed(text), canvasRoot([], [ON_CANVAS]));
  return mergedText(
    text,
    canvasRoot(
      named.filter((one) => one.part === "Head").map((one) => one.statement),
      [
        ...named
          .filter((one) => one.part !== "Head")
          .map((one) => one.statement),
        ...undrawn,
      ],
    ),
  );
};

export const languageOf = (
  components: readonly Component<z.ZodObject>[],
  root: string,
): Language => {
  const parser = createParser(
    createLibrary({
      root,
      components: [...components],
      actions: [Do],
    }).toJSONSchema(),
    root,
  );
  return {
    parse: (text) => {
      const parsed = parser.parse(text);
      return {
        root: parsed.root,
        rootFaulted: parsed.meta.errors.some(
          (error) => error.statementId === "root",
        ),
        statements: parsed.meta.statementCount,
        problems: parsed.meta.errors
          .filter((error) => error.code !== "no-root")
          .map(problemFrom),
        variables: Object.keys(parsed.stateDeclarations ?? {}),
        queries: (parsed.queryStatements ?? []).map(
          (query) => query.statementId,
        ),
        mutations: (parsed.mutationStatements ?? []).map(
          (mutation) => mutation.statementId,
        ),
        unresolved: parsed.meta.unresolved,
        orphaned: parsed.meta.orphaned,
      };
    },
  };
};
