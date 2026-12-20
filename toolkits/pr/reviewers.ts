export const reviewerOf = (asked: string): string =>
  asked.trim().replace(/^@/, "");

export const sameReviewer = (one: string, other: string): boolean =>
  one.toLowerCase() === other.toLowerCase();

export const together = (logins: readonly string[]): string =>
  logins.length < 2
    ? logins.join("")
    : `${logins.slice(0, -1).join(", ")} and ${logins.at(-1)!}`;

export const REFUSED_BY_GITHUB = "GitHub refused to request review from ";
