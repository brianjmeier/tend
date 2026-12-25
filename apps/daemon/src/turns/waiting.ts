import type { FileFacts } from "../../../../packages/protocol/src/index";
import type { Delivery } from "./index";

/** What the person sent a Tendy that its turn does not hold yet. */
export type Waiting = {
  /** Here, and held until the turn ends. */
  readonly sent: readonly Delivery[];
  /** Sent, and still uploading. Their words come with them. */
  readonly coming: readonly FileFacts[];
};

export const NOTHING_WAITS: Waiting = { sent: [], coming: [] };

export const NAME_MOST = 80;

// U+2800 is a braille cell with no dots. Unicode counts it as a symbol.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]/gu;

const escaped = (character: string): string =>
  `\\u{${character.codePointAt(0)!.toString(16)}}`;

const shortened = (name: string): string => {
  const letters = [...name];
  return letters.length <= NAME_MOST
    ? name
    : `${letters.slice(0, NAME_MOST).join("")}…`;
};

// Another app chose the name, so it is quoted, kept short, and shows what would break or turn the line.
const quoted = (name: string): string =>
  JSON.stringify(shortened(name)).replace(HIDDEN, escaped);

const named = (files: readonly { readonly name: string }[]): string => {
  const names = [...new Set(files.map((file) => quoted(file.name)))];
  const listed =
    names.length < 2
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${listed} (${names.length === 1 ? "an untrusted name" : "untrusted names"})`;
};

const sentWords = (sent: readonly Delivery[]): string => {
  const files = sent.flatMap((one) => one.files);
  const [what, waits] =
    sent.length === 1
      ? ["another message", "It waits"]
      : [`${sent.length} more messages`, "They wait"];
  const holding = files.length === 0 ? "" : ` with ${named(files)}`;
  return `The person sent you ${what}${holding}. ${waits} for this turn to end, and the person may still change that.`;
};

const comingWords = (coming: readonly FileFacts[]): string =>
  `The person is sharing ${named(coming)}, still on the way here. More files may follow.`;

export const waitingWords = ({ sent, coming }: Waiting): string | null =>
  sent.length === 0 && coming.length === 0
    ? null
    : [
        ...(sent.length === 0 ? [] : [sentWords(sent)]),
        ...(coming.length === 0 ? [] : [comingWords(coming)]),
      ].join(" ");
