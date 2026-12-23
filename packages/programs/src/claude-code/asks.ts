import { unnamedReference, unnamedWords } from "../../../protocol/src/index";
import type { Held, Spoken } from "../asking";
import { wordsOf } from "../asking";
import {
  elicitationAsked,
  elicitationResult,
  type Remembered,
} from "../elicitation";
import {
  fieldsOf,
  filledTextOf,
  isFields,
  parsed,
  type Fields,
} from "../fields";
import {
  ASK_QUESTIONS_AT_MOST,
  askedId,
  headedBy,
  nothingToPick,
  type AskAnswer,
  type Asked,
  type AskedId,
  type AskedQuestion,
} from "../index";

export const ASK_USER_QUESTION = "AskUserQuestion";

export const DISMISSED =
  "The person dismissed the request without answering it: none of its options is taken, a recommended one included, so do not go ahead as if you had an answer.";

export const DECLINED = "The person declined this request.";

export const ALLOW = "Allow";

export const DENY = "Deny";

const CAN_USE_TOOL = "can_use_tool";

const ELICITATION = "elicitation";

export type Spelling =
  | {
      readonly kind: "questions";
      readonly request: string;
      readonly input: Fields;
      readonly words: readonly string[];
    }
  | { readonly kind: "tool"; readonly request: string }
  | {
      readonly kind: "elicitation";
      readonly request: string;
      readonly remembered: Remembered;
    }
  | {
      readonly kind: "unreadable";
      readonly request: string;
      readonly why: string;
    };

export type Control =
  | {
      readonly kind: "asked";
      readonly asked: Asked;
      readonly spelling: Spelling;
    }
  | { readonly kind: "back"; readonly id: AskedId }
  | { readonly kind: "refuse"; readonly frame: string }
  | { readonly kind: "none" };

type Read =
  | {
      readonly kind: "read";
      readonly questions: readonly AskedQuestion[];
      readonly words: readonly string[];
      readonly header: string | null;
    }
  | { readonly kind: "unread"; readonly why: string };

const optionsOf = (
  raw: unknown,
  text: string,
): AskedQuestion["options"] | string => {
  if (raw === undefined) return [];
  if (!Array.isArray(raw))
    return `AskUserQuestion's question "${text}" carried options Tend cannot read.`;
  const read = raw.map((option) =>
    isFields(option) ? filledTextOf(option.label) : null,
  );
  if (read.some((label) => label === null))
    return `AskUserQuestion's question "${text}" carried an option Tend cannot read.`;
  return raw.map((option, at) => ({
    label: read[at]!,
    description: filledTextOf(fieldsOf(option).description) ?? "",
    recommended: false,
  }));
};

const questionsOf = (input: Fields): Read => {
  const raw = input.questions;
  if (!Array.isArray(raw) || raw.length === 0)
    return {
      kind: "unread",
      why: "AskUserQuestion carried no questions Tend can ask.",
    };
  if (raw.length > ASK_QUESTIONS_AT_MOST)
    return {
      kind: "unread",
      why: `AskUserQuestion asked ${raw.length} questions; Tend asks at most ${ASK_QUESTIONS_AT_MOST}.`,
    };
  const questions: AskedQuestion[] = [];
  for (const entry of raw) {
    if (!isFields(entry))
      return {
        kind: "unread",
        why: "AskUserQuestion carried a malformed question.",
      };
    const text = filledTextOf(entry.question);
    if (text === null)
      return {
        kind: "unread",
        why: "AskUserQuestion carried a question without words.",
      };
    if (questions.some((one) => one.words === text))
      return {
        kind: "unread",
        why: `AskUserQuestion asked "${text}" twice; Tend cannot tell those answers apart.`,
      };
    const options = optionsOf(entry.options, text);
    if (typeof options === "string") return { kind: "unread", why: options };
    if (
      entry.multiSelect !== undefined &&
      typeof entry.multiSelect !== "boolean"
    )
      return {
        kind: "unread",
        why: `AskUserQuestion's question "${text}" carried a multi-select Tend cannot read.`,
      };
    questions.push({
      words: text,
      options,
      several: entry.multiSelect === true,
      ownWords: "shown",
    });
  }
  const header =
    raw.length === 1 ? filledTextOf(fieldsOf(raw[0]).header) : null;
  return {
    kind: "read",
    questions,
    words: questions.map((one) => one.words),
    header,
  };
};

const summaryOf = (input: unknown): string => {
  const fields = fieldsOf(input);
  const named =
    filledTextOf(fields.command) ??
    filledTextOf(fields.file_path) ??
    filledTextOf(fields.path) ??
    filledTextOf(fields.pattern) ??
    filledTextOf(fields.query) ??
    filledTextOf(fields.url);
  if (named !== null) return named;
  const text = JSON.stringify(input ?? null);
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
};

const toolAsked = (id: AskedId, request: string, fields: Fields): Control => {
  const tool = filledTextOf(fields.tool_name) ?? "tool";
  if (tool === ASK_USER_QUESTION) {
    const read = questionsOf(fieldsOf(fields.input));
    if (read.kind === "unread") {
      const title = `Claude Code asked something Tend cannot show: ${read.why} Dismiss it here; Claude Code hears that you declined.`;
      return {
        kind: "asked",
        asked: nothingToPick(id, title),
        spelling: { kind: "unreadable", request, why: read.why },
      };
    }
    const unnamed = unnamedReference([
      ...read.words,
      read.header ?? "",
      ...read.questions.flatMap((one) =>
        one.options.flatMap((option) => [option.label, option.description]),
      ),
    ]);
    if (unnamed !== null)
      return { kind: "refuse", frame: deny(request, unnamedWords(unnamed)) };
    const asked: Asked = {
      id,
      title: read.header ?? "Claude Code asks",
      questions:
        read.header === null
          ? read.questions
          : headedBy(read.header, read.questions),
      deadlineMs: null,
    };
    return {
      kind: "asked",
      asked,
      spelling: {
        kind: "questions",
        request,
        input: fieldsOf(fields.input),
        words: read.words,
      },
    };
  }
  const summary = summaryOf(fields.input);
  const description = filledTextOf(fields.description);
  const words = description === null ? summary : `${summary}\n\n${description}`;
  const shown = filledTextOf(fields.display_name) ?? tool;
  const title = shown === tool ? tool : `${shown} (${tool})`;
  const question: AskedQuestion = {
    words,
    options: [
      { label: ALLOW, description: "", recommended: false },
      { label: DENY, description: "", recommended: false },
    ],
    several: false,
    ownWords: "none",
  };
  return {
    kind: "asked",
    asked: {
      id,
      title,
      questions: headedBy(title, [question]),
      deadlineMs: null,
    },
    spelling: { kind: "tool", request },
  };
};

const elicited = (id: AskedId, request: string, fields: Fields): Control => {
  const mode = filledTextOf(fields.mode) ?? "form";
  const message = [
    filledTextOf(fields.message),
    filledTextOf(fields.description),
  ]
    .filter((line) => line !== null)
    .join("\n\n");
  const { asked, remembered } = elicitationAsked({
    id,
    server:
      filledTextOf(fields.display_name) ??
      filledTextOf(fields.mcp_server_name) ??
      "An MCP server",
    message,
    mode,
    form: mode === "form",
    schema: fields.requested_schema,
    url: filledTextOf(fields.url),
    title: filledTextOf(fields.title),
  });
  return {
    kind: "asked",
    asked,
    spelling: { kind: "elicitation", request, remembered },
  };
};

const refusalFrame = (request: string, error: string): string =>
  JSON.stringify({
    type: "control_response",
    response: { subtype: "error", request_id: request, error },
  });

export const controlOf = (line: string): Control => {
  const frame = parsed(line);
  if (frame === null) return { kind: "none" };
  const request = filledTextOf(frame.request_id);
  if (frame.type === "control_cancel_request")
    return request === null
      ? { kind: "none" }
      : { kind: "back", id: askedId(request) };
  if (frame.type !== "control_request" || request === null)
    return { kind: "none" };
  const fields = fieldsOf(frame.request);
  if (fields.subtype === CAN_USE_TOOL)
    return toolAsked(askedId(request), request, fields);
  if (fields.subtype === ELICITATION)
    return elicited(askedId(request), request, fields);
  return {
    kind: "refuse",
    frame: refusalFrame(
      request,
      `Tend does not serve ${filledTextOf(fields.subtype) ?? "unknown"} control requests.`,
    ),
  };
};

const verdict = (request: string, response: Fields): string =>
  JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: request, response },
  });

const deny = (request: string, message: string): string =>
  verdict(request, { behavior: "deny", message });

const spoken = (frame: string): Spoken => ({ kind: "spoken", frames: [frame] });

const questionsAnswer = (
  spelling: Extract<Spelling, { readonly kind: "questions" }>,
  answer: Extract<AskAnswer, { readonly kind: "replies" }>,
): string => {
  const answers = Object.fromEntries(
    spelling.words.map((words, at) => [words, wordsOf(answer.replies[at]!)]),
  );
  return verdict(spelling.request, {
    behavior: "allow",
    updatedInput: { ...spelling.input, answers },
  });
};

export const spelled = (held: Held<Spelling>, answer: AskAnswer): Spoken => {
  const spelling = held.spelling;
  if (spelling.kind === "elicitation") {
    const result = elicitationResult(spelling.remembered, answer);
    if (result.kind === "refused") return result;
    return spoken(
      verdict(
        spelling.request,
        result.content === null
          ? { action: result.action }
          : { action: result.action, content: result.content },
      ),
    );
  }
  if (spelling.kind === "unreadable")
    return spoken(
      deny(
        spelling.request,
        `The person declined a question Tend could not show them (${spelling.why}).`,
      ),
    );
  if (answer.kind === "dismissed")
    return spoken(deny(spelling.request, DISMISSED));
  if (spelling.kind === "questions")
    return spoken(questionsAnswer(spelling, answer));
  const picked = answer.replies[0];
  return spoken(
    picked?.kind === "picked" && picked.labels[0] === ALLOW
      ? verdict(spelling.request, { behavior: "allow" })
      : deny(spelling.request, DECLINED),
  );
};
