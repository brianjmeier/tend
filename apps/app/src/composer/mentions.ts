import { MENU_ROWS } from "./commands";

export type Mention = { readonly start: number; readonly query: string };

export type Mentionable = { readonly id: string; readonly name: string };

export const mentionQueryOf = (
  draft: string,
  caret: number,
): Mention | null => {
  const before = draft.slice(0, caret);
  const match = /(^|\s)@((?:[a-z0-9-]+ )*[a-z0-9-]*)$/i.exec(before);
  if (match === null) return null;
  if (/^[a-z0-9-]/i.test(draft.slice(caret))) return null;
  const query = match[2]!;
  return { start: before.length - query.length - 1, query };
};

export const mentionRowsOf = <T extends Mentionable>(
  tendies: readonly T[],
  query: string,
  own: string,
): readonly T[] => {
  const lower = query.toLowerCase();
  const others = tendies.filter((tendy) => tendy.id !== own);
  const called = (tendy: T): string => tendy.name.toLowerCase();
  const starts = others.filter((tendy) => called(tendy).startsWith(lower));
  const holds = others.filter(
    (tendy) =>
      !called(tendy).startsWith(lower) && called(tendy).includes(lower),
  );
  return [...starts, ...holds].slice(0, MENU_ROWS);
};

export const completeMention = (
  draft: string,
  mention: Mention,
  name: string,
): { readonly draft: string; readonly caret: number } => {
  const inserted = `@${name} `;
  const end = mention.start + 1 + mention.query.length;
  return {
    draft: draft.slice(0, mention.start) + inserted + draft.slice(end),
    caret: mention.start + inserted.length,
  };
};
