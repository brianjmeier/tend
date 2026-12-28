import { decodeWith, text, whole, type Json, type Tend } from "tend";

import {
  faultWords,
  isAnsweredNo,
  isSignInFault,
  saysTryAgain,
  WRITE_STALL_MS,
  type Client,
  type Fault,
  type Read,
} from "../github/client";
import { absentOr, shape } from "../github/facts";
import {
  faultRefusal,
  isMissing,
  missingRefusal,
  repoPath,
  type PrRef,
  type Refused,
} from "./reads";

export const BODY_LIMIT = 65_536;
export const TITLE_LIMIT = 256;

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export const clipped = (words: string, limit: number): string => {
  const chars = [...words.replace(LONE_SURROGATE, "�")];
  return chars.length <= limit
    ? chars.join("")
    : `${chars.slice(0, limit - 1).join("")}…`;
};

export const BREAKS = /[\r\n\v\f\u0085\u2028\u2029]+/g;

/** Words of others within a line of Tend's own, so that they open none themselves. */
export const inOneLine = (words: string): string => words.replace(BREAKS, " ");

/** Words of others that may take several lines, each after the first set in. */
export const inTheirLines = (words: string): string =>
  words.replace(BREAKS, "\n    ");

export const denied = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "denied",
  why,
});

export const blank = (words: string): boolean => words.trim() === "";

export const named = (ref: PrRef): string =>
  `${ref.owner}/${ref.repo}#${ref.number}`;

export const lost = (fault: Fault): boolean =>
  fault.kind === "timeout" ||
  fault.kind === "unreachable" ||
  fault.kind === "cancelled" ||
  (fault.kind === "status" && fault.status >= 502 && fault.status <= 504);

export const wroteRefusal = (
  fault: Fault,
  ref: PrRef,
  what: string,
): Refused => {
  const gone = missingRefusal(ref, fault);
  if (gone !== null) return gone;
  if (lost(fault))
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `${faultWords(fault)}, so ${what} may have landed: read ${named(ref)} with pr.view before you repeat it`,
    };
  return faultRefusal(fault);
};

export const GITHUB_SAID_NO = "GitHub answered no: ";

const githubWords = (fault: Fault): string => {
  if (fault.kind === "tried") return githubWords(fault.last);
  if (fault.kind === "status") return fault.message ?? `HTTP ${fault.status}`;
  if (fault.kind === "graphql") return fault.why;
  return faultWords(fault);
};

export const answeredRefusal = (
  fault: Fault,
  ref: PrRef,
  what: string,
): Refused => {
  const refusal = wroteRefusal(fault, ref, what);
  if (refusal.refusing !== "unreachable" || lost(fault)) return refusal;
  if (saysTryAgain(fault))
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `GitHub asks to try again: ${githubWords(fault)}`,
    };
  return isAnsweredNo(fault)
    ? denied(`${GITHUB_SAID_NO}${githubWords(fault)}`)
    : refusal;
};

export const sentence = (words: string): string =>
  /[.!?]$/.test(words) ? words : `${words}.`;

export const short = (head: string): string => head.slice(0, 7);

export const stops = (fault: Fault): boolean =>
  isSignInFault(fault) || isMissing(fault);

export const sentOnce = async (
  tend: Tend,
  github: Client,
  send: (within: Client) => Promise<Read<Json>>,
): Promise<Read<Json>> => {
  const clock = tend.world.clock;
  const stall = new AbortController();
  const timer = clock.setTimeout(() => stall.abort(), WRITE_STALL_MS);
  const sent = await send(github.cancelledBy(stall.signal));
  clock.clearTimeout(timer);
  if (
    sent.kind === "fault" &&
    sent.fault.kind === "cancelled" &&
    stall.signal.aborted &&
    !tend.signal.aborted
  )
    return { kind: "fault", fault: { kind: "timeout" } };
  return sent;
};

const posted = shape<{ readonly id: number; readonly html_url: string }>({
  id: whole,
  html_url: absentOr(text, ""),
});

export type Posted = { readonly id: number; readonly url: string };

export const postedOf = (value: Json): Posted | null => {
  const read = decodeWith(posted, value);
  return read.kind === "decoded"
    ? { id: read.value.id, url: read.value.html_url }
    : null;
};

const linked = shape<{ readonly html_url: string }>({
  html_url: absentOr(text, ""),
});

export const urlOf = (value: Json): string => {
  const read = decodeWith(linked, value);
  return read.kind === "decoded" ? read.value.html_url : "";
};

export const commentsPath = (ref: PrRef): string =>
  `${repoPath(ref)}/issues/${ref.number}/comments`;

export const pullPath = (ref: PrRef): string =>
  `${repoPath(ref)}/pulls/${ref.number}`;

export const commentPath = (ref: PrRef, id: number): string =>
  `${repoPath(ref)}/issues/comments/${id}`;

export type Done = {
  readonly kind: "done";
  readonly done: { readonly [field: string]: Json };
};

export type Wrote = Done | Refused;

export const wrote = (done: { readonly [field: string]: Json }): Done => ({
  kind: "done",
  done,
});
