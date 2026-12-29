import {
  type Answer,
  done,
  isRecord,
  MCP_PROXY_RESULT,
  refused,
  type GatedCall,
  type Json,
  type RosterEntry,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { RoleId } from "../../packages/protocol/src/index";
import agent from "../../roles/agent/index";
import gardener from "../../roles/gardener/index";
import gardenToolkit from "../garden/index";
import messages from "../messages/index";
import { TOKEN } from "./betterstack";
import oncall, { LOOK_MS } from "./index";
import { CHANNEL, EMAIL, RUNBOOK } from "./setup";

export const MADE_UP_TOKEN = "made-up-token-0123";

export const KETTLE = "t1";

export const BILLING = "t2";

export const HOUR = 60 * 60_000;

export const ADA = "ada@kettle.example";

export const BEN = "ben@kettle.example";

export const ALERTS = "C0KETTLE1";

const HOST = "incidents.betterstack.com";

const stamp = (at: number): string => new Date(at).toISOString();

const teamName = (team: string): string =>
  team === KETTLE ? "Kettle" : "Billing";

export type Shifted = {
  readonly from: number;
  readonly to: number;
  readonly who: string;
  readonly holidayUntil?: number | null;
};

export const scheduleOf = (
  name: string,
  team: string,
  shifts: readonly Shifted[],
): Json => ({
  id: "123",
  type: "on_call_schedule",
  attributes: {
    name,
    default_schedule: true,
    slack_group_handle: null,
    shifts: shifts.map((one) => ({
      starts_at: stamp(one.from),
      ends_at: stamp(one.to),
      override: false,
      override_id: null,
      users: [
        {
          id: "u1",
          first_name: "Made",
          last_name: "Up",
          email: one.who,
          phone_numbers: ["+15550100"],
          on_holiday: one.holidayUntil !== undefined,
          holiday_ends_at:
            typeof one.holidayUntil === "number"
              ? stamp(one.holidayUntil)
              : null,
        },
      ],
    })),
    web_url: `https://${HOST}/team/${team}/oncalls/123`,
    team_id: team,
    team_name: teamName(team),
  },
  relationships: { on_call_users: { data: [] } },
});

export const incidentOf = (
  id: string,
  team: string,
  began: number,
  more: { readonly [field: string]: Json } = {},
): Json => ({
  id,
  type: "incident",
  attributes: {
    name: `Incident of ${teamName(team)}`,
    call: true,
    sms: false,
    email: true,
    push: true,
    critical_alert: false,
    cause: "Status 502",
    status: "Started",
    shared: false,
    escalation_policy_id: null,
    incident_group_id: null,
    url: "https://kettle.example/health",
    http_method: "get",
    regions: ["eu"],
    response_content: null,
    response_options: null,
    response_url: null,
    screenshot_url: null,
    origin_url: null,
    slack_channels: [],
    started_at: stamp(began),
    acknowledged_at: null,
    acknowledged_by: null,
    resolved_at: null,
    resolved_by: null,
    web_url: `https://${HOST}/team/${team}/incidents/${id}`,
    metadata: {},
    team_id: team,
    team_name: teamName(team),
    ...more,
  },
  relationships: {},
});

export const lacking = (
  row: Json,
  field: string,
  how: "missing" | "null",
): Json => {
  if (!isRecord(row) || !isRecord(row["attributes"]))
    throw new Error("not a row of Better Stack's");
  const { [field]: _gone, ...rest } = row["attributes"];
  return {
    ...row,
    attributes: how === "missing" ? rest : { ...rest, [field]: null },
  } as Json;
};

export type Said = {
  readonly status: number;
  readonly headers?: readonly (readonly [string, string])[];
  readonly body: Json;
};

export const pageOf = (
  data: readonly Json[],
  next: string | null,
  total: number = data.length,
): Said => ({
  status: 200,
  body: {
    data: [...data],
    pagination: { next, prev: null, total_count: total },
  },
});

export const betterStack = (g: Garden) => {
  const now: {
    schedules: (page: number) => Said | "unreachable";
    incidents: (team: string, page: number) => Said | "unreachable";
  } = {
    schedules: () => pageOf([], null),
    incidents: () => pageOf([], null),
  };
  g.world.http.respondAlways((request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return null;
    const said = url.pathname.endsWith("/on-call-schedules")
      ? now.schedules(Number(url.searchParams.get("page")))
      : now.incidents(
          url.searchParams.get("team_id") ?? "",
          Number(url.searchParams.get("page")),
        );
    return said === "unreachable"
      ? { kind: "unreachable", why: `no way to it with ${MADE_UP_TOKEN}` }
      : {
          kind: "response",
          status: said.status,
          headers: said.headers ?? [],
          body: new TextEncoder().encode(JSON.stringify(said.body)),
        };
  });
  return {
    now,
    asked: (): readonly string[] =>
      g.world.http.sent().map((one) => {
        const url = new URL(one.url);
        return url.pathname.endsWith("/on-call-schedules")
          ? "shifts"
          : `incidents of ${url.searchParams.get("team_id")}`;
      }),
  };
};

export const planted = (beside: readonly Toolkit[] = []) => {
  const g = garden({
    toolkits: [oncall, gardenToolkit, messages, ...beside],
    roles: [gardener, agent],
  });
  const home: Tend = g.tendOf(g.home);
  return { g, home, stack: betterStack(g) };
};

export const carried = (beside: readonly Toolkit[] = []) => {
  const made = planted(beside);
  const answer = made.g.carry(made.g.home, "gardener", "oncall");
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return made;
};

export const setUp = (beside: readonly Toolkit[] = []) => {
  const made = carried(beside);
  made.g.choose(TOKEN, MADE_UP_TOKEN);
  made.g.choose(EMAIL, "Ada@Kettle.example");
  made.g.choose(CHANNEL, ALERTS);
  made.g.choose(RUNBOOK, "It is linked in the alert.");
  return made;
};

export const looks = async (g: Garden, times: number): Promise<void> => {
  for (let at = 0; at < times; at += 1) {
    await g.advance(LOOK_MS);
    await g.acted();
    for (const { tendy } of answering(g)) {
      const entry = g.roster.roster().entries.find((one) => one.id === tendy);
      if (entry?.generation === 0) becomes(g, tendy, WORKING);
    }
  }
};

export const answering = (g: Garden) =>
  g.record().starts.filter((one) => one.once?.startsWith("oncall "));

export const commandOf = (line: string): GatedCall["gated"] => ({
  kind: "command",
  line,
  cwd: "/work",
});

export const programOf = (
  tool: string,
  input: Json,
  callKind: "edit" | "read" | "mcp" | "web" | "other" = "mcp",
  subject: string | null = null,
): GatedCall["gated"] => ({
  kind: "program",
  tool,
  input,
  callKind,
  subject,
  cwd: "/work",
});

export const toolOf = (call: string, input: Json): GatedCall["gated"] => ({
  kind: "tool",
  call: call as never,
  input,
  onlyReads: false,
});

type SlackPost = {
  readonly channel: Json;
  readonly thread: Json;
  readonly message: Json;
};

export const pretendSlack = (g: Garden, takes: () => boolean) => {
  const posts: SlackPost[] = [];
  const tsOf = (at: number) =>
    `1700000000.${String((at + 2) * 100).padStart(6, "0")}`;
  const message = (ts: string, words: Json) =>
    `=== Message from Tend (U0TEND) at 2026-12-09 10:00:00 -03 ===\nMessage TS: ${ts}\n> ${String(words)}`;
  g.proxying(async (_toolkit, tool, input) => {
    const said = (words: Json) =>
      done(MCP_PROXY_RESULT, {
        content: [{ type: "text", text: JSON.stringify(words) }],
      });
    if (tool === "slack_read_thread" && isRecord(input))
      return said({
        messages: posts
          .flatMap((post, at) =>
            post.channel === input["channel_id"] &&
            post.thread === input["message_ts"]
              ? [message(tsOf(at), post.message)]
              : [],
          )
          .join("\n\n"),
      });
    if (tool !== "slack_send_message")
      return said({ messages: "", results: "" });
    if (!takes()) return refused("unreachable", "Slack is away");
    if (isRecord(input))
      posts.push({
        channel: input["channel_id"] as Json,
        thread: input["thread_ts"] as Json,
        message: input["message"] as Json,
      });
    return said({
      ok: true,
      message_link: `https://garden.slack.com/archives/${ALERTS}/p${tsOf(posts.length - 1).replace(".", "")}`,
    });
  });
  return posts;
};

export const THREAD = "1700000000.000100";

export const replyTo = (
  message: string,
  more: { readonly [field: string]: Json } = {},
): { readonly [field: string]: Json } => ({
  channel_id: ALERTS,
  message,
  where: { kind: "thread", ts: THREAD, reply_broadcast: false },
  needs_reply: false,
  ...more,
});

export const becomes = (
  g: Garden,
  tendy: TendyId,
  state: RosterEntry["state"],
  owing: RosterEntry["owing"] = "open",
): void => {
  const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
  g.roster.put({ ...entry, state, owing, generation: 1 });
};

export const WORKING: RosterEntry["state"] = {
  kind: "working",
  verb: "working",
  silentFor: null,
};

export type Made = ReturnType<typeof setUp>;

export const withSafetyOff = ({ g, home }: Made): Tend => ({
  ...home,
  code: async () => ({
    ...(await home.code()),
    active: {
      garden: g.home,
      role: RoleId.spelled("gardener"),
      safety: "yolo",
      listenerSwitch: "on",
      toolkits: [],
      listeners: [],
    },
  }),
});

export const onShift = ({ g, stack }: Made): void => {
  const from = g.clock.now() - HOUR;
  stack.now.schedules = () =>
    pageOf(
      [
        scheduleOf("Kettle primary", KETTLE, [
          { from, to: from + 9 * HOUR, who: ADA },
        ]),
        scheduleOf("Billing primary", BILLING, [
          { from, to: from + 9 * HOUR, who: BEN },
        ]),
      ],
      null,
    );
};

export const paged = (made: Made, ...ids: readonly string[]): void => {
  const began = made.g.clock.now();
  made.stack.now.incidents = (team) =>
    pageOf(
      ids.map((id) => incidentOf(id, team, began)),
      null,
    );
};

export const responding = async (
  beside: Parameters<typeof setUp>[0] = [],
): Promise<Made & { readonly tendy: TendyId }> => {
  const made = setUp(beside);
  onShift(made);
  paged(made, "41");
  await looks(made.g, 1);
  return { ...made, tendy: answering(made.g)[0]!.tendy };
};

export const doneOf = (
  answered: Answer,
): { readonly [field: string]: Json } => {
  if (answered.kind !== "done") throw new Error(JSON.stringify(answered));
  return answered.done;
};

export const outcomes = async (made: Made) =>
  (await made.g.acted()).map(({ outcome }) =>
    outcome.kind === "failed"
      ? `${outcome.refusal.kind.kind}: ${outcome.refusal.why}`
      : outcome.kind,
  );
