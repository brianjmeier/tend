import type { Answer } from "../../protocol/src/index";
import { declaredAs, fn, spelledAs, words, type Fault } from "./declare";
import { ToolkitId, ToolName } from "./ids";
import type { Tend } from "./tend";
import {
  InputShapeRefused,
  validateInputSchema,
  type InferToolInput,
  type ToolInputSchema,
} from "./tool-schema";

export type CalledBy =
  "anyone" | "toolkits" | "any-toolkit" | `toolkit:${string}`;

const validCaller = (by: CalledBy): boolean =>
  by === "anyone" ||
  by === "toolkits" ||
  by === "any-toolkit" ||
  (typeof by === "string" &&
    by.startsWith("toolkit:") &&
    ToolkitId.parse(by.slice(8)).kind !== "refused");

export const onlyToolkitsWords = (call: string): string =>
  `${call} is called only from toolkits' own code, never directly`;

export type Tool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string;
  readonly input: Schema;
  readonly onlyReads: boolean;
  /** What it changes is outside Tend: no Tendy, garden, setting or ask is another way after it. */
  readonly changesOutsideTend?: true;
  /** Whether it can carry words to another Tendy or start one. A Tendy started with limited reach holds a changing tool only when it says false. */
  readonly reachesTendies?: boolean;
  readonly calledUnasked?: true;
  readonly calledBy: CalledBy;
  call(tend: Tend, input: InferToolInput<Schema>): Promise<Answer>;
};

export type ToolInputs = { readonly [name: string]: ToolInputSchema };

export type ToolDeclaration<Schema extends ToolInputSchema> = {
  readonly says: string;
  readonly input: Schema;
  readonly onlyReads: boolean;
  /** What it changes is outside Tend: no Tendy, garden, setting or ask is another way after it. */
  readonly changesOutsideTend?: true;
  /** Whether it can carry words to another Tendy or start one. A Tendy started with limited reach holds a changing tool only when it says false. */
  readonly reachesTendies?: boolean;
  readonly calledUnasked?: true;
  readonly calledBy: CalledBy;
  readonly call: (tend: Tend, input: InferToolInput<Schema>) => Promise<Answer>;
};

const described = <Schema extends ToolInputSchema>(
  tool: Omit<Tool<Schema>, "call">,
  at: (field: string) => string,
  fault: Fault,
): Omit<Tool<Schema>, "call"> => {
  try {
    validateInputSchema(tool.input);
  } catch (error) {
    if (error instanceof InputShapeRefused) fault(at("input"), error.message);
    throw error;
  }
  if (typeof tool.onlyReads !== "boolean")
    fault(at("onlyReads"), "must be true or false");
  if (
    tool.changesOutsideTend !== undefined &&
    (tool.changesOutsideTend !== true || tool.onlyReads)
  )
    fault(
      at("changesOutsideTend"),
      "must be true, on a tool that changes something, or left out",
    );
  if (
    tool.reachesTendies !== undefined &&
    (typeof tool.reachesTendies !== "boolean" || tool.onlyReads)
  )
    fault(
      at("reachesTendies"),
      "must be true or false, on a tool that changes something, or left out",
    );
  if (
    tool.calledUnasked !== undefined &&
    (tool.calledUnasked !== true || tool.calledBy !== "anyone")
  )
    fault(
      at("calledUnasked"),
      "must be true, on a tool anyone calls, or left out",
    );
  if (!validCaller(tool.calledBy))
    fault(
      at("calledBy"),
      'must be "anyone", "toolkits", "any-toolkit" or "toolkit:<id>"',
    );
  return {
    says: words(tool.says, at("says"), fault),
    input: structuredClone(tool.input),
    onlyReads: tool.onlyReads,
    ...(tool.changesOutsideTend === true ? { changesOutsideTend: true } : {}),
    ...(tool.reachesTendies === undefined
      ? {}
      : { reachesTendies: tool.reachesTendies }),
    ...(tool.calledUnasked === true ? { calledUnasked: true } : {}),
    calledBy: tool.calledBy,
  };
};

const checked = <Schema extends ToolInputSchema>(
  tool: ToolDeclaration<Schema>,
  at: (field: string) => string,
  fault: Fault,
): Tool<Schema> => ({
  ...described(tool, at, fault),
  call: fn(tool.call, at("call"), fault),
});

export const declaredTool = <Schema extends ToolInputSchema>(
  name: string,
  tool: ToolDeclaration<Schema>,
  fault: Fault,
): Tool<Schema> => {
  spelledAs(ToolName, name, `tools.${name}`, fault);
  return checked(tool, (field) => `tools.${name}.${field}`, fault);
};

export const defineTool = <const Schema extends ToolInputSchema>(
  declaration: ToolDeclaration<Schema>,
): Tool<Schema> =>
  declaredAs("a tool", (fault) =>
    checked(declaration, (field) => field, fault),
  );
