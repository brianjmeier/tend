import {
  inReach,
  tendiesNamed,
  tendTool,
  type Gated,
  type GatedCall,
  type Json,
  type MadeBy,
  type Roster,
  type Settle,
} from "tend";

import { touchesCredential } from "./credential";
import { printsEnvironment } from "./environment";
import { UNMATCHED, type Answered } from "./rules";

export const RULES = [
  "window-credential",
  "whole-environment",
  "reviewer-runs-nothing",
  "native-asks",
  "reads-in-reach",
  "shared-rules",
] as const;

export type RuleId = (typeof RULES)[number];

export const NATIVE_ASKS: readonly string[] = ["AskUserQuestion", "ask_user"];

export const REVIEWER = "safety-reviewer";

export const VERDICT = "safety-rules.verdict";

export const REVIEWER_RUNS_NOTHING =
  "The Safety reviewer answers checks and runs nothing else";

export const NATIVE_ASK_GOES =
  "A program's own question goes to the person as a Tend ask.";

export const READS_IN_REACH =
  "A Tendy reads its own result, peers, listeners and ended Tendies, the results of the Tendies beside it and below it, the values of its garden and the gardens above it, and what Tend's own tools say they do, without a reviewer: a reviewer sees the call, never the words it reads. A rule or decision that names the read still holds.";

const READS_OWN_REACH: readonly string[] = [
  "garden.peers",
  "garden.archived",
  "tendy.listeners",
  "values.read",
];

const RESULT = "garden.result";

const TOOL_SEARCH = "ToolSearch";

const BY_NAME = "select:";

export type Judged =
  | Extract<Answered, { readonly kind: "ruled" }>
  | {
      readonly kind: "review";
      readonly reason: string;
      readonly needsWords: boolean;
    };

const textIn = (input: Json, field: string): string | null => {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    return null;
  const value = (input as { readonly [key: string]: Json })[field];
  return typeof value === "string" ? value : null;
};

const looksUpTends = (query: string): boolean =>
  query.startsWith(BY_NAME) &&
  query
    .slice(BY_NAME.length)
    .split(",")
    .every((name) => tendTool(name.trimStart()) !== null);

const readsInReach = (
  gated: Gated,
  caller: GatedCall["caller"],
  roster: Roster,
): boolean => {
  if (gated.kind === "program")
    return (
      gated.tool === TOOL_SEARCH &&
      looksUpTends(textIn(gated.input, "query") ?? "")
    );
  if (gated.kind !== "tool") return false;
  if (READS_OWN_REACH.includes(gated.call)) return true;
  if (gated.call !== RESULT) return false;
  const of = textIn(gated.input, "of");
  return (
    of !== null && tendiesNamed(of, inReach(roster, caller.who)).length === 1
  );
};

export const ruleFor = (
  call: GatedCall,
  roster: Roster,
  home: string,
): RuleId => {
  const gated = call.gated;
  if (touchesCredential(gated, home)) return "window-credential";
  if (printsEnvironment(gated, home)) return "whole-environment";
  if (call.caller.role === REVIEWER) return "reviewer-runs-nothing";
  if (gated.kind === "program" && NATIVE_ASKS.includes(gated.tool))
    return "native-asks";
  if (readsInReach(gated, call.caller, roster)) return "reads-in-reach";
  return "shared-rules";
};

export const readsJudged = (answered: Answered): Judged => {
  if (answered.kind === "ruled") return answered;
  if (answered.reason === UNMATCHED)
    return {
      kind: "ruled",
      ruling: { kind: "allow", reason: READS_IN_REACH, words: null },
    };
  return { kind: "review", reason: answered.reason, needsWords: false };
};

export const nativeAskRuling = (): Settle => ({
  kind: "allow",
  reason: NATIVE_ASK_GOES,
  words: null,
});

export const reviewerRuling = (gated: Gated): Settle =>
  gated.kind === "tool" && gated.call === VERDICT
    ? { kind: "allow", reason: "The reviewer answers its check.", words: null }
    : { kind: "refuse", reason: REVIEWER_RUNS_NOTHING };

export const REVIEWED_FROM_LISTENERS: readonly string[] = ["pr.keepBlocks"];

const repeatedByListeners = (gated: Gated): boolean =>
  gated.kind === "tool" && !REVIEWED_FROM_LISTENERS.includes(gated.call);

export const sharedRuling = (
  answered: Answered,
  madeBy: MadeBy,
  gated: Gated,
): Judged => {
  if (answered.kind === "ruled") return answered;
  if (madeBy.kind === "toolkit")
    return {
      kind: "ruled",
      ruling: {
        kind: "allow",
        reason: `A toolkit's own code makes a call the shared rules leave to judgment (${answered.reason}); no Tendy made it for a reviewer to judge, and the rules do not deny it.`,
        words: null,
      },
    };
  if (madeBy.kind === "listener" && repeatedByListeners(gated))
    return {
      kind: "ruled",
      ruling: {
        kind: "allow",
        reason: `A listener repeats a call the shared rules leave to judgment (${answered.reason}); the rules do not deny it.`,
        words: null,
      },
    };
  return { kind: "review", reason: answered.reason, needsWords: false };
};
