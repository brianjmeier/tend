import { stampOf, text, type Json, type Tend } from "tend";

import {
  schedules,
  TOKEN,
  tokenOf,
  type OnShift,
  type Schedule,
} from "./betterstack";
import { shown } from "./data";
import { nextShift, onShift, onUntil, windowsFor } from "./shifts";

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

export const SAFETY_OFF =
  "Safety is off here, and only Safety keeps a Tendy from acknowledging an incident, so On-call starts nobody until it is on";

export const safetyOff = async (tend: Tend): Promise<boolean> =>
  (await tend.code()).active?.safety === "yolo";

const offOf = async (tend: Tend): Promise<readonly Missing[]> => {
  const active = (await tend.code()).active;
  return [
    ...(active?.safety === "yolo" ? [{ id: "safety", how: SAFETY_OFF }] : []),
    ...(active?.automations === "off"
      ? [
          {
            id: "automations",
            how: "Automations is off here, so nothing watches: propose it on with settings.change",
          },
        ]
      : []),
  ];
};

/** What Safety is told, so that On-call's Agents post in the one channel without a question. */
const decisionsFor = (channel: string): readonly Json[] =>
  [
    `mcp_proxy.call {"target":"*.slack_send_message","arguments":"{\\"channel_id\\":\\"${channel}\\",*`,
    `slack.send_message {"channel_id":"${channel}",*`,
  ].map((pattern) => ({
    says: `On-call: an Agent posts in the Slack channel ${channel}`,
    grants: { kind: "allow", on: "tool", pattern },
    role: "agent",
    until: { kind: "never" },
  }));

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

const betterStackOf = async (tend: Tend, email: string): Promise<Json> => {
  if (tokenOf(tend) === null)
    return { reached: false, why: "there is no API token yet" };
  const read = await schedules(tend);
  if (read.kind !== "value")
    return {
      reached: false,
      why: read.kind === "refused" ? read.refusal.why : read.condition.waitsFor,
    };
  const now = tend.world.clock.now();
  const windows = email === "" ? [] : windowsFor(read.value, email);
  const until = onUntil(windows, now);
  const next = nextShift(windows, now);
  return {
    reached: true,
    schedules: read.value.map((one) => scheduleJson(one, now)),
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

export const SETUP_SKILL = `On-call watches Better Stack from Home while the person is on call. For each incident of the teams they are on call for, it starts one Agent in Home's garden, which answers in the alert's Slack thread, follows the runbook and posts what it finds. It never acknowledges an incident. Only Home's Tendy sets it up. The person never edits a setting by hand.

1. Call \`oncall.check\`. It names what is missing, each with how to set it.
2. Ask for the Better Stack API token with \`secrets.ask\`, then call \`oncall.check\` again: it now lists the on-call schedules, their teams and who has a shift in the next week.
3. The Agents post through the Slack MCP server Tend signs in to. Search \`mcp_proxy.search\` for slack: when there is none, or it is signed out, ask for it with \`secrets.signIn\` first. Then find the id of the channel Better Stack posts its alerts in.
4. Ask the person where the runbook of an incident is, and whether an Agent should know more, such as where the logs are.
5. Propose in one \`settings.change\`: oncall.betterstack.email, oncall.slack.channel, oncall.runbook and, if there is any, oncall.more. When they are saved, call \`oncall.check\`: its decisions let an Agent post in that channel, and in no other, without a question. Propose them for the setting safety-rules.decisions, beside those it holds, and tell the person that they count for every Agent.
6. Call \`oncall.check\` once more. When it is ready, tell the person in one or two sentences whether they are on call now, until when, their next shift and for which teams.

Tell the person this too. An incident that is open when their shift starts, or when On-call is set up, gets an Agent if it began within the last hour. While the machine Home stands on sleeps, nothing is watched. Better Stack pages them as before. To stop On-call, propose oncall.betterstack.email as empty.`;
