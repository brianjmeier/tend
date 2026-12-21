import {
  defineRole,
  defineToolkit,
  done,
  type Answer,
  type Json,
  type Tend,
  type World,
} from "tend";
import { garden, type Garden } from "tend/testing";

import tickets from "./index";
import { LINEAR, TOKEN } from "./linear";

type Headers = readonly (readonly [string, string])[];

type Answered = {
  readonly kind: "response";
  readonly status: number;
  readonly headers: Headers;
  readonly body: Uint8Array;
};

type Sent = {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
};

export type Scripted = World["http"] & {
  respond(method: "POST", url: string, answer: Answered): void;
  respondNever(method: "POST", url: string): void;
  sent(): Sent[];
};

export const keeper = defineToolkit({
  id: "tickets",
  name: "Tickets",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [{ id: TOKEN, label: "Linear API key" }],
  tools: {
    seed: {
      says: "Puts a value in the toolkit's store, as an older tickets tool left it.",
      input: { key: "string", value: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        await tend.store.put(input.key, JSON.parse(input.value) as Json);
        return done("seeded", input.key);
      },
    },
    peek: {
      says: "What the toolkit's store holds under a key.",
      input: { key: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        done("value", await tend.store.get(input.key)),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const planner = defineRole({
  id: "planner",
  tools: [
    "tickets.rows",
    "tickets.led",
    "tickets.file",
    "tickets.closed",
    "tickets.comments",
    "tickets.seed",
    "tickets.peek",
  ],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

export type Bench = {
  readonly g: Garden;
  readonly tend: Tend;
  readonly http: Scripted;
};

export const bench = (token: string | null): Bench => {
  const g = garden({ toolkits: [tickets], roles: [planner] });
  if (token !== null) g.choose(TOKEN, token);
  const tend = g.wear("planner");
  return { g, tend, http: tend.world.http as Scripted };
};

export const seeded = async (
  b: Bench,
  key: string,
  value: Json,
): Promise<void> => {
  b.g.swap({ kind: "toolkit", toolkit: keeper });
  await b.tend.call("tickets.seed", { key, value: JSON.stringify(value) });
  b.g.swap({ kind: "toolkit", toolkit: tickets });
};

export const peeked = async (b: Bench, key: string): Promise<Json> => {
  b.g.swap({ kind: "toolkit", toolkit: keeper });
  const answer = await b.tend.call("tickets.peek", { key });
  b.g.swap({ kind: "toolkit", toolkit: tickets });
  return answer.kind === "done" ? (answer.done.value ?? null) : null;
};

const bytes = (value: Json): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(value));

export const linearSays = (
  b: Bench,
  status: number,
  headers: Headers,
  body: Json,
): void =>
  b.http.respond("POST", LINEAR, {
    kind: "response",
    status,
    headers,
    body: bytes(body),
  });

export const data = (b: Bench, value: Json): void =>
  linearSays(b, 200, [], { data: value });

export type Asked = {
  readonly query: string;
  readonly variables: { readonly [name: string]: Json };
  readonly authorization: string | null;
};

export const asked = (b: Bench): readonly Asked[] =>
  b.http.sent().map((request) => {
    const body = JSON.parse(new TextDecoder().decode(request.body)) as {
      query: string;
      variables: { [name: string]: Json };
    };
    return {
      query: body.query,
      variables: body.variables,
      authorization:
        request.headers.find(([name]) => name === "authorization")?.[1] ?? null,
    };
  });

export const field = (answer: Answer, name: string): Json => {
  if (answer.kind !== "done")
    throw new Error(`the call did not answer done: ${JSON.stringify(answer)}`);
  return answer.done[name] ?? null;
};

export const why = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : `not refused: ${JSON.stringify(answer)}`;

export const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

export type Blocking = {
  readonly by: string;
  readonly relation: string;
  readonly state: string;
};

export const issue = (
  identifier: string,
  title: string,
  state: string,
  project: string | null,
  blocking: readonly Blocking[],
): Json => ({
  identifier,
  title,
  state: { name: state },
  project: project === null ? null : { name: project },
  inverseRelations: {
    nodes: blocking.map((one) => ({
      type: one.relation,
      issue: { identifier: one.by, state: { type: one.state } },
    })),
  },
});

export const page = (nodes: readonly Json[], next: string | null): Json => ({
  issues: {
    nodes: [...nodes],
    pageInfo: { hasNextPage: next !== null, endCursor: next },
  },
});

export const quiet = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};
