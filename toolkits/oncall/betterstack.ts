import {
  decodedOr,
  decodeWith,
  flag,
  isRecord,
  list,
  nullable,
  refusal,
  stampOf,
  struct,
  text,
  whole,
  type Decoder,
  type Got,
  type Refusing,
  type Tend,
} from "tend";

const HOST = "https://incidents.betterstack.com";

export const TOKEN = "oncall.betterstack.token";

const REST = "betterstack.rest";

export const AHEAD_MS = 7 * 24 * 60 * 60_000;

export const RECENT_MS = 60 * 60_000;

const LIMITED_MS = 60_000;

const REFUSED_MS = 60_000;

const LONGEST_REST_MS = 24 * 60 * 60_000;

const PAGES_AT_MOST = 20;

const INCIDENTS = "its open incidents";

const SCHEDULES = "who is on call";

export type Incident = {
  readonly id: string;
  readonly name: string | null;
  readonly cause: string | null;
  readonly startedAt: number;
  readonly url: string | null;
  readonly page: string | null;
  readonly team: string | null;
  readonly teamName: string | null;
  /** Whether another team escalated it here, or null where Better Stack does not say. */
  readonly shared: boolean | null;
};

/** An incident Better Stack lists in a form On-call does not know, with its id if that reads. */
export type Unread = { readonly incident: string | null; readonly why: string };

export type OnShift = {
  readonly email: string;
  readonly onHoliday: boolean;
  readonly holidayEndsAt: number | null;
};

export type Shift = {
  readonly startsAt: number;
  readonly endsAt: number;
  readonly users: readonly OnShift[];
};

export type Schedule = {
  readonly name: string | null;
  readonly team: string;
  readonly teamName: string;
  readonly shifts: readonly Shift[];
};

type Rest = { readonly until: number; readonly why: string };

type Page = {
  readonly data: readonly unknown[];
  readonly next: string | null;
  readonly total: number;
};

type Listed = {
  readonly incidents: readonly Incident[];
  readonly unread: readonly Unread[];
};

export type Open = Listed & {
  /** How many more Better Stack lists than were read. */
  readonly leftOut: number;
};

const no = (kind: Refusing, why: string): Got<never> => ({
  kind: "refused",
  refusal: refusal(kind, why),
});

type Decoders<T> = { readonly [K in keyof T]: Decoder<T[K]> };

// Better Stack's answers hold more fields than On-call reads, and gain new ones: each one read must fit, and the others are passed over.
const reading = <T>(fields: Decoders<T>): Decoder<T> => ({
  decode: (value, where, refuse) =>
    isRecord(value)
      ? (Object.fromEntries(
          Object.entries<Decoder<unknown>>(fields).map(([name, one]) => [
            name,
            one.decode(value[name], `${where}.${name}`, refuse),
          ]),
        ) as T)
      : refuse(`${where} must be an object`),
});

const id: Decoder<string> = {
  decode: (value, where, refuse) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,20}$/.test(value)
      ? value
      : refuse(`${where} must be an id`),
};

const time: Decoder<number> = {
  decode: (value, where, refuse) => {
    const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
    return Number.isFinite(at) ? at : refuse(`${where} must be a time`);
  },
};

/** A field On-call can do without: in any other form, or missing, it is unknown and fails nothing. */
const known = <T>(one: Decoder<T>): Decoder<T | null> => ({
  decode: (value) => decodedOr<T | null>(one, value, null),
});

const anything: Decoder<unknown> = { decode: (value) => value };

const page: Decoder<Page> = {
  decode: (value, where, refuse) => {
    const read = reading({
      data: list(anything),
      pagination: reading({ next: nullable(text), total_count: whole }),
    }).decode(value, where, refuse);
    return {
      data: read.data,
      next: read.pagination.next,
      total: read.pagination.total_count,
    };
  },
};

const incident: Decoder<Incident> = {
  decode: (value, where, refuse) => {
    const read = reading({
      id,
      attributes: reading({
        name: known(text),
        cause: known(text),
        started_at: time,
        url: known(text),
        web_url: known(text),
        team_id: known(id),
        team_name: known(text),
        shared: known(flag),
      }),
    }).decode(value, where, refuse);
    const at = read.attributes;
    return {
      id: read.id,
      name: at.name,
      cause: at.cause,
      startedAt: at.started_at,
      url: at.url,
      page: at.web_url,
      team: at.team_id,
      teamName: at.team_name,
      shared: at.shared,
    };
  },
};

const shift: Decoder<Shift> = {
  decode: (value, where, refuse) => {
    const read = reading({
      starts_at: time,
      ends_at: time,
      users: list(
        reading({
          email: text,
          on_holiday: flag,
          holiday_ends_at: known(time),
        }),
      ),
    }).decode(value, where, refuse);
    return {
      startsAt: read.starts_at,
      endsAt: read.ends_at,
      users: read.users.map((one) => ({
        email: one.email.trim().toLowerCase(),
        onHoliday: one.on_holiday,
        holidayEndsAt: one.holiday_ends_at,
      })),
    };
  },
};

const schedule: Decoder<Schedule> = {
  decode: (value, where, refuse) => {
    const at = reading({
      attributes: reading({
        name: known(text),
        team_id: id,
        team_name: known(text),
        shifts: list(shift),
      }),
    }).decode(value, where, refuse).attributes;
    return {
      name: at.name,
      team: at.team_id,
      teamName: at.team_name ?? at.team_id,
      shifts: at.shifts,
    };
  },
};

const restCodec = nullable(struct<Rest>({ until: whole, why: text }));

const parsed = (body: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
};

export const tokenOf = (tend: Tend): string | null => {
  const read = tend.setting(TOKEN, nullable(text));
  const token = read.kind === "value" ? (read.value?.trim() ?? "") : "";
  return token === "" ? null : token;
};

const rested = async (
  tend: Tend,
  until: number,
  why: string,
): Promise<void> => {
  await tend.store.put(REST, { until, why });
};

const askedAgainAt = (
  headers: readonly (readonly [string, string])[],
  now: number,
): number => {
  const said =
    headers.find(([name]) => name.toLowerCase() === "retry-after")?.[1] ?? "";
  const until = /^\s*\d+\s*$/.test(said)
    ? now + Number(said) * 1000
    : Date.parse(said);
  return Number.isFinite(until) && until > now
    ? Math.min(Math.ceil(until), now + LONGEST_REST_MS)
    : now + LIMITED_MS;
};

const HOW_TO_REPLACE = `ask the person for a new one with secrets.ask, as ${TOKEN}`;

const answered = async (
  tend: Tend,
  path: string,
  what: string,
): Promise<Got<Page>> => {
  const token = tokenOf(tend);
  if (token === null)
    return no(
      "invalid",
      `On-call has no Better Stack API token: ${HOW_TO_REPLACE}`,
    );
  if (!/^[\x21-\x7e]+$/.test(token))
    return no(
      "invalid",
      `The Better Stack API token holds a space or a character no token has: ${HOW_TO_REPLACE}`,
    );
  const rest = decodedOr(restCodec, await tend.store.get(REST), null);
  if (rest !== null && rest.until > tend.world.clock.now())
    return no({ kind: "resting", until: stampOf(rest.until) }, rest.why);
  const resting = async (
    kind: Refusing,
    until: number,
    why: string,
  ): Promise<Got<never>> => {
    await rested(tend, until, why);
    return no(kind, why);
  };
  const sent = await tend.world.http.send(
    {
      method: "GET",
      url: `${HOST}${path}`,
      redirects: "answer",
      socket: null,
      headers: [["authorization", `Bearer ${token}`]],
      body: new Uint8Array(),
    },
    tend.signal,
  );
  if (sent.kind !== "response")
    return no(
      "unreachable",
      `Better Stack could not be reached for ${what}: ${sent.why.replaceAll(token, "(the token)")}`,
    );
  const now = tend.world.clock.now();
  if (sent.status === 429) {
    const until = askedAgainAt(sent.headers, now);
    return resting(
      { kind: "resting", until: stampOf(until) },
      until,
      `Better Stack limits how often it is asked, so On-call asks it nothing until ${stampOf(until)}`,
    );
  }
  if (sent.status === 401)
    return resting(
      "denied",
      now + REFUSED_MS,
      `Better Stack does not know the API token On-call has, so it watches nothing: ${HOW_TO_REPLACE}`,
    );
  if (sent.status === 403)
    return resting(
      "denied",
      now + REFUSED_MS,
      `The Better Stack API token On-call has may not read ${what}, so it watches nothing: it must be a global token or a team's Incidents token, of someone whose role in Better Stack is Responder or higher. ${HOW_TO_REPLACE}`,
    );
  if (sent.status >= 500)
    return no(
      "unreachable",
      `Better Stack answered HTTP ${sent.status} for ${what}`,
    );
  if (sent.status !== 200)
    return resting(
      "invalid",
      now + REFUSED_MS,
      `Better Stack answered HTTP ${sent.status} for ${what}, which On-call does not expect`,
    );
  const read = decodeWith(page, parsed(sent.body));
  return read.kind === "decoded"
    ? { kind: "value", value: read.value }
    : resting("invalid", now + REFUSED_MS, unknownWords(what, read.why));
};

const unknownWords = (what: string, why: string): string =>
  `Better Stack answered ${what} in a form On-call does not know: ${why}`;

const each = async <T>(
  tend: Tend,
  rows: readonly unknown[],
  as: Decoder<T>,
  what: string,
): Promise<Got<readonly T[]>> => {
  const read = decodeWith(list(as), rows);
  if (read.kind === "decoded") return { kind: "value", value: read.value };
  const why = unknownWords(what, read.why);
  await rested(tend, tend.world.clock.now() + REFUSED_MS, why);
  return no("invalid", why);
};

const INCIDENT_PAGES = 4;

const INCIDENTS_PATH = "/api/v8/incidents";

const listedIn = (rows: readonly unknown[]): Listed => {
  const incidents: Incident[] = [];
  const unread: Unread[] = [];
  for (const row of rows) {
    const read = decodeWith(incident, row);
    if (read.kind === "decoded") incidents.push(read.value);
    else
      unread.push({
        incident: isRecord(row) ? decodedOr(known(id), row["id"], null) : null,
        why: read.why.replace(/^value\.?/, ""),
      });
  }
  return { incidents, unread };
};

/** Better Stack answers for the team asked about, so one of another team is left out only where it says that nobody escalated it here. */
const isFor = (team: string, one: Incident): boolean =>
  one.team === null || one.team === team || one.shared !== false;

export const incidentsPath = (team: string, from: number, at: number): string =>
  `${INCIDENTS_PATH}?${new URLSearchParams({ resolved: "false", from: stampOf(from).slice(0, 10), per_page: "50", page: String(at), team_id: team })}`;

/** The incidents open since then, newest first as Better Stack lists them. It reads "from" as a day, so a page ends once it holds an older one. */
export const openIncidents = async (
  tend: Tend,
  team: string,
  since: number,
): Promise<Got<Open>> => {
  const open: Incident[] = [];
  const unread: Unread[] = [];
  let leftOut = 0;
  for (let at = 1, listed = 0; at <= INCIDENT_PAGES; at += 1) {
    const read = await answered(
      tend,
      incidentsPath(team, since, at),
      INCIDENTS,
    );
    if (read.kind !== "value") return read;
    const page = listedIn(read.value.data);
    open.push(...page.incidents);
    unread.push(...page.unread);
    listed += read.value.data.length;
    const isAll =
      read.value.next === null ||
      page.incidents.some((one) => one.startedAt < since);
    leftOut = isAll ? 0 : Math.max(1, read.value.total - listed);
    if (isAll) break;
  }
  return {
    kind: "value",
    value: {
      incidents: open.filter((one) => isFor(team, one)),
      unread,
      leftOut,
    },
  };
};

/** The latest incidents of every team the token reaches, those resolved included, as the watch would read them. */
export const latestIncidents = async (tend: Tend): Promise<Got<Listed>> => {
  const read = await answered(
    tend,
    `${INCIDENTS_PATH}?${new URLSearchParams({ per_page: "50", page: "1" })}`,
    "its incidents",
  );
  return read.kind === "value"
    ? { kind: "value", value: listedIn(read.value.data) }
    : read;
};

export const schedulesPath = (from: number, at: number): string =>
  `/api/v7/on-call-schedules?${new URLSearchParams({ from: stampOf(from), to: stampOf(from + AHEAD_MS), per_page: "250", page: String(at) })}`;

export const schedules = async (
  tend: Tend,
): Promise<Got<readonly Schedule[]>> => {
  const from = tend.world.clock.now();
  const rows: unknown[] = [];
  for (let at = 1; at <= PAGES_AT_MOST; at += 1) {
    const read = await answered(tend, schedulesPath(from, at), SCHEDULES);
    if (read.kind !== "value") return read;
    rows.push(...read.value.data);
    if (read.value.next === null) return each(tend, rows, schedule, SCHEDULES);
  }
  return no(
    "invalid",
    `Better Stack lists more on-call schedules than On-call reads: use an Incidents token of one team`,
  );
};
