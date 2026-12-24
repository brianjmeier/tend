import {
  PROCEDURES,
  type Answer,
  type InputOf,
  type Schemed,
  type ToolProcedureName,
} from "../../protocol/src/index";
import { inputRead, toolSchemaOf } from "./procedure-input";
import type { Tend } from "./tend";
import { defineToolkit, type Toolkit } from "./toolkit";
import type { ToolDeclaration } from "./tool";
import type { InferToolInput, ToolInputSchema } from "./tool-schema";

export type ProcedurePort<N extends ToolProcedureName> = (
  tend: Tend,
  input: InputOf<N>,
) => Promise<Answer>;

const toolkitIdOf = (call: string): string => call.slice(0, call.indexOf("."));

export type CarriedBy = "anyRole" | "gardenHead" | "home";

const NEEDS: Readonly<Record<CarriedBy, string>> = {
  anyRole: "Needs nothing beside it.",
  gardenHead: "Carried only by the head of a garden; needs nothing beside it.",
  home: "Carried only by Home's Tendy; needs nothing beside it.",
};

const FEWEST: readonly CarriedBy[] = ["home", "gardenHead", "anyRole"];

const DERIVED = new WeakMap<Toolkit, CarriedBy>();

export const isDerived = (toolkit: Toolkit): boolean => DERIVED.has(toolkit);

export const carriedByOf = (toolkit: Toolkit): CarriedBy =>
  DERIVED.get(toolkit) ?? "anyRole";

export const derivedToolkit = <N extends ToolProcedureName>(
  name: N,
  toolkitName: string,
  carriedBy: CarriedBy,
  port: ProcedurePort<N>,
): Toolkit =>
  derivedAsking(
    name,
    toolkitName,
    carriedBy,
    PROCEDURES[name].input as unknown as Schemed<InputOf<N>>,
    port,
  );

export const derivedAsking = <N extends ToolProcedureName, A>(
  name: N,
  toolkitName: string,
  carriedBy: CarriedBy,
  asked: Schemed<A>,
  port: (tend: Tend, asked: A) => Promise<Answer>,
): Toolkit => {
  const { tool } = PROCEDURES[name];
  const call = (
    tend: Tend,
    given: InferToolInput<ToolInputSchema>,
  ): Promise<Answer> => {
    const read = inputRead(asked, given, "this tool");
    return read.kind === "decoded"
      ? port(tend, read.value)
      : Promise.resolve(read.answer);
  };
  const derived: ToolDeclaration<ToolInputSchema> = {
    says: tool.says,
    input: toolSchemaOf(asked),
    onlyReads: tool.onlyReads,
    ...(tool.reachesTendies === undefined
      ? {}
      : { reachesTendies: tool.reachesTendies }),
    calledBy: "anyone",
    call,
  };
  const toolkit = defineToolkit({
    id: toolkitIdOf(tool.calls[0]),
    name: toolkitName,
    jobs: [],
    needs: NEEDS[carriedBy],
    settings: [],
    secrets: [],
    tools: Object.fromEntries(
      tool.calls.map((call) => [call.slice(call.indexOf(".") + 1), derived]),
    ),
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  DERIVED.set(toolkit, carriedBy);
  return toolkit;
};

export const derivedClash = (
  held: Toolkit,
  derived: Toolkit,
): string | null => {
  const both = Object.keys(derived.tools).find((tool) =>
    Object.hasOwn(held.tools, tool),
  );
  return both === undefined
    ? null
    : `${held.id}.${both} is derived by Tend from its own procedure, so the toolkit ${held.id} may not declare it`;
};

export const withDerived = (held: Toolkit, derived: Toolkit): Toolkit => {
  const whole = { ...held, tools: { ...held.tools, ...derived.tools } };
  if (isDerived(held)) {
    const both = [carriedByOf(held), carriedByOf(derived)];
    DERIVED.set(whole, FEWEST.find((one) => both.includes(one)) ?? "anyRole");
  }
  return whole;
};

export const derivedIn = (
  toolkits: readonly Toolkit[],
  derived: Toolkit,
): readonly Toolkit[] => {
  const held = toolkits.find((toolkit) => toolkit.id === derived.id);
  if (held === undefined) return [...toolkits, derived];
  const clash = derivedClash(held, derived);
  if (clash !== null) throw new Error(clash);
  return toolkits.map((toolkit) =>
    toolkit === held ? withDerived(held, derived) : toolkit,
  );
};
