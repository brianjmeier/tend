import type { FileFacts } from "../../../../packages/protocol/src/index";

export const NAME_MOST = 80;

const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u{2800}]/gu;

const escaped = (character: string): string =>
  `\\u{${character.codePointAt(0)!.toString(16)}}`;

const shortened = (name: string): string => {
  const letters = [...name];
  return letters.length <= NAME_MOST
    ? name
    : `${letters.slice(0, NAME_MOST).join("")}…`;
};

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

export const comingWords = (coming: readonly FileFacts[]): string | null =>
  coming.length === 0
    ? null
    : `The person is sharing ${named(coming)}, still uploading. Look for the files in a later message.`;
