import {
  defineToolkit,
  doneAll,
  json,
  list,
  nowAt,
  refused,
  refusesNothing,
  text,
  thrownWords,
  type Answer,
  type CheckId,
  type GatedCall,
  type Json,
  type ListControl,
  type ListItem,
  type Ruling,
  type Settle,
  type Tend,
} from "tend";

import { alwaysAnswer, noDecisionWords, PERSON_ONLY } from "./always";
import { NEEDS_HOME, WINDOW_CREDENTIAL } from "./credential";
import { WHOLE_ENVIRONMENT } from "./environment";
import {
  decidesAgainst,
  decisionsRefusal,
  inForce,
  ON_OPTIONS,
  readDecisions,
  UNTIL_OPTIONS,
  type Decision,
  type Read,
} from "./decisions";
import {
  nativeAskRuling,
  readsJudged,
  REVIEWER,
  reviewerRuling,
  ruleFor,
  sharedRuling,
  type Judged,
  type RuleId,
} from "./judging";
import {
  briefWith,
  callOf,
  reviewCall,
  reviewedFrom,
  reviewerEnded,
  verdictCall,
  type Asked,
} from "./review";
import { MINUTE, refusedList } from "./refused";
import {
  decodeRules,
  holdsBack,
  narrowing,
  olderRows,
  ruleOn,
  rulesRefusal,
  type Answered,
  type Rules,
} from "./rules";

const RULES = "safety-rules.rules";
const OWN_RULES = ".pi/permissions.json";
const DECISIONS = "safety-rules.decisions";
const POLICY = "safety-rules.policy";

type Loaded =
  | {
      readonly kind: "loaded";
      readonly rules: readonly Rules[];
      readonly narrow: Rules | null;
      readonly home: string;
    }
  | { readonly kind: "refused"; readonly why: string };

type Bytes =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "missing" }
  | { readonly kind: "failed"; readonly why: string };

const isMissing = (error: unknown): boolean =>
  error instanceof Error && "kind" in error && error.kind === "missing";

const readText = async (tend: Tend, path: string): Promise<Bytes> => {
  try {
    return {
      kind: "text",
      text: new TextDecoder().decode(await tend.world.files.read(path)),
    };
  } catch (error) {
    if (isMissing(error)) return { kind: "missing" };
    return {
      kind: "failed",
      why: `${path} cannot be read: ${thrownWords(error)}`,
    };
  }
};

const parsed = (text: string): Json | null => {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return null;
  }
};

const ownRules = async (
  tend: Tend,
  cwd: string | null,
): Promise<Rules | null | string> => {
  if (cwd === null) return null;
  const own = await readText(tend, `${cwd}/${OWN_RULES}`);
  if (own.kind === "failed") return own.why;
  const file = own.kind === "text" ? parsed(own.text) : null;
  return file === null ? null : narrowing(file);
};

const ALLOWS_OR_REFUSES = { path: ["grants", "kind"], is: ["allow", "refuse"] };

const DECISIONS_LIST: ListControl = {
  kind: "list",
  titledBy: "says",
  shows: [
    ["until", "kind"],
    ["until", "at"],
  ],
  starts: {
    says: "",
    grants: { kind: "allow", on: "command", pattern: "" },
    role: null,
    until: { kind: "at", at: "" },
  },
  fields: [
    {
      path: ["says"],
      label: "Says",
      control: { kind: "text", trims: false },
      when: null,
    },
    {
      path: ["grants", "kind"],
      label: "Grants",
      control: {
        kind: "select",
        options: [
          { value: "allow", words: "Allow" },
          { value: "refuse", words: "Refuse" },
          { value: "readOnlyGit", words: "Read-only git" },
        ],
      },
      when: null,
    },
    {
      path: ["grants", "on"],
      label: "On",
      control: { kind: "select", options: ON_OPTIONS },
      when: ALLOWS_OR_REFUSES,
    },
    {
      path: ["grants", "pattern"],
      label: "Pattern",
      control: { kind: "text", trims: false },
      when: ALLOWS_OR_REFUSES,
    },
    {
      path: ["role"],
      label: "Role",
      control: { kind: "role", none: "Every role" },
      when: null,
    },
    {
      path: ["until", "kind"],
      label: "Ends",
      control: { kind: "select", options: UNTIL_OPTIONS },
      when: null,
    },
    {
      path: ["until", "at"],
      label: "Until",
      control: { kind: "moment" },
      when: { path: ["until", "kind"], is: ["at"] },
    },
  ],
};

const TIER_OPTIONS = [
  { value: "allow", words: "Allow" },
  { value: "deny", words: "Refuse, unless a more exact rule allows" },
  { value: "check", words: "Ask the reviewer" },
  { value: "denyAbsolute", words: "Always refuse" },
];

const RULES_LIST: ListControl = {
  kind: "list",
  titledBy: "pattern",
  shows: [["kind"], ["tier"]],
  starts: { kind: "command", tier: "allow", pattern: "" },
  fields: [
    {
      path: ["kind"],
      label: "Calls",
      control: { kind: "select", options: ON_OPTIONS },
      when: null,
    },
    {
      path: ["tier"],
      label: "Then",
      control: { kind: "select", options: TIER_OPTIONS },
      when: null,
    },
    {
      path: ["pattern"],
      label: "Pattern",
      control: { kind: "text", trims: false },
      when: null,
    },
  ],
};

const atOf = (from: ListItem["from"]): string | null =>
  "at" in from ? from.at : null;

const layersOf = (items: readonly ListItem[]): readonly (readonly Json[])[] => {
  const layers: { readonly from: ListItem["from"]; readonly values: Json[] }[] =
    [];
  for (const item of items) {
    const last = layers.at(-1);
    if (
      last !== undefined &&
      last.from.kind === item.from.kind &&
      atOf(last.from) === atOf(item.from)
    )
      last.values.push(item.value);
    else layers.push({ from: item.from, values: [item.value] });
  }
  return layers.map((layer) => layer.values).reverse();
};

const decodedLayers = (
  layers: readonly (readonly Json[])[],
): readonly Rules[] | string => {
  const decoded = layers.map((layer) => decodeRules([...layer]));
  return (
    decoded.find((one) => typeof one === "string") ??
    (decoded as readonly Rules[])
  );
};

const homeOf = (tend: Tend): string | null => {
  const home = tend.world.env.var("HOME");
  return home === null || home === "" ? null : home;
};

const load = async (tend: Tend, cwd: string | null): Promise<Loaded> => {
  const rules = decodedLayers(layersOf(tend.items(RULES)));
  if (typeof rules === "string")
    return {
      kind: "refused",
      why: `${RULES} is not rules (${rules}), so Safety judges nothing: choose it again in settings`,
    };
  const home = homeOf(tend);
  if (home === null)
    return {
      kind: "refused",
      why: "Safety needs HOME to expand ~/ in its rules.",
    };
  const narrow = await ownRules(tend, cwd);
  if (typeof narrow === "string") return { kind: "refused", why: narrow };
  return { kind: "loaded", rules, narrow, home };
};

const cwdOf = (call: GatedCall): string | null =>
  call.gated.kind === "command" ? call.gated.cwd : null;

const answered = async (
  tend: Tend,
  call: GatedCall,
  decisions: readonly Decision[],
): Promise<Answered> => {
  const loaded = await load(tend, cwdOf(call));
  if (loaded.kind === "refused")
    return {
      kind: "ruled",
      ruling: { kind: "refuse", reason: loaded.why },
      remember: false,
    };
  return ruleOn(call, {
    rules: loaded.rules,
    narrow: loaded.narrow,
    home: loaded.home,
    decisions,
  });
};

const chosenDecisions = (tend: Tend): Read | string => {
  const read = tend.setting(DECISIONS, list(json));
  return read.kind === "value" ? readDecisions(read.value) : read.refusal.why;
};

const answerOf = (verdict: Answered): Answer => {
  if (verdict.kind === "review")
    return doneAll({ answer: "review", reason: verdict.reason });
  return doneAll({
    answer: verdict.ruling.kind,
    reason: verdict.ruling.reason,
  });
};

// The person's own call keeps two fences: what their press runs, a setting's command included, never reads the window's credential and never prints a whole environment.
const unpressed = ({ caller, madeBy }: GatedCall): boolean =>
  caller.kind === "person" &&
  madeBy.kind !== "pressed" &&
  madeBy.kind !== "kept";

const unhomed = async (tend: Tend, call: GatedCall): Promise<true | null> =>
  unpressed(call) || homeOf(tend) !== null ? null : true;

const FENCES_PRESSES: readonly RuleId[] = [
  "window-credential",
  "whole-environment",
];

const matched =
  (rule: RuleId) =>
  async (tend: Tend, call: GatedCall): Promise<true | null> => {
    if (
      call.caller.kind === "person" &&
      (!FENCES_PRESSES.includes(rule) || unpressed(call))
    )
      return null;
    const home = homeOf(tend);
    return home !== null && ruleFor(call, tend.roster(), home) === rule
      ? true
      : null;
  };

const DECIDED_BY_RULES = ["shared-rules", "reads-in-reach"];

const alwaysAllowed = async (tend: Tend, written: string): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", PERSON_ONLY);
  const call = callOf(written);
  if (call === null)
    return refused("invalid", "call is not the gate's record of a call");
  const home = homeOf(tend);
  if (home === null) return refused("invalid", noDecisionWords(NEEDS_HOME));
  const rule = ruleFor(call, tend.roster(), home);
  if (!DECIDED_BY_RULES.includes(rule))
    return refused(
      "invalid",
      noDecisionWords(
        `Safety refused it by its ${rule} rule, which no decision changes`,
      ),
    );
  const read = chosenDecisions(tend);
  if (typeof read === "string")
    return refused("invalid", noDecisionWords(read));
  return alwaysAnswer(call.gated, home, (decision) =>
    answered(tend, call, [...read.decisions, decision]),
  );
};

const standing = (settle: Settle, remember = true): Ruling =>
  settle.kind === "allow"
    ? settle
    : {
        kind: "refuse",
        reason: settle.reason,
        stands: "until the person speaks",
        ...(remember ? {} : { remember: false as const }),
      };

const settled = async (
  tend: Tend,
  call: GatedCall,
  judged: Judged,
): Promise<Ruling> => {
  const { madeBy } = call;
  if (judged.kind === "ruled")
    return standing(
      judged.ruling,
      madeBy.kind !== "kept" || judged.remember !== false,
    );
  if (madeBy.kind === "kept" && madeBy.rulesOnly)
    return { kind: "review", answer: { kind: "unjudged", reason: "" } };
  return safetyRules.review(tend, call, {
    reason: judged.reason,
    helper: REVIEWER,
    needsWords: judged.needsWords,
  });
};

export default defineToolkit({
  id: "safety-rules",
  name: "Safety rules",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "safety",
      id: RULES,
      label: "The rules Safety judges every call by",
      default: [],
      control: RULES_LIST,
      refuses: rulesRefusal,
      older: olderRows,
      critical: {
        why: "it is the fence every call of a Tendy passes",
        runs: "never",
        tightens: holdsBack,
        widensOnlyHere: true,
      },
    },
    {
      shownOn: "page",
      job: "safety",
      id: DECISIONS,
      label: "What Safety allows or refuses, as the person decided",
      default: [],
      control: DECISIONS_LIST,
      refuses: decisionsRefusal,
      critical: {
        why: "it is the fence every call of a Tendy passes",
        runs: "never",
        tightens: decidesAgainst,
        widensOnlyHere: true,
      },
    },
    {
      shownOn: "agent",
      job: "safety",
      id: POLICY,
      label: "What the reviewer is told ordinary work looks like",
      default: "",
      control: { kind: "text", trims: false },
      refuses: refusesNothing,
      critical: {
        why: "it is the fence every call of a Tendy passes",
        runs: "never",
      },
    },
  ],
  secrets: [],
  tools: {
    classify: {
      says: "What the rules and the person's decisions chosen for the caller's garden say of a command run in cwd by the caller: allow, refuse, or review by a reviewer, and the rule that decided.",
      input: { command: "string", cwd: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const call: GatedCall = {
          check: "classify" as CheckId,
          caller: tend.caller,
          gated: { kind: "command", line: input.command, cwd: input.cwd },
          at: nowAt(tend.world.clock),
          madeBy: tend.madeBy,
        };
        return answerOf(await safetyRules.rule(tend, call));
      },
    },
    decisions: {
      says: "The decisions the person chose for the caller's garden and the gardens above it that are in force now, and the items that are not decisions, named.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const read = chosenDecisions(tend);
        if (typeof read === "string")
          return doneAll({ decisions: [], skipped: [read] });
        const at = nowAt(tend.world.clock);
        return doneAll({
          decisions: read.decisions.filter((decision) => inForce(decision, at)),
          skipped: read.skipped,
        });
      },
    },
    alwaysAllow: {
      says: "The person's own Always allow on an ask about a refused call: the decision that allows exactly that call, given the gate's record of it as JSON, or why no decision can.",
      input: { call: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => alwaysAllowed(tend, input.call),
    },
    review: {
      says: "A supervisor's own: hands a call the shared rules leave to judgment to the reviewer of the Tendy that made it, as mail from Tend, and waits for its verdict.",
      input: {
        call: "string",
        reason: "string",
        helper: "string",
        needsWords: "boolean",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const policy = tend.setting(POLICY, text);
        return policy.kind === "refused"
          ? refused("invalid", policy.refusal.why)
          : reviewCall(tend, input, briefWith(policy.value));
      },
    },
    verdict: {
      says: 'Your answer to one check, once: verdict "allow" or "refuse", a short reason the person reads, and what an allow rests on: words: [] or one { tendy, quote } citing a line the person typed, or presses: [] or one { tendy, tool, input } citing a press they made that ran the very call judged, its input written as JSON.',
      input: {
        check: "string",
        verdict: { type: "string", enum: ["allow", "refuse"] },
        reason: "string",
        words: {
          type: "array",
          items: {
            type: "object",
            properties: { tendy: "string", quote: "string" },
          },
        },
        presses: {
          type: "array",
          items: {
            type: "object",
            properties: { tendy: "string", tool: "string", input: "string" },
          },
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: (tend, input) => verdictCall(tend, input),
    },
  },
  listens: [],
  words: {},
  publishes: {
    refused: { shape: "list", every: MINUTE, params: [], read: refusedList },
  },
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "needs-home",
        when: unhomed,
        then: async () =>
          standing({ kind: "refuse", reason: NEEDS_HOME }, false),
      },
      {
        id: "window-credential",
        when: matched("window-credential"),
        then: async () =>
          standing({ kind: "refuse", reason: WINDOW_CREDENTIAL }, false),
      },
      {
        id: "whole-environment",
        when: matched("whole-environment"),
        then: async () =>
          standing({ kind: "refuse", reason: WHOLE_ENVIRONMENT }, false),
      },
      {
        id: "reviewer-runs-nothing",
        when: matched("reviewer-runs-nothing"),
        then: async (_tend, call) =>
          standing(reviewerRuling(call.gated), false),
      },
      {
        id: "native-asks",
        when: matched("native-asks"),
        then: async () => standing(nativeAskRuling()),
      },
      {
        id: "reads-in-reach",
        when: matched("reads-in-reach"),
        then: async (tend, call) =>
          settled(tend, call, readsJudged(await safetyRules.rule(tend, call))),
      },
      {
        id: "shared-rules",
        when: matched("shared-rules"),
        then: async (tend, call) =>
          settled(
            tend,
            call,
            sharedRuling(
              await safetyRules.rule(tend, call),
              call.madeBy,
              call.gated,
            ),
          ),
      },
    ],
    helpers: [REVIEWER],
  },
  skills: [],
  components: {},
  results: [],
  ended: (tend, { tendy }) => reviewerEnded(tend, tendy),
});

export const safetyRules = {
  rule: async (tend: Tend, call: GatedCall): Promise<Answered> => {
    const read = chosenDecisions(tend);
    if (typeof read === "string")
      return {
        kind: "ruled",
        ruling: {
          kind: "refuse",
          reason: `The person's decisions could not be read, so the rules judge nothing: ${read}`,
        },
        remember: false,
      };
    return answered(tend, call, read.decisions);
  },
  review: async (
    tend: Tend,
    call: GatedCall,
    asked: Asked,
  ): Promise<Ruling> => ({
    kind: "review",
    answer: reviewedFrom(
      await tend.call("safety-rules.review", {
        call: JSON.stringify(call),
        reason: asked.reason,
        helper: asked.helper,
        needsWords: asked.needsWords,
      }),
    ),
  }),
};
