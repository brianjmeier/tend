import {
  decodeWith,
  defineToolkit,
  done,
  list,
  refused,
  struct,
  text,
  words,
  type Json,
} from "tend";

const MINUTE = 60_000;

export const MOST_ROWS = 500;

const STATUSES = ["Todo", "In progress", "In review", "Done"] as const;

type Status = (typeof STATUSES)[number];

type Ticket = {
  readonly key: string;
  readonly title: string;
  readonly team: string;
  readonly who: string;
  readonly status: Status;
  readonly tags: readonly string[];
  readonly link: string;
};

const ticket = struct<Ticket>({
  key: text,
  title: text,
  team: text,
  who: text,
  status: words(STATUSES),
  tags: list(text),
  link: text,
});

const TICKETS = "tickets";

const TONE: Readonly<Record<Status, "plain" | "ok" | "warn" | "waits">> = {
  Todo: "plain",
  "In progress": "warn",
  "In review": "waits",
  Done: "ok",
};

export const ANYONE = "anyone";

export const tooMany = (count: number, team: string): string =>
  `the Shed holds ${count} tickets for team ${team}, more than the ${MOST_ROWS} a board shows: narrow it with who=<a name>`;

const keptTickets = async (stored: Json | null): Promise<readonly Ticket[]> => {
  const read = decodeWith(list(ticket), stored ?? []);
  if (read.kind === "refused")
    throw new Error(`the Shed's own store is unreadable: ${read.why}`);
  return read.value;
};

const given = (
  params: Readonly<Record<string, string>>,
  name: string,
): string => {
  const value = params[name];
  if (value === undefined)
    throw new Error(
      `the region gives no ${name}: give it as ${name}=<a value>`,
    );
  return value;
};

const rowOf = (one: Ticket): Json => ({
  id: one.key,
  title: one.title,
  end: one.who,
  word: one.status,
  tone: TONE[one.status],
  press: null,
  also: null,
  address: one.link,
  opens: null,
  asks: null,
  group: one.status,
  tags: one.tags.map((tag) => ({ word: tag, tone: "plain" })),
  progress: null,
});

export default defineToolkit({
  id: "shed",
  name: "Shed",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    file: {
      says: "Keeps the Shed's tickets, written as a JSON list of tickets, each a key, title, team, who, status (Todo, In progress, In review or Done), tags and link, in place of those it held.",
      input: { tickets: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const read = decodeWith(
          list(ticket),
          JSON.parse(input.tickets) as Json,
        );
        if (read.kind === "refused") return refused("invalid", read.why);
        await tend.store.put(TICKETS, read.value as unknown as Json);
        return done("filed", read.value.length);
      },
    },
  },
  listens: [],
  words: {},
  publishes: {
    tickets: {
      shape: "list",
      every: MINUTE,
      params: ["team", "who"],
      read: async (tend, params) => {
        const team = given(params, "team");
        const who = given(params, "who");
        const kept = (await keptTickets(await tend.store.get(TICKETS))).filter(
          (one) => one.team === team && (who === ANYONE || one.who === who),
        );
        if (kept.length > MOST_ROWS)
          throw new Error(tooMany(kept.length, team));
        return {
          from: `Shed tickets · Team ${team} · ${who === ANYONE ? "Anyone" : `For ${who}`}`,
          groups: STATUSES.map((name) => ({ name, waits: false })),
          items: kept.map(rowOf),
        };
      },
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
