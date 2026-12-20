import type { Spoken } from "../asking";
import {
  fieldsOf,
  filledTextOf,
  isFields,
  parsed,
  type Fields,
} from "../fields";
import {
  askedId,
  headedBy,
  type AskAnswer,
  type Asked,
  type AskedQuestion,
} from "../index";

export const FREEFORM = "✏️ Type custom response...";

export const YES = "Yes";

export const NO = "No";

const DIALOGS = ["select", "confirm", "input", "editor"] as const;

export type Method = (typeof DIALOGS)[number];

export type Spelling = {
  readonly method: Method;
  readonly freeform: string | null;
  readonly asker: string | null;
};

export type Dialog = {
  readonly asked: Asked;
  readonly method: Method;
  readonly freeform: string | null;
};

export const isFreeform = (option: string): boolean =>
  option === FREEFORM ||
  /^✏️?\s*type (a )?custom (response|answer)/i.test(option);

const isMethod = (value: unknown): value is Method =>
  DIALOGS.some((method) => method === value);

const deadlineOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;

const isSecret = (placeholder: unknown): boolean => {
  if (typeof placeholder !== "string" || !placeholder.startsWith("{"))
    return false;
  const read = parsed(placeholder);
  return read !== null && isFields(read.tend) && read.tend.kind === "secret";
};

const questionOf = (
  method: Method,
  event: Fields,
  words: string,
): { readonly question: AskedQuestion; readonly freeform: string | null } => {
  if (method === "confirm")
    return {
      question: {
        words,
        options: [
          { label: YES, description: "", recommended: false },
          { label: NO, description: "", recommended: false },
        ],
        several: false,
        ownWords: "none",
      },
      freeform: null,
    };
  if (method === "input")
    return {
      question: {
        words,
        options: [],
        several: false,
        ownWords: isSecret(event.placeholder) ? "masked" : "shown",
      },
      freeform: null,
    };
  if (method === "editor")
    return {
      question: { words, options: [], several: false, ownWords: "shown" },
      freeform: null,
    };
  const offered = (Array.isArray(event.options) ? event.options : []).filter(
    (option): option is string => typeof option === "string",
  );
  const lean = filledTextOf(event.default) ?? filledTextOf(event.recommended);
  const freeform = offered.find(isFreeform) ?? null;
  const options = offered
    .filter((option) => !isFreeform(option))
    .map((label) => ({ label, description: "", recommended: label === lean }));
  return {
    question: {
      words,
      options,
      several: false,
      ownWords: freeform === null ? "none" : "shown",
    },
    freeform,
  };
};

export const dialogOf = (line: string): Dialog | null => {
  const event = parsed(line);
  if (
    event === null ||
    event.type !== "extension_ui_request" ||
    !isMethod(event.method)
  )
    return null;
  const id = filledTextOf(event.id);
  if (id === null) return null;
  const title = filledTextOf(event.title);
  const message = filledTextOf(event.message);
  const { question, freeform } = questionOf(
    event.method,
    event,
    message ?? title ?? "",
  );
  const questions =
    title === null || message === null
      ? [question]
      : headedBy(title, [question]);
  return {
    asked: {
      id: askedId(id),
      title: title ?? "Pi asks",
      questions,
      deadlineMs: deadlineOf(event.timeout),
    },
    method: event.method,
    freeform,
  };
};

const response = (id: string, fields: Fields): string =>
  JSON.stringify({ type: "extension_ui_response", id, ...fields });

export type PiSpoken =
  | Spoken
  | {
      readonly kind: "two-step";
      readonly frame: string;
      readonly words: string;
    };

export const spelled = (
  id: string,
  spelling: Spelling,
  answer: AskAnswer,
): PiSpoken => {
  if (answer.kind === "dismissed")
    return { kind: "spoken", frames: [response(id, { cancelled: true })] };
  const reply = answer.replies[0]!;
  if (spelling.method === "confirm")
    return {
      kind: "spoken",
      frames: [
        response(id, {
          confirmed: reply.kind === "picked" && reply.labels[0] === YES,
        }),
      ],
    };
  if (reply.kind === "picked")
    return {
      kind: "spoken",
      frames: [response(id, { value: reply.labels[0] })],
    };
  if (spelling.method === "select" && spelling.freeform !== null)
    return {
      kind: "two-step",
      frame: response(id, { value: spelling.freeform }),
      words: reply.words,
    };
  return { kind: "spoken", frames: [response(id, { value: reply.words })] };
};

export const wordsFrame = (id: string, words: string): string =>
  response(id, { value: words });

export type ToolMark = {
  readonly kind: "started" | "ended";
  readonly call: string;
  readonly name: string;
} | null;

export const toolMark = (line: string): ToolMark => {
  const frame = parsed(line);
  if (frame === null || Object.hasOwn(frame, "parentToolCallId")) return null;
  const call = filledTextOf(frame.toolCallId);
  if (call === null) return null;
  if (frame.type === "tool_execution_start")
    return { kind: "started", call, name: filledTextOf(frame.toolName) ?? "" };
  if (frame.type === "tool_execution_end")
    return {
      kind: "ended",
      call,
      name: filledTextOf(fieldsOf(frame).toolName) ?? "",
    };
  return null;
};

const isAsker = (name: string): boolean => /ask/i.test(name);

export const askerOf = (
  tools: readonly { readonly call: string; readonly name: string }[],
): string | null => {
  const asker = [...tools].reverse().find((tool) => isAsker(tool.name));
  if (asker !== undefined) return asker.call;
  return tools.length === 1 ? tools[0]!.call : null;
};
