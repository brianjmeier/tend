import { fieldsOf, isFields, textOf, type Fields } from "./fields";
import {
  ASK_QUESTIONS_AT_MOST,
  headedBy,
  type AskAnswer,
  type Asked,
  type AskedId,
  type AskedOption,
  type AskedQuestion,
  type Reply,
} from "./index";

type FieldType = "string" | "number" | "integer" | "boolean" | "enum" | "enums";

type Choice = { readonly value: string; readonly label: string };

type Field = {
  readonly key: string;
  readonly type: FieldType;
  readonly required: boolean;
  readonly choices: readonly Choice[];
};

export type Remembered =
  | { readonly kind: "form"; readonly fields: readonly Field[] }
  | { readonly kind: "url" }
  | { readonly kind: "unreadable" };

export type Elicitation = {
  readonly id: AskedId;
  readonly server: string;
  readonly message: string;
  readonly mode: string;
  readonly form: boolean;
  readonly schema: unknown;
  readonly url: string | null;
  readonly title: string | null;
};

export type Elicited = {
  readonly asked: Asked;
  readonly remembered: Remembered;
};

export type ElicitationResult =
  | {
      readonly kind: "result";
      readonly action: "accept" | "decline" | "cancel";
      readonly content: Fields | null;
    }
  | { readonly kind: "refused"; readonly why: string };

export const COMPLETED = "I've completed it";
export const ACCEPT = "Accept";
export const DECLINE = "Decline";
const YES = "Yes";
const NO = "No";

const option = (label: string, description: string): AskedOption => ({
  label,
  description,
  recommended: false,
});

const enumChoices = (schema: Fields): readonly Choice[] | null => {
  const titled =
    [schema.oneOf, schema.anyOf].find((one): one is readonly unknown[] =>
      Array.isArray(one),
    ) ?? null;
  if (titled !== null) {
    const choices = titled.flatMap((one) =>
      isFields(one) && typeof one.const === "string" && one.const !== ""
        ? [{ value: one.const, label: textOf(one.title) ?? one.const }]
        : [],
    );
    return choices.length === titled.length && choices.length > 0
      ? choices
      : null;
  }
  if (!Array.isArray(schema.enum)) return null;
  const names = Array.isArray(schema.enumNames) ? schema.enumNames : [];
  const choices = schema.enum.flatMap((value, at) =>
    typeof value === "string" && value !== ""
      ? [{ value, label: textOf(names[at]) ?? value }]
      : [],
  );
  return choices.length === schema.enum.length && choices.length > 0
    ? choices
    : null;
};

type FieldAsk = { readonly field: Field; readonly question: AskedQuestion };

const asked = (
  words: string,
  options: readonly AskedOption[],
  several: boolean,
  ownWords: AskedQuestion["ownWords"],
): AskedQuestion => ({ words, options, several, ownWords });

const fieldAsk = (
  key: string,
  schema: unknown,
  required: boolean,
): FieldAsk | null => {
  if (key === "" || !isFields(schema)) return null;
  const title = textOf(schema.title);
  const words = textOf(schema.description) ?? title ?? key;
  const picking = (
    type: FieldType,
    choices: readonly Choice[],
    several: boolean,
  ): FieldAsk => ({
    field: { key, type, required, choices },
    question: asked(
      words,
      choices.map((one) => option(one.label, "")),
      several,
      "none",
    ),
  });
  const typing = (type: FieldType): FieldAsk => ({
    field: { key, type, required, choices: [] },
    question: asked(words, [], false, "shown"),
  });
  if (
    schema.type === "string" &&
    schema.enum === undefined &&
    schema.oneOf === undefined &&
    schema.anyOf === undefined
  )
    return typing("string");
  if (schema.type === "number" || schema.type === "integer")
    return typing(schema.type);
  if (schema.type === "boolean")
    return picking(
      "boolean",
      [
        { value: "true", label: YES },
        { value: "false", label: NO },
      ],
      false,
    );
  const listed = schema.type === "array" ? schema.items : null;
  const choices =
    schema.type === "string"
      ? enumChoices(schema)
      : enumChoices(fieldsOf(listed));
  if (choices === null || (schema.type !== "string" && schema.type !== "array"))
    return null;
  return picking(
    schema.type === "string" ? "enum" : "enums",
    choices,
    schema.type === "array",
  );
};

const formOf = (schema: unknown): readonly FieldAsk[] | null => {
  if (
    !isFields(schema) ||
    (schema.type !== undefined && schema.type !== "object") ||
    !isFields(schema.properties)
  )
    return null;
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key): key is string => typeof key === "string")
    : [];
  const entries = Object.entries(schema.properties);
  if (entries.length > ASK_QUESTIONS_AT_MOST) return null;
  const fields = entries.map(([key, property]) =>
    fieldAsk(key, property, required.includes(key)),
  );
  return fields.every((one): one is FieldAsk => one !== null) ? fields : null;
};

const headOf = (elicitation: Elicitation): string =>
  elicitation.title ?? `${elicitation.server} asks`;

export const elicitationAsked = (elicitation: Elicitation): Elicited => {
  const { id, message } = elicitation;
  const head = headOf(elicitation);
  const one = (
    words: string,
    options: readonly AskedOption[],
    remembered: Remembered,
  ): Elicited => ({
    asked: {
      id,
      title: head,
      questions: headedBy(head, [asked(words, options, false, "none")]),
      deadlineMs: null,
    },
    remembered,
  });
  if (
    !elicitation.form &&
    elicitation.mode === "url" &&
    elicitation.url !== null &&
    elicitation.url !== ""
  ) {
    return one(
      `${message}\n\n${elicitation.url}`,
      [
        option(COMPLETED, "Tell the server the page is done."),
        option(DECLINE, ""),
      ],
      { kind: "url" },
    );
  }
  const fields = elicitation.form ? formOf(elicitation.schema) : null;
  if (fields !== null && fields.length === 0)
    return one(message, [option(ACCEPT, ""), option(DECLINE, "")], {
      kind: "form",
      fields: [],
    });
  if (fields !== null) {
    const questions = fields.map((one, at) =>
      at === 0 && fields.length === 1 && one.question.words !== message
        ? { ...one.question, words: `${message}\n\n${one.question.words}` }
        : one.question,
    );
    return {
      asked: {
        id,
        title: head,
        questions: headedBy(head, questions),
        deadlineMs: null,
      },
      remembered: { kind: "form", fields: fields.map((one) => one.field) },
    };
  }
  const shown = elicitation.form ? "form" : `"${elicitation.mode}" mode`;
  return {
    asked: {
      id,
      title: `${head}: ${message} Tend cannot show this request's ${shown}; dismiss it here and answer it in the program itself.`,
      questions: [],
      deadlineMs: null,
    },
    remembered: { kind: "unreadable" },
  };
};

const refused = (why: string): ElicitationResult => ({ kind: "refused", why });

type Value =
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "refused"; readonly why: string };

const valueOf = (field: Field, reply: Reply): Value => {
  const named = `The field "${field.key}"`;
  const valueFor = (label: string): string | null =>
    field.choices.find((one) => one.label === label)?.value ?? null;
  if (field.type === "string") {
    if (reply.kind !== "words")
      return { kind: "refused", why: `${named} takes words.` };
    return { kind: "value", value: reply.words };
  }
  if (field.type === "number" || field.type === "integer") {
    if (reply.kind !== "words")
      return { kind: "refused", why: `${named} takes a number.` };
    const value = Number(reply.words.trim());
    if (
      !Number.isFinite(value) ||
      (field.type === "integer" && !Number.isInteger(value))
    )
      return {
        kind: "refused",
        why: `${named} takes ${field.type === "integer" ? "a whole number" : "a number"}, not "${reply.words}".`,
      };
    return { kind: "value", value };
  }
  if (reply.kind !== "picked")
    return { kind: "refused", why: `${named} takes one of its options.` };
  const values = reply.labels.map(valueFor);
  if (values.some((value) => value === null))
    return {
      kind: "refused",
      why: `${named} takes ${field.type === "enums" ? "some" : "one"} of its options.`,
    };
  if (field.type === "boolean")
    return { kind: "value", value: values[0] === "true" };
  return { kind: "value", value: field.type === "enums" ? values : values[0] };
};

export const elicitationResult = (
  remembered: Remembered,
  answer: AskAnswer,
): ElicitationResult => {
  if (answer.kind === "dismissed")
    return { kind: "result", action: "cancel", content: null };
  if (remembered.kind === "unreadable")
    return refused("Tend cannot show this request; dismiss it.");
  if (remembered.kind === "url" || remembered.fields.length === 0) {
    const picked = answer.replies[0];
    const label = picked?.kind === "picked" ? picked.labels[0] : undefined;
    if (label === DECLINE)
      return { kind: "result", action: "decline", content: null };
    if (label === COMPLETED || label === ACCEPT)
      return {
        kind: "result",
        action: "accept",
        content: remembered.kind === "form" ? {} : null,
      };
    return refused("The elicitation takes one of its options.");
  }
  const content: Record<string, unknown> = {};
  for (const [at, field] of remembered.fields.entries()) {
    const value = valueOf(field, answer.replies[at]!);
    if (value.kind === "refused") return refused(value.why);
    Object.defineProperty(content, field.key, {
      value: value.value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { kind: "result", action: "accept", content: fieldsOf(content) };
};
