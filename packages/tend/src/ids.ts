import {
  GRAMMAR,
  idKind,
  isOneWord,
  ONE_WORD,
  passes,
  ToolkitId,
  type Id,
} from "../../protocol/src/index";

export { ToolkitId };

export type ToolName = Id<"ToolName">;
export type CallName = Id<"CallName">;
export type ListenerId = Id<"ListenerId">;
export type PublishedName = Id<"PublishedName">;

export const ToolName = idKind<ToolName>("ToolName", ONE_WORD, isOneWord);
export const PublishedName = idKind<PublishedName>(
  "PublishedName",
  ONE_WORD,
  isOneWord,
);
export const CallName = idKind<CallName>(
  "CallName",
  "a toolkit's id, a dot and one of its tools: hours.now",
  (text) => {
    const dot = text.indexOf(".");
    return (
      dot > 0 && isOneWord(text.slice(0, dot)) && isOneWord(text.slice(dot + 1))
    );
  },
);
export const ListenerId = idKind<ListenerId>("ListenerId", GRAMMAR, passes);

export const callName = (toolkit: ToolkitId, tool: ToolName): CallName =>
  `${toolkit}.${tool}` as CallName;

export const toolkitOf = (call: CallName): ToolkitId =>
  call.slice(0, call.indexOf(".")) as ToolkitId;

export const toolOf = (call: CallName): ToolName =>
  call.slice(call.indexOf(".") + 1) as ToolName;

export const callsNamed = (words: string): readonly CallName[] =>
  [...words.matchAll(/`([^`\s]+)`/g)].flatMap(([, spelled]) => {
    const parsed = CallName.parse(spelled!);
    return parsed.kind === "refused" ? [] : [parsed.id];
  });

export const sourceName = (
  toolkit: ToolkitId,
  published: PublishedName,
): string => `${toolkit}.${published}`;
