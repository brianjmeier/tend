import type { BoundAsk, DrawnAsk, DrawnAsks } from "../../tend/src/describe";
import { noteOf } from "./facts";
import { KIT_LANGUAGE } from "./kit";
import {
  mergedText,
  placedDeepIn,
  placedIn,
  statementsIn,
  type Placed,
} from "./language";
import { Ask } from "./parts/ask/ask";

const OWN_STATEMENT =
  "an Ask stands as its own statement, such as q1 = Ask(...), placed where the question belongs: write the note as root = ... with the Ask beside the parts it is about";

const ABOUT_STATEMENTS =
  "an Ask's about names statements of this note, such as [plan, ke], or [] for none";

const callsAsk = (text: string): boolean =>
  /(^|[^A-Za-z0-9_])Ask\s*\(/.test(text);

const drawnOf = (placed: Placed): DrawnAsk | string => {
  const read = Ask.props.safeParse(placed.props);
  if (!read.success)
    return `the Ask ${placed.statement ?? ""} is not written as Ask(key, question, options, holdsUp, assumption, minutes, about): ${read.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`.trim()).join("; ")}`;
  const about = read.data.about.map((one) => placedIn(one)?.statement ?? null);
  if (placed.statement === null) return OWN_STATEMENT;
  if (about.some((one) => one === null)) return ABOUT_STATEMENTS;
  const { key, question, options, holdsUp, assumption, minutes } = read.data;
  return {
    statement: placed.statement,
    key,
    question,
    options: options.map(([label, consequence, lean]) => ({
      label,
      consequence,
      lean: lean === "lean",
    })),
    holdsUp,
    assumption,
    minutes,
    about: about.filter((one) => one !== null),
  };
};

export const drawnAsksIn = (statements: string): DrawnAsks => {
  if (!callsAsk(statements)) return { kind: "drawn", asks: [] };
  const single = statementsIn(statements.trim()).length === 0;
  const placed = placedDeepIn(
    KIT_LANGUAGE.parse(single ? `root = ${statements.trim()}` : statements)
      .root,
  ).filter((one) => one.part === Ask.name);
  if (single)
    return placed.length === 0
      ? { kind: "drawn", asks: [] }
      : { kind: "refused", reasons: [OWN_STATEMENT] };
  const read = placed.map(drawnOf);
  const reasons = read.filter((one) => typeof one === "string");
  if (reasons.length > 0)
    return { kind: "refused", reasons: [...new Set(reasons)] };
  const asks = read.filter((one) => typeof one !== "string");
  const keys = asks.map((one) => one.key);
  const twice = keys.filter((key, at) => keys.indexOf(key) !== at);
  return twice.length > 0
    ? {
        kind: "refused",
        reasons: [...new Set(twice)].map(
          (key) =>
            `the key ${JSON.stringify(key)} names two Asks in this note: give each its own key`,
        ),
      }
    : { kind: "drawn", asks };
};

export const askedIn = (text: string): readonly string[] =>
  placedDeepIn(KIT_LANGUAGE.parse(text).root).flatMap((one) =>
    one.part === "Decision" && typeof one.props.ask === "string"
      ? [one.props.ask]
      : [],
  );

export const boundIn = (
  statements: string,
  bound: readonly BoundAsk[],
): string =>
  mergedText(
    statements,
    bound
      .map(
        (one) =>
          `${one.statement} = Decision(${JSON.stringify(one.ask)}, [${one.about.join(", ")}])`,
      )
      .join("\n"),
  );

export const askedAboutIn = (
  text: string,
): ReadonlyMap<string, readonly string[]> => {
  const about = new Map<string, string[]>();
  for (const one of placedDeepIn(KIT_LANGUAGE.parse(text).root)) {
    if (
      one.part !== "Decision" ||
      typeof one.props.ask !== "string" ||
      !Array.isArray(one.props.about)
    )
      continue;
    for (const statement of one.props.about.map(
      (each) => placedIn(each)?.statement ?? null,
    )) {
      if (statement === null) continue;
      const asks = about.get(statement) ?? [];
      if (!asks.includes(one.props.ask))
        about.set(statement, [...asks, one.props.ask]);
    }
  }
  return about;
};

const notedIn = (
  value: unknown,
  note: string | null,
): readonly (readonly [string, string])[] => {
  if (Array.isArray(value)) return value.flatMap((one) => notedIn(one, note));
  const placed = placedIn(value);
  if (placed === null) return [];
  const within = noteOf(placed.part, placed.statement, note);
  const own =
    placed.part === "Decision" &&
    typeof placed.props.ask === "string" &&
    within !== null
      ? [[placed.props.ask, within] as const]
      : [];
  return [
    ...own,
    ...Object.values(placed.props).flatMap((one) => notedIn(one, within)),
  ];
};

export const askNotesIn = (text: string): ReadonlyMap<string, string> =>
  new Map(notedIn(KIT_LANGUAGE.parse(text).root, null));
