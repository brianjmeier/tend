import {
  refusedUnshown,
  unshownRaised,
  type Raised as AcpRaised,
  type SpelledReply,
  type Spellings,
  type Unshown,
} from "../acp/asks";
import {
  elicitationAsked,
  elicitationResult,
  type Remembered,
} from "../elicitation";
import { fieldsOf, isFields, textOf, type Fields } from "../fields";
import {
  ASK_QUESTIONS_AT_MOST,
  askedId,
  nothingToPick,
  type AskAnswer,
  type AskedOption,
  type AskedQuestion,
  type Reply,
} from "../index";
import { WHO } from "./models";

type Choice = { readonly value: string; readonly label: string };

type PromptItem = {
  readonly key: string;
  readonly otherKey: string | null;
  readonly several: boolean;
  readonly choices: readonly Choice[];
};

export type Spelling =
  | {
      readonly kind: "prompt-form";
      readonly rpc: unknown;
      readonly items: readonly PromptItem[];
    }
  | {
      readonly kind: "elicitation";
      readonly rpc: unknown;
      readonly remembered: Remembered;
    }
  | {
      readonly kind: "interaction";
      readonly rpc: unknown;
      readonly choices: readonly Choice[];
    }
  | Unshown;

type Raised = AcpRaised<Spelling>;

export const isInteractionRequest = (params: Fields): boolean => {
  const call = fieldsOf(params.toolCall);
  if (
    !textOf(call.toolCallId)?.startsWith("interaction_") ||
    !textOf(call.title)
  )
    return false;
  if (Object.keys(call).some((key) => key !== "toolCallId" && key !== "title"))
    return false;
  return (
    Array.isArray(params.options) &&
    params.options.length > 0 &&
    params.options.every(
      (option) =>
        isFields(option) &&
        Object.keys(option).every(
          (key) => key === "name" || key === "optionId",
        ) &&
        !!textOf(option.name) &&
        !!textOf(option.optionId),
    )
  );
};

const choicesOf = (schema: Fields): readonly Choice[] | null => {
  const titled =
    [schema.oneOf, schema.anyOf].find((one): one is readonly unknown[] =>
      Array.isArray(one),
    ) ?? null;
  if (titled !== null) {
    const found = titled.flatMap((one) => {
      const entry = fieldsOf(one);
      return typeof entry.const === "string" && entry.const !== ""
        ? [{ value: entry.const, label: textOf(entry.title) ?? entry.const }]
        : [];
    });
    return found.length === titled.length && found.length > 0 ? found : null;
  }
  if (!Array.isArray(schema.enum)) return null;
  const names = Array.isArray(schema.enumNames) ? schema.enumNames : [];
  const found = schema.enum.flatMap((value, at) =>
    typeof value === "string" && value !== ""
      ? [{ value, label: textOf(names[at]) ?? value }]
      : [],
  );
  return found.length === schema.enum.length && found.length > 0 ? found : null;
};

const askFormOf = (id: unknown, params: Fields): Raised | null => {
  const mode = textOf(params.mode) ?? "form";
  if (mode !== "form") return null;
  const schema = fieldsOf(params.requestedSchema);
  if (!isFields(schema.properties)) return null;
  const properties = schema.properties;
  const keys = Object.keys(properties);
  if (keys.length === 0) return null;

  const primaryKeys = keys.filter((key) => /^q\d+$/.test(key));
  const otherKeys = new Set(keys.filter((key) => /^q\d+_other$/.test(key)));
  if (
    primaryKeys.length === 0 ||
    primaryKeys.length + otherKeys.size !== keys.length
  )
    return null;
  if (primaryKeys.length > ASK_QUESTIONS_AT_MOST) return null;

  const items: PromptItem[] = [];
  const questions: AskedQuestion[] = [];
  for (const key of primaryKeys) {
    const prop = fieldsOf(properties[key]);
    const otherKey = otherKeys.has(`${key}_other`) ? `${key}_other` : null;
    const several = prop.type === "array";
    const source = several ? fieldsOf(prop.items) : prop;
    const choices = choicesOf(source);
    if (choices === null && prop.type !== "string") return null;
    const options: readonly AskedOption[] = (choices ?? []).map((choice) => ({
      label: choice.label,
      description: "",
      recommended: false,
    }));
    const words = textOf(prop.title) ?? textOf(prop.description) ?? key;
    const ownWords =
      otherKey !== null || options.length === 0 ? "shown" : "none";
    items.push({ key, otherKey, several, choices: choices ?? [] });
    questions.push({ words, options, several, ownWords });
  }

  const title = textOf(params.message) ?? "Antigravity asks";
  return {
    asked: { id: askedId(String(id)), title, questions, deadlineMs: null },
    spelling: { kind: "prompt-form", rpc: id, items },
  };
};

const elicitationRaised = (id: unknown, params: Fields): Raised => {
  const askForm = askFormOf(id, params);
  if (askForm !== null) return askForm;
  const mode = textOf(params.mode) ?? "form";
  const elicited = elicitationAsked({
    id: askedId(String(id)),
    server: "Antigravity",
    message: textOf(params.message) ?? "Antigravity asks",
    mode,
    form: mode === "form",
    schema: params.requestedSchema,
    url: textOf(params.url),
    title: textOf(params.title),
  });
  return {
    asked: elicited.asked,
    spelling: { kind: "elicitation", rpc: id, remembered: elicited.remembered },
  };
};

const interactionRaised = (id: unknown, params: Fields): Raised => {
  const call = fieldsOf(params.toolCall);
  const rawOptions = Array.isArray(params.options)
    ? params.options.map(fieldsOf)
    : [];
  const choices: Choice[] = rawOptions.flatMap((entry) => {
    const value = textOf(entry.optionId);
    if (value === null) return [];
    return [{ value, label: textOf(entry.name) ?? value }];
  });
  const title = textOf(call.title) ?? "Antigravity asks";
  if (choices.length === 0) {
    return {
      asked: nothingToPick(askedId(String(id)), title),
      spelling: { kind: "interaction", rpc: id, choices: [] },
    };
  }
  const options: readonly AskedOption[] = choices.map((choice) => ({
    label: choice.label,
    description: "",
    recommended: false,
  }));
  return {
    asked: {
      id: askedId(String(id)),
      title,
      questions: [{ words: title, options, several: false, ownWords: "none" }],
      deadlineMs: null,
    },
    spelling: { kind: "interaction", rpc: id, choices },
  };
};

const answerPromptItem = (
  item: PromptItem,
  reply: Reply,
  content: Record<string, unknown>,
): string | null => {
  if (reply.kind === "words") {
    const target = item.otherKey ?? item.key;
    content[target] = reply.words;
    return null;
  }
  const values = reply.labels.map(
    (label) =>
      item.choices.find((choice) => choice.label === label)?.value ?? null,
  );
  if (values.some((value) => value === null))
    return `The answer to "${item.key}" must pick from its options.`;
  content[item.key] = item.several ? (values as string[]) : values[0]!;
  return null;
};

const spelledReply = (spelling: Spelling, answer: AskAnswer): SpelledReply => {
  if (spelling.kind === "unshown") return refusedUnshown(spelling);
  if (spelling.kind === "interaction") {
    if (answer.kind === "dismissed" || spelling.choices.length === 0) {
      return {
        kind: "reply",
        rpc: spelling.rpc,
        result: { outcome: { outcome: "cancelled" } },
      };
    }
    const first = answer.replies[0];
    const label = first?.kind === "picked" ? first.labels[0] : undefined;
    const choice = spelling.choices.find((one) => one.label === label);
    if (choice === undefined)
      return { kind: "invalid", why: "Pick one of the offered choices." };
    return {
      kind: "reply",
      rpc: spelling.rpc,
      result: { outcome: { outcome: "selected", optionId: choice.value } },
    };
  }
  if (spelling.kind === "elicitation") {
    const result = elicitationResult(spelling.remembered, answer);
    if (result.kind === "refused") return { kind: "invalid", why: result.why };
    return {
      kind: "reply",
      rpc: spelling.rpc,
      result:
        result.content === null
          ? { action: result.action }
          : { action: result.action, content: result.content },
    };
  }
  if (answer.kind === "dismissed") {
    return { kind: "reply", rpc: spelling.rpc, result: { action: "cancel" } };
  }
  const content: Record<string, unknown> = {};
  for (const [at, item] of spelling.items.entries()) {
    const fault = answerPromptItem(item, answer.replies[at]!, content);
    if (fault !== null) return { kind: "invalid", why: fault };
  }
  return {
    kind: "reply",
    rpc: spelling.rpc,
    result: { action: "accept", content },
  };
};

const cancelReply = (spelling: Spelling): SpelledReply => {
  if (spelling.kind === "unshown") return refusedUnshown(spelling);
  if (spelling.kind === "interaction")
    return {
      kind: "reply",
      rpc: spelling.rpc,
      result: { outcome: { outcome: "cancelled" } },
    };
  return { kind: "reply", rpc: spelling.rpc, result: { action: "cancel" } };
};

export const spellings: Spellings<Spelling> = {
  fromPermission: (id, params) =>
    isInteractionRequest(params) ? interactionRaised(id, params) : null,
  fromRequest: (id, method, params) =>
    method === "elicitation/create" ? elicitationRaised(id, params) : null,
  unshown: (id, method) => unshownRaised(WHO, id, method),
  reply: spelledReply,
  cancel: cancelReply,
};
