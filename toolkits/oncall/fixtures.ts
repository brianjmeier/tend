import type { GatedCall, Json, Tend, Toolkit } from "tend";
import { garden, type Garden } from "tend/testing";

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

/** A schedule as Better Stack's API reference shows one, version 7. */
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

/** An incident as Better Stack's API reference shows one, version 8. */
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
    cause: "Status 502",
    status: "Started",
    shared: false,
    url: "https://kettle.example/health",
    web_url: `https://${HOST}/team/${team}/incidents/${id}`,
    started_at: stamp(began),
    acknowledged_at: null,
    team_id: team,
    team_name: teamName(team),
    ...more,
  },
  relationships: {},
});

export type Said = {
  readonly status: number;
  readonly headers?: readonly (readonly [string, string])[];
  readonly body: Json;
};

export const pageOf = (data: readonly Json[], next: string | null): Said => ({
  status: 200,
  body: { data: [...data], pagination: { next, prev: null, total_count: 1 } },
});

/** Better Stack, standing in: what it answers now, and what it was asked. */
export const betterStack = (g: Garden) => {
  const now: {
    schedules: (page: number) => Said | "unreachable";
    incidents: (team: string) => Said | "unreachable";
  } = {
    schedules: () => pageOf([], null),
    incidents: () => pageOf([], null),
  };
  g.world.http.respondAlways((request) => {
    const url = new URL(request.url);
    if (url.host !== HOST) return null;
    const said = url.pathname.endsWith("/on-call-schedules")
      ? now.schedules(Number(url.searchParams.get("page")))
      : now.incidents(url.searchParams.get("team_id") ?? "");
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
