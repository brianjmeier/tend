import {
  decodedOr,
  nullable,
  struct,
  text,
  whole,
  type Json,
  type Tend,
} from "tend";

import { isSameRepository, type Repository } from "./guardians";
import { isBot, type Facts } from "./intake";
import { sameLogin } from "./authors";

export const TITLE = "Review a pull request";
export const BUTTON = "Review PR";
export const FIELD = "#123 or GitHub URL";
export const POSTING =
  "The Reviewer shares progress and posts the review on GitHub under your name. Risky approvals wait for your confirmation.";
export const QUEUED =
  "The Reviewer will start within a minute. Select the PR title to chat once it starts.";

export const numberOf = (
  value: string,
  repository: Repository,
): number | null => {
  const input = value.trim();
  const short = /^#?([1-9]\d*)$/.exec(input);
  const url =
    /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/([1-9]\d*)(?:\/(?:files|commits|checks)?)?(?:[?#].*)?$/i.exec(
      input,
    );
  if (
    url !== null &&
    !isSameRepository({ owner: url[1]!, repo: url[2]! }, repository)
  )
    return null;
  const number = Number(short?.[1] ?? url?.[3]);
  return Number.isSafeInteger(number) ? number : null;
};

export const unavailable = (one: Facts): string | null => {
  if (one.state !== "open") return "This pull request has already closed.";
  if (one.fork)
    return "Tend cannot check out a pull request from a fork. Review it on GitHub.";
  if (one.tend === null)
    return "Sign in to GitHub before starting this review.";
  if (sameLogin(one.author.login, one.tend))
    return "Your GitHub account cannot approve or request changes on its own pull request.";
  if (isBot(one.author)) return "This garden skips pull requests from bots.";
  return null;
};

export type Request = Repository & {
  number: number;
  head: string;
  round: number;
  why: string | null;
};
const request = struct<Request>({
  owner: text,
  repo: text,
  number: whole,
  head: text,
  round: whole,
  why: nullable(text),
});
export const read = (raw: Json | null) =>
  decodedOr<Request | null>(request, raw, null);
export const prefix = (garden: string) => `manual ${garden.toLowerCase()}/`;

export const form = async (tend: Tend): Promise<Json> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(prefix(tend.caller.garden)),
  );
  const requests = (await Promise.all(keys.map((key) => tend.store.get(key))))
    .map(read)
    .filter((ask): ask is Request => ask !== null);
  return formOf(requests);
};

export const formOf = (requests: readonly Request[]): Json => {
  const empty = {
    reference: null,
    address: null,
    opens: null,
    group: null,
    tags: [],
    progress: null,
    also: null,
  };
  return {
    from: TITLE,
    groups: [],
    items: [
      {
        ...empty,
        id: "request",
        title: "PR number or GitHub link",
        word: null,
        tone: "plain",
        end: "",
        press: {
          label: BUTTON,
          tool: "reviewers.request",
          input: {},
          open: ["pr"],
          glyph: "play",
        },
        asks: {
          question: "Start a review of this pull request?",
          says: POSTING,
        },
      },
      ...requests.map(({ number, why, owner, repo }) => ({
        ...empty,
        id: `request-${owner}-${repo}-${number}`,
        title: `${owner}/${repo}#${number}`,
        word: why ?? QUEUED,
        tone: why === null ? "plain" : "warn",
        end: "",
        press: null,
        asks: null,
      })),
    ],
  };
};
