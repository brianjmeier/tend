import { list, struct, text, type Json } from "tend";

import type { Facts } from "./intake";

export type Authors = {
  readonly listed: readonly string[];
  readonly seen: readonly string[];
};

export const authors = struct<Authors>({
  listed: list(text),
  seen: list(text),
});

export const NO_AUTHORS: Authors = { listed: [], seen: [] };

export const authorsKey = (lookout: string): string =>
  `${lookout}/authors`.toLowerCase();

export const sameLogin = (one: string, other: string): boolean =>
  one.toLowerCase() === other.toLowerCase();

export const isListed = (record: Authors, login: string): boolean =>
  record.listed.some((one) => sameLogin(one, login));

export const withSeen = (
  record: Authors,
  logins: readonly string[],
): Authors => ({
  ...record,
  seen: [
    ...record.seen,
    ...logins.filter(
      (login, at) =>
        !record.seen.some((one) => sameLogin(one, login)) &&
        logins.findIndex((other) => sameLogin(other, login)) === at,
    ),
  ].sort(),
});

export const AUTHOR_RULES = "PR approval rules by author";

export const GROUPS = {
  listed: "You confirm every approval",
  others: "You confirm only risky approvals",
} as const;

const openWords = (count: number): string => {
  if (count === 0) return "No pull request open now";
  return count === 1
    ? "1 pull request open now"
    : `${count} pull requests open now`;
};

const rowOf = (
  record: Authors,
  open: readonly Facts[],
  login: string,
): Json => {
  const on = isListed(record, login);
  return {
    id: login,
    reference: null,
    title: login,
    end: openWords(
      open.filter((one) => sameLogin(one.author.login, login)).length,
    ),
    word: null,
    tone: "plain",
    press: on
      ? {
          label: "Allow routine approvals",
          tool: "reviewers.removeAuthor",
          input: { author: login },
          open: [],
          glyph: "off",
        }
      : {
          label: "Ask me every time",
          tool: "reviewers.addAuthor",
          input: { author: login },
          open: [],
          glyph: "on",
        },
    also: null,
    address: null,
    opens: null,
    asks: on
      ? {
          question: `Allow routine approvals for PRs by ${login}?`,
          says: "Routine approvals can post automatically on GitHub. You still confirm risky approvals.",
        }
      : {
          question: `Ask before approving every PR by ${login}?`,
          says: "You’ll confirm every approval before it posts on GitHub. Reviewers will check the ticket and security more closely. Requests for changes can still post automatically.",
        },
    group: on ? GROUPS.listed : GROUPS.others,
    tags: [],
    progress: null,
  };
};

export const authorsBoard = (
  record: Authors,
  open: readonly Facts[],
): Json => ({
  from: AUTHOR_RULES,
  groups: [
    { name: GROUPS.listed, waits: false },
    { name: GROUPS.others, waits: false },
  ],
  items: record.seen.map((login) => rowOf(record, open, login)),
});
