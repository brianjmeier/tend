import type { Schemed } from "./decode";

declare const ID: unique symbol;

export type Id<Kind extends string> = string & { readonly [ID]: Kind };

export type IdRefusal = {
  readonly kind: string;
  readonly text: string;
  readonly grammar: string;
};

export type ParsedId<T> =
  | { readonly kind: "id"; readonly id: T }
  | { readonly kind: "refused"; readonly refusal: IdRefusal };

export type IdKind<T> = Schemed<T> & {
  readonly name: string;
  readonly grammar: string;
  readonly parse: (text: string) => ParsedId<T>;
  readonly spelled: (text: string) => T;
};

const LONGEST = 128;
const FENCE = "fence.";

const isLetterOrDigit = (char: string): boolean => /^[A-Za-z0-9]$/.test(char);
const MARKS = "._:-";
const MODEL_MARKS = `${MARKS}[]`;

const passesParts = (
  text: string,
  parts: readonly string[],
  marks: string,
  longest: number,
): boolean =>
  text.length > 0 &&
  text.length <= longest &&
  parts.every(
    (part) =>
      part.length > 0 &&
      isLetterOrDigit(part[0]!) &&
      [...part].every((char) => isLetterOrDigit(char) || marks.includes(char)),
  );

export const passes = (text: string): boolean =>
  passesParts(text, [text], MARKS, LONGEST);

const passesModel = (text: string): boolean =>
  passesParts(text, text.split("/"), MODEL_MARKS, LONGEST);

const SETTING_GRAMMAR =
  "1 to 134 letters, digits, '.', '_', ':' or '-', starting with a letter or digit";

const passesSetting = (text: string): boolean =>
  passesParts(text, [text], MARKS, LONGEST + FENCE.length);

const passesSegment = (text: string): boolean =>
  passes(text) && !/[A-Z:]/.test(text);

const passesLadder = (text: string): boolean =>
  passesParts(text, text.split(" "), MARKS, LONGEST);

export const GRAMMAR =
  "1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit";

const LADDER_GRAMMAR =
  "1 to 128 letters, digits, '.', '_', ':', '-' or one space between words, each word starting with a letter or digit";

export const ONE_WORD =
  "1 to 128 letters, digits, '_', ':' or '-', starting with a letter or digit, and no '.'";

export const isOneWord = (text: string): boolean =>
  passes(text) && !text.includes(".");

export const idKind = <T extends string>(
  name: string,
  grammar: string,
  check: (text: string) => boolean,
): IdKind<T> => {
  const parse = (text: string): ParsedId<T> =>
    check(text)
      ? { kind: "id", id: text as T }
      : { kind: "refused", refusal: { kind: name, text, grammar } };
  return {
    name,
    grammar,
    schema: { type: "string", description: grammar },
    shape: { id: name },
    parse,
    spelled: (text) => {
      const parsed = parse(text);
      if (parsed.kind === "refused")
        throw new Error(idRefusalWords(parsed.refusal));
      return parsed.id;
    },
    decode: (value, where, refuse) => {
      if (typeof value !== "string")
        return refuse(`${where} must be a ${name}`);
      const parsed = parse(value);
      return parsed.kind === "id"
        ? parsed.id
        : refuse(`${where}: ${idRefusalWords(parsed.refusal)}`);
    },
  };
};

export const idRefusalWords = (refusal: IdRefusal): string =>
  `not a ${refusal.kind}: ${JSON.stringify(refusal.text)} (${refusal.grammar})`;

const common = <T extends string>(name: string): IdKind<T> =>
  idKind<T>(name, GRAMMAR, passes);

export type ComponentId = Id<"ComponentId">;
export type RegionId = Id<"RegionId">;
export type TendyId = Id<"TendyId">;
export type CallId = Id<"AskId">;
export type RoleId = Id<"RoleId">;
export type ProgramName = Id<"ProgramName">;
export type CheckId = Id<"CheckId">;
export type PageId = Id<"PageId">;
export type ThreadId = Id<"ThreadId">;
export type SettingId = Id<"SettingId">;
export type JobId = Id<"JobId">;
export type ModelId = Id<"ModelId">;
export type SkillName = Id<"SkillName">;
export type ToolkitId = Id<"ToolkitId">;
export type LadderName = Id<"LadderName">;
export type CardId = Id<"CardId">;
export type Effort = Id<"Effort">;
export type SayId = Id<"SayId">;
export type ResultId = Id<"ResultId">;

export const ToolkitId = idKind<ToolkitId>("ToolkitId", ONE_WORD, isOneWord);
export const ComponentId = idKind<ComponentId>(
  "ComponentId",
  "a toolkit's id, a dot and one of its components: board.garden",
  (text) => {
    const dot = text.indexOf(".");
    return (
      dot > 0 && isOneWord(text.slice(0, dot)) && isOneWord(text.slice(dot + 1))
    );
  },
);
export const componentId = (toolkit: ToolkitId, name: string): ComponentId =>
  `${toolkit}.${name}` as ComponentId;

export const toolkitOfComponent = (component: ComponentId): ToolkitId =>
  component.slice(0, component.indexOf(".")) as ToolkitId;

export const nameOfComponent = (component: ComponentId): string =>
  component.slice(component.indexOf(".") + 1);

export const RegionId = common<RegionId>("RegionId");
export const TendyId = common<TendyId>("TendyId");
export const CallId = common<CallId>("AskId");
export const RoleId = common<RoleId>("RoleId");
export const ProgramName = common<ProgramName>("ProgramName");
export const CheckId = common<CheckId>("CheckId");
export const PageId = common<PageId>("PageId");
export const ThreadId = common<ThreadId>("ThreadId");
export const LadderName = idKind<LadderName>(
  "LadderName",
  LADDER_GRAMMAR,
  passesLadder,
);
export const CardId = common<CardId>("CardId");
export const Effort = common<Effort>("Effort");
export const SayId = common<SayId>("SayId");
export const ResultId = common<ResultId>("ResultId");
export const SettingId = idKind<SettingId>(
  "SettingId",
  SETTING_GRAMMAR,
  passesSetting,
);
export const JobId = idKind<JobId>("JobId", SETTING_GRAMMAR, passesSetting);
export const ModelId = idKind<ModelId>(
  "ModelId",
  "1 to 128 letters, digits, '.', '_', ':', '-', '[', ']' or '/', each part between slashes starting with a letter or digit",
  passesModel,
);
export const SkillName = idKind<SkillName>(
  "SkillName",
  "1 to 128 lowercase letters, digits, '.', '_' or '-', starting with a lowercase letter or digit",
  passesSegment,
);
