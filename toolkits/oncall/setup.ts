import { stampOf, text, type Got, type Json, type Tend } from "tend";

import {
  latestIncidents,
  schedules,
  TOKEN,
  tokenOf,
  type OnShift,
  type Schedule,
} from "./betterstack";
import { shown } from "./data";
import { START_LIMITS } from "./responding";
import { holidayOf, nextShift, onShift, onUntil, windowsFor } from "./shifts";
import { decisionsFor } from "./slack";
import { unreadLine } from "./unread";

export const EMAIL = "oncall.betterstack.email";

export const CHANNEL = "oncall.slack.channel";

export const RUNBOOK = "oncall.runbook";

export const MORE = "oncall.more";

export type SetUp = {
  readonly email: string;
  readonly channel: string;
  readonly runbook: string;
  readonly more: string;
};

type Missing = { readonly id: string; readonly how: string };

const settingOf = (tend: Tend, id: string): string => {
  const read = tend.setting(id, text);
  return read.kind === "value" ? read.value.trim() : "";
};

export const setOf = (tend: Tend): SetUp => ({
  email: settingOf(tend, EMAIL).toLowerCase(),
  channel: settingOf(tend, CHANNEL),
  runbook: settingOf(tend, RUNBOOK),
  more: settingOf(tend, MORE),
});

export const emailRefusal = (value: Json): string | null =>
  value === "" || (typeof value === "string" && /^[^\s@]+@[^\s@]+$/.test(value))
    ? null
    : "it is an email address";

export const channelRefusal = (value: Json): string | null =>
  value === "" ||
  (typeof value === "string" && /^[CG][A-Z0-9]{5,}$/.test(value))
    ? null
    : "it is the channel's id in Slack, which starts with C or G, not its name";

const SECRET_HOW =
  "ask the person for it with secrets.ask. It is made in Better Stack under API tokens: the Incidents token of one team, which sees that team alone, or a global token, which sees every team. A read-only token is enough";

export const missingOf = (tend: Tend, set: SetUp): readonly Missing[] => [
  ...(tokenOf(tend) === null ? [{ id: TOKEN, how: SECRET_HOW }] : []),
  ...(set.email === ""
    ? [
        {
          id: EMAIL,
          how: "propose the person's email in Better Stack with settings.change; once the token is set, people in this check's answer lists who has a shift",
        },
      ]
    : []),
  ...(set.channel === ""
    ? [
        {
          id: CHANNEL,
          how: "propose the id of the Slack channel Better Stack posts its alerts in, with settings.change",
        },
      ]
    : []),
  ...(set.runbook === ""
    ? [
        {
          id: RUNBOOK,
          how: "ask the person where the runbook of an incident is, and propose their words with settings.change",
        },
      ]
    : []),
];

const offOf = async (tend: Tend): Promise<readonly Missing[]> =>
  (await tend.code()).active?.listenerSwitch === "off"
    ? [
        {
          id: "listeners",
          how: "Listeners are off here. Propose turning them on with settings.change to watch for incidents.",
        },
      ]
    : [];

const emailsIn = (users: readonly OnShift[]): readonly string[] => [
  ...new Set(users.map((one) => shown(one.email))),
];

const scheduleJson = (one: Schedule, now: number): Json => ({
  name: shown(one.name ?? "Primary"),
  team: shown(one.teamName),
  onCallNow: [
    ...emailsIn(
      one.shifts
        .filter((shift) => shift.startsAt <= now && now < shift.endsAt)
        .flatMap((shift) => shift.users),
    ),
  ],
  people: [...emailsIn(one.shifts.flatMap((shift) => shift.users))],
});

const whyOf = (
  got: Exclude<Got<unknown>, { readonly kind: "value" }>,
): string =>
  got.kind === "refused" ? got.refusal.why : got.condition.waitsFor;

const latestOf = async (tend: Tend): Promise<Json> => {
  const latest = await latestIncidents(tend);
  return latest.kind === "value"
    ? {
        reached: true,
        read: latest.value.incidents.length,
        unread: latest.value.unread.map(unreadLine),
      }
    : { reached: false, why: whyOf(latest) };
};

const betterStackOf = async (tend: Tend, email: string): Promise<Json> => {
  if (tokenOf(tend) === null)
    return { reached: false, why: "there is no API token yet" };
  const read = await schedules(tend);
  if (read.kind !== "value") return { reached: false, why: whyOf(read) };
  const now = tend.world.clock.now();
  const windows = email === "" ? [] : windowsFor(read.value.schedules, email);
  const until = onUntil(windows, now);
  const next = nextShift(windows, now);
  const holiday = holidayOf(read.value.schedules, email, now);
  return {
    reached: true,
    schedules: read.value.schedules.map((one) => scheduleJson(one, now)),
    unreadSchedules: [...read.value.unread],
    holiday:
      holiday === null
        ? null
        : { until: holiday.until === null ? null : stampOf(holiday.until) },
    onCallNow: until !== null,
    onCallUntil: until === null ? null : stampOf(until),
    forTeams: [
      ...new Set(onShift(windows, now).map((one) => shown(one.teamName))),
    ],
    nextShift:
      next === null
        ? null
        : {
            startsAt: stampOf(next.startsAt),
            endsAt: stampOf(next.endsAt),
            team: shown(next.teamName),
          },
    latestIncidents: await latestOf(tend),
  };
};

export const check = async (
  tend: Tend,
): Promise<{ readonly [field: string]: Json }> => {
  const set = setOf(tend);
  const missing = [...missingOf(tend, set), ...(await offOf(tend))];
  return {
    ready: missing.length === 0,
    missing: missing.map((one) => ({ ...one })),
    set: {
      [EMAIL]: set.email,
      [CHANNEL]: set.channel,
      [RUNBOOK]: set.runbook,
      [MORE]: set.more,
    },
    decisions: set.channel === "" ? [] : decisionsFor(set.channel),
    betterStack: await betterStackOf(tend, set.email),
  };
};

export const SETUP_SKILL = `On-call watches Better Stack from Home while the person is on call. For each incident of the teams they are on call for, it starts one Agent in Home's garden, which replies in the alert's Slack thread, follows the runbook and posts what it finds. Only Home's Tendy sets it up. The person never edits a setting by hand.

1. Call \`oncall.check\`. It names what is missing, each with how to set it.
2. Ask for the Better Stack API token with \`secrets.ask\`, then call \`oncall.check\` again: it now lists the on-call schedules, their teams and who has a shift in the next week.
3. The Agents post through the Slack MCP server Tend signs in to. Search \`mcp_proxy.search\` for slack: when there is none, or it is signed out, ask for it with \`secrets.signIn\` first. Then find the id of the channel Better Stack posts its alerts in.
4. Ask the person where the runbook of an incident is, and whether an Agent should know more, such as where the logs are.
5. Before you propose anything, tell the person what they agree to, in these plain words:

- Better Stack pages you as before.
- An Agent is told never to acknowledge an incident and never to post secrets or customer data. With Safety on, Tend refuses the calls it can recognise that would acknowledge, resolve, escalate or snooze one. It also refuses every Slack post it can recognise that is not a plain reply in a thread of your channel. What it does not recognise goes to Safety's reviewer.
- Nobody checks what a reply says before it goes out.
- Tend cannot see into a script that was there before, a call that is hidden, or a click in a browser. So sign the Better Stack tools an Agent can reach in with a read-only token: then it cannot acknowledge anything, whatever it runs.
- The decisions about Slack count for every Agent, not only On-call's.
- An incident gets an Agent if it began within the last hour, also when it was open before your shift or before today's set-up.
- ${START_LIMITS} The other incidents wait, and one card names them.
- When nobody has looked for a minute, On-call tries to tell the threads it knows, even if an Agent is waiting for you or has hit a limit. If it cannot confirm delivery, it tells you instead of posting twice. An Agent held before its first post is reported in Tend, where no thread is known yet.
- After five reported stops, On-call tells you in Tend that, with Safety on, that Agent can no longer post in Slack. What it finds next stays in its result.
- While the machine Home stands on sleeps, nothing is watched.
- With Safety off, On-call still starts Agents. They get the same instructions, but Tend does not enforce them or ask before a Slack post. On-call cannot learn new threads then. It can see recent sends through Tend’s Slack tool, but may miss other replies. If it sees a stop without knowing the thread, it tells you in Tend.
- If you turn Listeners off, On-call stands still: nothing is watched, and no thread is told that an Agent has stopped.

6. Propose in one \`settings.change\`: oncall.betterstack.email, oncall.slack.channel, oncall.runbook and, if there is any, oncall.more. When they are saved, call \`oncall.check\`: its decisions let a reply go out at night without a question. Propose them for the setting safety-rules.decisions, beside those it holds. Where Tend's Slack server has another name than slack, put that name in the first one's pattern.
7. Call \`oncall.check\` once more. When it is ready, tell the person in one or two sentences whether they are on call now, until when, their next shift and for which teams, and any holiday it names. Its unreadSchedules names schedules it could not read: only the readable ones are watched, so tell the person about any it names. Its latestIncidents says how many incidents it could read just now, resolved ones included: when that is none, or it names some it could not read, tell the person that too. To stop On-call they ask for it: oncall.betterstack.email is then proposed as empty.`;
