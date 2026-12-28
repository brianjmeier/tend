import {
  defineToolkit,
  doneAll,
  getTendy,
  refusal,
  refused,
  refusesNothing,
  type Answer,
  type GatedCall,
  type Got,
  type Outcome,
  type Refusal,
  type Tend,
  type TendyId,
} from "tend";

import {
  openIncidents,
  RECENT_MS,
  TOKEN,
  type Incident,
  type Open,
  type Unread,
} from "./betterstack";
import { isLooking, isUnfinished } from "./looking";
import {
  AGENTS_AT_ONCE,
  AGENTS_UNFINISHED,
  answer,
  answeredNow,
  postsIn,
  startedFor,
  toldStopped,
  unanswered,
  type Answered,
} from "./responding";
import {
  AGENTS_ENDED,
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
import { onlyReplies, slackSend } from "./slack";
import { isUnreadChanged, tellUnread } from "./unread";
import {
  heldFrom,
  isSameWaiting,
  NONE_WAITS,
  showWaiting,
  shownWaiting,
  type Waiting,
} from "./waiting";

export const LOOK_MS = 5_000;

export const ONLY_HOME =
  "On-call watches from Home alone, so only Home's Tendy checks it and sets it up: mail Home what the person asked";

type Watched = {
  readonly set: SetUp;
  readonly starts: readonly Incident[];
  /** Null while Better Stack does not say what is open. */
  readonly waiting: Waiting | null;
  /** Null while there is nothing to tell the person or forget. */
  readonly unread: readonly Unread[] | null;
  readonly refusal: Refusal | null;
};

type Seen = Watched & {
  readonly unguarded: readonly Answered[];
  readonly stopped: readonly Answered[];
};

const isHome = (tend: Tend): boolean =>
  tend.caller.kind === "tendy" &&
  getTendy(tend.roster(), tend.caller.who.tendy)?.parent === null;

/** The incidents open now for the teams of the person's shift: those of the last hour, and those that wait already. */
const openNow = async (tend: Tend, set: SetUp): Promise<Got<Open>> => {
  const now = tend.world.clock.now();
  const plan = await planOf(tend, set.email);
  if (plan.kind !== "value") return plan;
  const teams = new Set(
    onShift(plan.value.windows, now).map((one) => one.team),
  );
  const { held } = await shownWaiting(tend);
  const recent = now - RECENT_MS;
  const since = Math.min(recent, ...held.map((one) => one.since));
  const incidents: Incident[] = [];
  const unread: Unread[] = [];
  let leftOut = 0;
  for (const team of teams) {
    const read = await openIncidents(tend, team, since);
    if (read.kind !== "value") return read;
    incidents.push(
      ...read.value.incidents.filter(
        (one) =>
          one.startedAt >= recent ||
          held.some((each) => each.incident === one.id),
      ),
    );
    unread.push(...read.value.unread);
    leftOut += read.value.leftOut;
  }
  return { kind: "value", value: { incidents, unread, leftOut } };
};

const refusalOf = (
  got: Exclude<Got<unknown>, { readonly kind: "value" }>,
): Refusal =>
  got.kind === "refused"
    ? got.refusal
    : refusal("unreachable", `it waits for ${got.condition.waitsFor}`);

const watched = async (
  tend: Tend,
  all: readonly Answered[],
  free: number,
): Promise<Watched> => {
  const set = setOf(tend);
  const idle = {
    set,
    starts: [],
    waiting: NONE_WAITS,
    unread: null,
    refusal: null,
  };
  if (missingOf(tend, set).length > 0) return idle;
  const open = await openNow(tend, set);
  if (open.kind !== "value")
    return { ...idle, waiting: null, refusal: refusalOf(open) };
  const unstarted = open.value.unread.filter(
    ({ incident }) =>
      !all.some((one) => one.tendy !== null && one.incident === incident),
  );
  const unread = (await isUnreadChanged(tend, unstarted)) ? unstarted : null;
  const fresh = unanswered(all, open.value.incidents);
  if (fresh.length > 0 && (await safetyOff(tend)))
    return {
      ...idle,
      waiting: null,
      unread,
      refusal: refusal("denied", SAFETY_OFF),
    };
  return {
    set,
    starts: fresh.slice(0, free),
    waiting: {
      held: fresh.slice(free).map(heldFrom),
      leftOut: open.value.leftOut,
    },
    unread,
    refusal: null,
  };
};

const look = async (tend: Tend): Promise<Seen | null> => {
  if (!isHome(tend)) return null;
  const all = await answeredNow(tend);
  const now = tend.world.clock.now();
  const looking = all.filter((one) => isLooking(tend, one, now));
  const unfinished = all.filter(
    (one) => looking.includes(one) || isUnfinished(tend, one),
  );
  const stopped = all.filter(
    (one) => !looking.includes(one) && one.told < one.posts,
  );
  const unguarded =
    unfinished.length > 0 && (await safetyOff(tend)) ? unfinished : [];
  const free = Math.max(
    0,
    Math.min(
      AGENTS_AT_ONCE - looking.length,
      AGENTS_UNFINISHED - unfinished.length,
    ),
  );
  const seen = await watched(tend, all, free);
  const waits =
    seen.waiting !== null &&
    !isSameWaiting(seen.waiting, await shownWaiting(tend));
  return waits ||
    seen.unread !== null ||
    seen.refusal !== null ||
    seen.starts.length + stopped.length + unguarded.length > 0
    ? {
        ...seen,
        waiting: waits ? seen.waiting : null,
        stopped,
        unguarded,
      }
    : null;
};

/** Without Safety nothing holds an Agent to On-call's rules, so those with work left are ended. */
const endedUnguarded = async (
  tend: Tend,
  looking: readonly Answered[],
): Promise<readonly Refusal[]> => {
  if (looking.length === 0) return [];
  const answers: Answer[] = [];
  for (const one of looking)
    answers.push(await tend.end(one.tendy as TendyId, AGENTS_ENDED));
  answers.push(
    await tend.show({
      key: "oncall unguarded",
      what: "On-call ended its Agents, as Safety is off",
      context: `${AGENTS_ENDED}. They looked at: ${looking.map((one) => one.incident).join(", ")}. No new one starts until Safety is on again. What they found is kept with them.`,
      at: { kind: "none" },
    }),
  );
  return answers.flatMap((one) =>
    one.kind === "refused" ? [one.refusal] : [],
  );
};

const act = async (tend: Tend, seen: Seen): Promise<Outcome> => {
  const refusals = [
    ...(await endedUnguarded(tend, seen.unguarded)),
    ...(await answer(tend, seen.starts, seen.set)),
  ];
  if (seen.waiting !== null)
    refusals.push(...only(await showWaiting(tend, seen.waiting)));
  if (seen.unread !== null)
    refusals.push(...only(await tellUnread(tend, seen.unread)));
  for (const one of seen.stopped)
    refusals.push(...only(await toldStopped(tend, one)));
  const first = refusals[0] ?? seen.refusal;
  return first === null
    ? { kind: "settled" }
    : { kind: "failed", refusal: first };
};

const only = (one: Refusal | null): readonly Refusal[] =>
  one === null ? [] : [one];

const breaks = async (
  tend: Tend,
  { gated }: GatedCall,
): Promise<string | null> => {
  if (tend.caller.kind !== "supervisor") return null;
  const { owner } = tend.caller;
  const answered = await startedFor(tend, owner);
  if (answered === null) return null;
  const why = refusalFor(gated, owner, tend.machine);
  if (why !== null || answered === "unread") return why;
  const { channel } = setOf(tend);
  const send = slackSend(gated, channel);
  if (send.kind === "reply") return postsIn(tend, answered, send.thread);
  return send.kind === "other" ? onlyReplies(channel) : null;
};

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
      says: "Whether On-call is ready to watch Better Stack while the person is on call: what is missing and how to set it, what is set, the on-call schedules with who is on call, the person's shift now and next, and whether the latest incidents read. Changes nothing.",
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
        id: "holds-its-agents",
        when: breaks,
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
