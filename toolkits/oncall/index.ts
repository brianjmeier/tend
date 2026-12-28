import {
  defineToolkit,
  doneAll,
  getTendy,
  refusal,
  refused,
  refusesNothing,
  type GatedCall,
  type Got,
  type Outcome,
  type Refusal,
  type Tend,
} from "tend";

import { openIncidents, TOKEN, tokenOf, type Incident } from "./betterstack";
import { answer, startedByOnCall, unanswered } from "./responding";
import {
  CHANNEL,
  channelRefusal,
  check,
  EMAIL,
  emailRefusal,
  missingOf,
  MORE,
  RUNBOOK,
  SAFETY_OFF,
  safetyOff,
  setOf,
  SETUP_SKILL,
  type SetUp,
} from "./setup";
import { onShift, planOf } from "./shifts";
import { refusalFor } from "./silencing";

export const LOOK_MS = 5_000;

export const ONLY_HOME =
  "On-call watches from Home alone, so only Home's Tendy checks it and sets it up: mail Home what the person asked";

type Seen =
  | {
      readonly kind: "open";
      readonly set: SetUp;
      readonly incidents: readonly Incident[];
    }
  | { readonly kind: "unread"; readonly refusal: Refusal };

const isHome = (tend: Tend): boolean =>
  tend.caller.kind === "tendy" &&
  getTendy(tend.roster(), tend.caller.who.tendy)?.parent === null;

const unread = (
  got: Exclude<Got<unknown>, { readonly kind: "value" }>,
): Seen => ({
  kind: "unread",
  refusal:
    got.kind === "refused"
      ? got.refusal
      : refusal("unreachable", `it waits for ${got.condition.waitsFor}`),
});

const look = async (tend: Tend): Promise<Seen | null> => {
  if (!isHome(tend) || tokenOf(tend) === null) return null;
  const set = setOf(tend);
  if (missingOf(tend, set).length > 0) return null;
  const plan = await planOf(tend, set.email);
  if (plan.kind !== "value") return unread(plan);
  const teams = new Set(
    onShift(plan.value.windows, tend.world.clock.now()).map((one) => one.team),
  );
  const open: Incident[] = [];
  for (const team of teams) {
    const read = await openIncidents(tend, team);
    if (read.kind !== "value") return unread(read);
    open.push(...read.value);
  }
  const incidents = await unanswered(tend, open);
  if (incidents.length === 0) return null;
  return (await safetyOff(tend))
    ? { kind: "unread", refusal: refusal("denied", SAFETY_OFF) }
    : { kind: "open", set, incidents };
};

const act = async (tend: Tend, seen: Seen): Promise<Outcome> =>
  seen.kind === "unread"
    ? { kind: "failed", refusal: seen.refusal }
    : answer(tend, seen.incidents, seen.set);

const silencing = async (
  tend: Tend,
  call: GatedCall,
): Promise<string | null> =>
  tend.caller.kind === "supervisor" &&
  (await startedByOnCall(tend, tend.caller.owner))
    ? refusalFor(call.gated, tend.caller.owner, tend.machine)
    : null;

const FOLLOWED = "every Tendy On-call starts follows it";

const LINE = { kind: "text", trims: true } as const;

const WORDS = { kind: "text", trims: false } as const;

export default defineToolkit({
  id: "oncall",
  name: "On-call",
  needs:
    "Added by Home's Tendy to the role it wears, with settings.carry; its on-call-setup skill then says the rest. Needs Safety and Automations on, a Better Stack account, and the Slack MCP server signed in on the machine Home stands on.",
  jobs: [],
  settings: [
    {
      shownOn: "page",
      job: "gardens",
      id: EMAIL,
      label: "On-call: your email in Better Stack",
      default: "",
      control: LINE,
      refuses: emailRefusal,
      critical: {
        why: "it decides whose shifts start Tendies that post in Slack",
        runs: "never",
      },
    },
    {
      shownOn: "page",
      job: "gardens",
      id: CHANNEL,
      label: "On-call: the id of the Slack channel its alerts are in",
      default: "",
      control: LINE,
      refuses: channelRefusal,
      critical: {
        why: "it decides where On-call's Tendies post",
        runs: "never",
      },
    },
    {
      shownOn: "page",
      job: "gardens",
      id: RUNBOOK,
      label: "On-call: where the runbook of an incident is",
      default: "",
      control: WORDS,
      refuses: refusesNothing,
      critical: { why: FOLLOWED, runs: "never" },
    },
    {
      shownOn: "page",
      job: "gardens",
      id: MORE,
      label: "On-call: what else its Tendies should know",
      default: "",
      control: WORDS,
      refuses: refusesNothing,
      critical: { why: FOLLOWED, runs: "never" },
    },
  ],
  secrets: [{ id: TOKEN, label: "Better Stack API token" }],
  tools: {
    check: {
      says: "Whether On-call is ready to watch Better Stack while the person is on call: what is missing and how to set it, what is set, the on-call schedules with who is on call, and the person's shift now and next. Changes nothing.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) =>
        isHome(tend)
          ? doneAll(await check(tend))
          : refused("denied", ONLY_HOME),
    },
  },
  listens: [{ id: "watch", every: LOOK_MS, when: look, then: act }],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "never-silences",
        when: silencing,
        then: async (_tend, _call, reason) => ({
          kind: "refuse",
          reason,
          stands: "until the person speaks",
          remember: false,
        }),
      },
    ],
    helpers: [],
  },
  skills: [
    {
      name: "on-call-setup",
      description:
        "Read this when the person asks for On-call: an Agent for each Better Stack incident while they are on call.",
      body: SETUP_SKILL,
    },
  ],
  components: {},
  results: [],
  ended: async () => {},
});
