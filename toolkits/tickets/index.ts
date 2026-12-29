import {
  decodeWith,
  defineToolkit,
  doneAll,
  list,
  nullable,
  queued,
  refused,
  struct,
  text,
  TOOL_DEADLINE_MS,
  union,
  type Answer,
  type Got,
  type Json,
  type Tend,
} from "tend";

import {
  changeFilings,
  filedOf,
  filingsIn,
  generationOf,
  type Filed,
} from "./filings";
import {
  answered,
  eachOf,
  fieldsAt,
  graphql,
  keyedByToken,
  no,
  nodesAt,
  TOKEN,
} from "./linear";
import {
  comment as postComment,
  move,
  ticketDetail,
  ticketWord,
  TICKET_WORD,
} from "./word";

const ROWS_QUERY = `query TicketRows($team: String!, $after: String) {
  issues(filter: { team: { key: { eq: $team } }, state: { type: { nin: ["completed", "canceled"] } } }, first: 100, after: $after) {
    nodes { identifier title state { name } project { name } inverseRelations(first: 50) { nodes { type issue { identifier state { type } } } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const LED_QUERY = `query TicketsLed {
  projects(first: 100, filter: { lead: { isMe: { eq: true } }, state: { nin: ["completed", "canceled"] } }) { nodes { id name targetDate } }
}`;

const CREATE_MUTATION = `mutation TicketFile($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier } }
}`;

const RELATE_MUTATION = `mutation TicketRelate($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) { success }
}`;

const CLOSING_FIELDS =
  "identifier title state { type } relations(first: 20) { nodes { type relatedIssue { identifier } } } comments(first: 50) { nodes { body createdAt } }";

const CLOSED_TYPES = ["completed", "canceled", "duplicate"];

const SQUASHED = /\b(?:squashed into|duplicate of)\s+([a-z][a-z0-9]*-\d+)/i;

type Named = { readonly name: string };

type Blocker = {
  readonly type: string;
  readonly issue: {
    readonly identifier: string;
    readonly state: { readonly type: string };
  };
};

type Node = {
  readonly identifier: string;
  readonly title: string;
  readonly state: Named;
  readonly project: Named | null;
  readonly inverseRelations: { readonly nodes: readonly Blocker[] };
};

const named = struct<Named>({ name: text });

const node = struct<Node>({
  identifier: text,
  title: text,
  state: named,
  project: nullable(named),
  inverseRelations: struct({
    nodes: list(
      struct<Blocker>({
        type: text,
        issue: struct({ identifier: text, state: struct({ type: text }) }),
      }),
    ),
  }),
});

type Project = {
  readonly id: string;
  readonly name: string;
  readonly targetDate: string | null;
};

const project = struct<Project>({
  id: text,
  name: text,
  targetDate: nullable(text),
});

type Made = { readonly id: string; readonly identifier: string };

const made = struct<Made>({ id: text, identifier: text });

export type Row = {
  readonly identifier: string;
  readonly title: string;
  readonly state: string;
  readonly project: string | null;
  readonly blockedBy: readonly string[];
  readonly generation: number;
};

export type Closing =
  | { readonly kind: "done" }
  | { readonly kind: "canceled" }
  | { readonly kind: "duplicate"; readonly of: string }
  | { readonly kind: "gone" };

type Page = {
  readonly nodes: readonly unknown[];
  readonly next: string | null;
};

const pageOf = (data: unknown, after: string | null): Page => {
  const issues = fieldsAt(data, "issues");
  const info = fieldsAt(issues, "pageInfo");
  const cursor = info?.endCursor;
  const more =
    info?.hasNextPage === true &&
    typeof cursor === "string" &&
    cursor !== after;
  return { nodes: nodesAt(issues), next: more ? cursor : null };
};

const rowOf = (one: Node, filings: readonly Filed[]): Row => ({
  identifier: one.identifier,
  title: one.title,
  state: one.state.name,
  project: one.project?.name ?? null,
  blockedBy: one.inverseRelations.nodes
    .filter(
      (relation) =>
        relation.type === "blocks" &&
        !CLOSED_TYPES.includes(relation.issue.state.type),
    )
    .map((relation) => relation.issue.identifier),
  generation: generationOf(filings, one.identifier),
});

const pagesOf = async (
  tend: Tend,
  team: string,
): Promise<Got<{ readonly nodes: readonly unknown[] }>> => {
  const walk = async (
    after: string | null,
    nodes: readonly unknown[],
  ): Promise<Got<{ readonly nodes: readonly unknown[] }>> => {
    const data = await graphql(tend, ROWS_QUERY, { team, after });
    if (data.kind !== "value") return data;
    const page = pageOf(data.value, after);
    const all = [...nodes, ...page.nodes];
    return page.next === null
      ? { kind: "value", value: { nodes: all } }
      : walk(page.next, all);
  };
  return walk(null, []);
};

const rows = async (tend: Tend, team: string): Promise<Answer> => {
  const pages = await pagesOf(tend, team);
  if (pages.kind !== "value") return pages;
  const stored = await filingsIn(tend.store);
  if (stored.kind === "closed")
    return refused("gone", "the call ended before its rows were read");
  const read = eachOf(pages.value.nodes, node, "ticket");
  return doneAll({
    rows: read.kept.map((one) => rowOf(one, stored.value)),
    warnings: [...read.warnings, ...stored.warnings],
  });
};

const led = async (tend: Tend): Promise<Answer> => {
  const data = await graphql(tend, LED_QUERY, {});
  if (data.kind !== "value") return data;
  const read = eachOf(nodesAt(data.value, "projects"), project, "project");
  return doneAll({ projects: read.kept, warnings: read.warnings });
};

export const issueIdOf = (organization: string, key: string): string => {
  const hex = new Bun.CryptoHasher("sha256")
    .update(JSON.stringify([organization, key]))
    .digest("hex");
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const ORGANIZATION_QUERY = `query TicketOrganization {
  viewer { organization { id } }
}`;

const organizationOf = async (tend: Tend): Promise<Got<string>> => {
  const key = keyedByToken(tend, "organization");
  if (key === null)
    return no("invalid", `Linear needs an API key: set the secret ${TOKEN}`);
  const kept = await tend.store.get(`organization ${key}`);
  if (typeof kept === "string") return { kind: "value", value: kept };
  const data = await graphql(tend, ORGANIZATION_QUERY, {});
  if (data.kind !== "value") return data;
  const id = fieldsAt(data.value, "viewer", "organization")?.id;
  if (typeof id !== "string" || id === "")
    return no(
      "unreachable",
      "Linear did not say which workspace the API key is in",
    );
  await tend.store.put(`organization ${key}`, id);
  return { kind: "value", value: id };
};

const MADE_QUERY = `query TicketMade($id: String!) {
  issue(id: $id) { id identifier }
}`;

const madeBefore = async (tend: Tend, id: string): Promise<Made | null> => {
  const read = await answered(tend, MADE_QUERY, { id });
  return read.kind === "value"
    ? (eachOf([fieldsAt(read.value.data, "issue")], made, "ticket").kept[0] ??
        null)
    : null;
};

const create = async (
  tend: Tend,
  id: string,
  filed: Filed,
): Promise<Got<Made>> => {
  const data = await graphql(tend, CREATE_MUTATION, {
    input: {
      id,
      teamId: filed.team,
      title: filed.title,
      description: filed.description,
    },
  });
  if (data.kind !== "value") return data;
  const issue = eachOf(
    [fieldsAt(data.value, "issueCreate", "issue")],
    made,
    "ticket",
  ).kept[0];
  return issue === undefined
    ? no("unreachable", "Linear answered, but made no ticket")
    : { kind: "value", value: issue };
};

const related = async (
  tend: Tend,
  ticket: Made,
  follows: string,
): Promise<string | null> => {
  const data = await graphql(tend, RELATE_MUTATION, {
    input: { issueId: ticket.id, relatedIssueId: follows, type: "related" },
  });
  if (
    data.kind === "value" &&
    fieldsAt(data.value, "issueRelationCreate")?.success === true
  )
    return null;
  const why =
    data.kind === "refused" ? data.refusal.why : "Linear made no relation";
  return `Filed ${ticket.identifier}, but it is not related to ${follows}: ${why}`;
};

const TEAM_QUERY = `query TicketTeam($id: String!) {
  issue(id: $id) { team { id } }
}`;

type As =
  | { readonly kind: "flake"; readonly team: string }
  | { readonly kind: "followUp"; readonly follows: string };

const filedAs = union<As>({
  flake: { team: text },
  followUp: { follows: text },
});

const AS_SCHEMA: Json = {
  oneOf: [
    {
      type: "object",
      properties: {
        kind: { const: "flake" },
        team: { type: "string", description: "The Linear team's id." },
      },
      required: ["kind", "team"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "followUp" },
        follows: {
          type: "string",
          description:
            "The ticket it follows from, such as GAR-12; it is filed in that ticket's team.",
        },
      },
      required: ["kind", "follows"],
      additionalProperties: false,
    },
  ],
};

type Decided =
  | { readonly kind: "send" }
  | { readonly kind: "answer"; readonly answer: Answer };

const decided = (
  filings: readonly Filed[],
  key: string,
  now: number,
): Decided => {
  const same = filings.find((one) => one.key === key);
  if (same !== undefined && same.ticket !== null)
    return {
      kind: "answer",
      answer: doneAll({ ticket: same.ticket, already: true, warnings: [] }),
    };
  if (
    same !== undefined &&
    same.sending !== null &&
    now - same.sending < TOOL_DEADLINE_MS
  )
    return {
      kind: "answer",
      answer: queued(`the filing of ${key} already under way`, "authored"),
    };
  return { kind: "send" };
};

type Resolved =
  | {
      readonly kind: "team";
      readonly team: string;
      readonly warnings: readonly string[];
    }
  | { readonly kind: "answer"; readonly answer: Answer };

const followedTeam = async (
  tend: Tend,
  key: string,
  follows: string,
  now: number,
): Promise<Resolved> => {
  const looked = await changeFilings<Decided>(tend.store, (filings) => ({
    filings,
    value: decided(filings, key, now),
  }));
  if (looked.kind === "closed")
    return {
      kind: "answer",
      answer: refused("gone", "the call ended before the filing was kept"),
    };
  if (looked.value.kind === "answer")
    return {
      kind: "answer",
      answer: withWarnings(looked.value.answer, looked.warnings),
    };
  const data = await graphql(tend, TEAM_QUERY, { id: follows });
  if (data.kind !== "value") return { kind: "answer", answer: data };
  const id = fieldsAt(data.value, "issue", "team")?.id;
  return typeof id === "string" && id !== ""
    ? { kind: "team", team: id, warnings: looked.warnings }
    : {
        kind: "answer",
        answer: refused(
          "gone",
          `Linear knows no ticket ${follows}, so nothing follows it`,
        ),
      };
};

const sending = async (
  tend: Tend,
  filed: Filed,
  tried: boolean,
): Promise<Got<Made>> => {
  const organization = await organizationOf(tend);
  if (organization.kind !== "value") return organization;
  const id = issueIdOf(organization.value, filed.key);
  const before = tried ? await madeBefore(tend, id) : null;
  return before === null
    ? create(tend, id, filed)
    : { kind: "value", value: before };
};

type Found =
  | { readonly kind: "send"; readonly filed: Filed; readonly tried: boolean }
  | { readonly kind: "answer"; readonly answer: Answer };

type Asked = {
  readonly key: string;
  readonly title: string;
  readonly description: string;
};

const file = async (tend: Tend, asked: Asked, as: As): Promise<Answer> => {
  const filing = {
    ...asked,
    kind: as.kind,
    follows: as.kind === "followUp" ? as.follows : null,
  };
  const now = tend.world.clock.now();
  const resolved: Resolved =
    as.kind === "flake"
      ? { kind: "team", team: as.team, warnings: [] }
      : await followedTeam(tend, filing.key, as.follows, now);
  if (resolved.kind === "answer") return resolved.answer;
  const found = await changeFilings<Found>(tend.store, (filings) => {
    const again = decided(filings, filing.key, now);
    if (again.kind === "answer") return { filings, value: again };
    const others = filings.filter((one) => one.key !== filing.key);
    const filed = filedOf({ ...filing, team: resolved.team }, others);
    return {
      filings: [...others, { ...filed, sending: now }],
      value: { kind: "send", filed, tried: others.length < filings.length },
    };
  });
  if (found.kind === "closed")
    return refused("gone", "the call ended before the filing was kept");
  const warnings = [...resolved.warnings, ...found.warnings];
  if (found.value.kind === "answer")
    return withWarnings(found.value.answer, warnings);
  const filed = found.value.filed;
  const sent = await sending(tend, filed, found.value.tried);
  const ticket = sent.kind === "value" ? sent.value.identifier : null;
  await changeFilings(tend.store, (filings) => ({
    filings: filings.map((one) =>
      one.key === filed.key ? { ...one, ticket, sending: null } : one,
    ),
    value: null,
  }));
  if (sent.kind !== "value") return sent;
  const relation =
    filed.follows === null
      ? null
      : await related(tend, sent.value, filed.follows);
  return doneAll({
    ticket: sent.value.identifier,
    already: false,
    warnings: [...warnings, ...(relation === null ? [] : [relation])],
  });
};

const withWarnings = (answer: Answer, warnings: readonly string[]): Answer =>
  answer.kind === "done" && warnings.length > 0
    ? { kind: "done", done: { ...answer.done, warnings: [...warnings] } }
    : answer;

const COMMENTS_QUERY = `query TicketComments($id: String!) {
  issue(id: $id) { comments(first: 100, orderBy: createdAt, filter: { user: { isMe: { eq: true } } }) { nodes { body } } }
}`;

const commentsOn = async (tend: Tend, ticket: string): Promise<Answer> => {
  const data = await graphql(tend, COMMENTS_QUERY, { id: ticket });
  if (data.kind !== "value") return data;
  if (fieldsAt(data.value, "issue") === null)
    return refused("gone", `Linear knows no ticket ${ticket}`);
  return doneAll({
    comments: eachOf(
      nodesAt(data.value, "issue", "comments"),
      struct<{ readonly body: string }>({ body: text }),
      "comment",
    ).kept.map((one) => one.body),
  });
};

const squashedInto = (body: string): string | null =>
  SQUASHED.exec(body)?.[1]?.toUpperCase() ?? null;

type Comment = { readonly body: string; readonly createdAt: string };

const comment = struct<Comment>({ body: text, createdAt: text });

const closingOf = (issue: unknown): Closing | null => {
  const type = fieldsAt(issue, "state")?.type;
  if (type === "completed") return { kind: "done" };
  if (type === "canceled") return { kind: "canceled" };
  if (type !== "duplicate") return null;
  const relation = nodesAt(issue, "relations")
    .map((one) => fieldsAt(one))
    .find(
      (one) =>
        one?.type === "duplicate" &&
        typeof fieldsAt(one, "relatedIssue")?.identifier === "string",
    );
  const byRelation = fieldsAt(relation, "relatedIssue")?.identifier;
  if (typeof byRelation === "string")
    return { kind: "duplicate", of: byRelation };
  const latestFirst = [
    ...eachOf(nodesAt(issue, "comments"), comment, "comment").kept,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const bySquash =
    latestFirst
      .map((one) => squashedInto(one.body))
      .find((of) => of !== null) ?? null;
  return bySquash === null
    ? { kind: "canceled" }
    : { kind: "duplicate", of: bySquash };
};

const closed = async (
  tend: Tend,
  tickets: readonly string[],
): Promise<Answer> => {
  if (tickets.length === 0)
    return doneAll({ closed: [], titles: [], warnings: [] });
  const alias = (at: number): string => `t${at}`;
  const declared = tickets.map((_, at) => `$${alias(at)}: String!`).join(", ");
  const fields = tickets
    .map(
      (_, at) => `${alias(at)}: issue(id: $${alias(at)}) { ${CLOSING_FIELDS} }`,
    )
    .join(" ");
  const variables: { [name: string]: Json } = Object.fromEntries(
    tickets.map((ticket, at) => [alias(at), ticket]),
  );
  const whole = await answered(
    tend,
    `query TicketsClosed(${declared}) { ${fields} }`,
    variables,
  );
  if (whole.kind !== "value") return whole;
  const { data, errors } = whole.value;
  const unplaced = errors.find((error) => error.at === null);
  if (unplaced !== undefined)
    return refused(
      "invalid",
      `Linear refused the request: ${unplaced.message}`,
    );
  const read = tickets.map((ticket, at) => {
    const name = alias(at);
    const missing =
      data[name] === null ||
      (data[name] === undefined && errors.some((error) => error.at === name));
    if (missing)
      return { ticket, closing: { kind: "gone" } as Closing, warning: null };
    if (data[name] === undefined)
      return {
        ticket,
        closing: null,
        warning: `Linear did not answer for ${ticket}, so how it closed was not read`,
      };
    return { ticket, closing: closingOf(data[name]), warning: null };
  });
  return doneAll({
    titles: tickets.flatMap((ticket, at) => {
      const title = fieldsAt(data[alias(at)])?.title;
      return typeof title === "string" && title.trim() !== ""
        ? [{ ticket, title }]
        : [];
    }),
    closed: read.flatMap((one) =>
      one.closing === null
        ? []
        : [{ ticket: one.ticket, closing: one.closing }],
    ),
    warnings: read.flatMap((one) =>
      one.warning === null ? [] : [one.warning],
    ),
  });
};

export default defineToolkit({
  id: "tickets",
  name: "Tickets",
  needs: "Needs the Linear API key, asked with secrets.ask.",
  jobs: [],
  settings: [],
  secrets: [{ id: TOKEN, label: "Linear API key" }],
  tools: {
    comment: postComment,
    move,
    rows: {
      says: "A Linear team's open tickets as plan rows: identifier, title, state, project, the open tickets that block it, and how many follow-ups deep Tend filed it.",
      input: {
        team: {
          type: "string",
          description: "The Linear team's key, such as GAR.",
        },
      },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => rows(tend, input.team),
    },
    led: {
      says: "The open Linear projects the person whose API key this is leads.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => led(tend),
    },
    file: {
      says: "Files a flake or follow-up ticket in Linear; filing the same key again answers the ticket already filed, even when Linear made it but its answer was lost. A flake names its team; a follow-up names the ticket it follows and is filed in that ticket's team.",
      input: {
        key: {
          type: "string",
          description:
            "What the ticket is about, such as flake:garden/app#41:unit; the same key files once.",
        },
        as: {
          type: "schema",
          schema: AS_SCHEMA,
          description:
            "What it is filed as: a flake in a team, or a follow-up of a ticket.",
        },
        title: "string",
        description: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => {
        const as = decodeWith(filedAs, input.as);
        if (as.kind !== "decoded")
          return Promise.resolve(
            refused(
              "invalid",
              `as is { kind: "flake", team } or { kind: "followUp", follows }: ${as.why}`,
            ),
          );
        return file(
          tend,
          {
            key: input.key,
            title: input.title,
            description: input.description,
          },
          as.value,
        );
      },
    },
    comments: {
      says: "The words of the latest 100 comments the Linear API key's own user wrote on a Linear ticket, named by its identifier such as GAR-12.",
      input: { ticket: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => commentsOn(tend, input.ticket),
    },
    closed: {
      says: "The titles of the tickets named and, for those no longer open, how each closed: done, canceled, gone, or a duplicate of the ticket it went into.",
      input: {
        tickets: {
          type: "array",
          items: "string",
          description: "Ticket identifiers, such as GAR-12.",
        },
      },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => closed(tend, input.tickets),
    },
  },
  listens: [],
  words: {
    ticket: { pattern: TICKET_WORD, read: ticketWord, detail: ticketDetail },
  },
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
