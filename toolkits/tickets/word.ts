import {
  answeredByThePerson,
  decodeWith,
  defineTool,
  done,
  flag,
  list,
  nullable,
  real,
  refused,
  struct,
  text,
  type LiveWord,
  type Tend,
  type WordDetail,
} from "tend";

import { cardRequest, fieldsAt, statusKey } from "./linear";

const KEY = String.raw`[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}`;
const LINK = String.raw`https://linear\.app/([a-zA-Z0-9][a-zA-Z0-9_-]*)/issue/(${KEY})(?:/[\p{L}\p{N}_~%-]+(?:\.[\p{L}\p{N}_~%-]+)*)?/?`;
const NOT_TICKETS = String.raw`UTF-(?:8|16|32)|SHA-(?:1|224|256|384|512)|ISO-8601`;
const BARE = String.raw`(?!(?:${NOT_TICKETS})\b)${KEY}`;
const TICKET = new RegExp(`^${BARE}$`, "u");
const URL_TICKET = new RegExp(`^${LINK}$`, "u");

export const TICKET_WORD = String.raw`(?<![\p{L}\p{N}_@#/=.\-])(?:${LINK}|${BARE})(?![\p{L}\p{N}_/@%=\-]|\.[\p{L}\p{N}_])`;

const SAID = new RegExp(TICKET_WORD, "u");

const SAID_ALL = new RegExp(TICKET_WORD, "gu");

const NOT_BRANCH_TICKETS = String.raw`(?:fix|feat|update|upgrade|bump|release|hotfix|add|remove|revert|chore|docs|test|v[0-9]+)-[0-9]+`;

const BRANCH = new RegExp(
  String.raw`(?:^|/)(?!(?:${NOT_TICKETS}|${NOT_BRANCH_TICKETS})(?=[-/.]|$))([a-z][a-z0-9]{1,9}-[1-9][0-9]{0,9})(?=[-/]|$)`,
  "i",
);

type Pulled = {
  readonly headRef: string;
  readonly title: string;
  readonly body: string;
};

const saidIn = (words: string): string | null => {
  const found = SAID.exec(words);
  return found === null ? null : (referenceOf(found[0])?.identifier ?? null);
};

const onlyOneIn = (words: string): string | null => {
  const named = new Set(
    [...words.matchAll(SAID_ALL)].flatMap(
      (found) => referenceOf(found[0])?.identifier ?? [],
    ),
  );
  return named.size === 1 ? [...named][0]! : null;
};

export const ticketsOfPull = (pull: Pulled): readonly string[] => {
  const named = [
    BRANCH.exec(pull.headRef)?.[1]?.toUpperCase() ?? null,
    saidIn(pull.title),
    onlyOneIn(pull.body),
  ];
  return named.filter(
    (one, at): one is string => one !== null && named.indexOf(one) === at,
  );
};

type Reference = {
  readonly identifier: string;
  readonly workspace: string | null;
};

const referenceOf = (said: string): Reference | null => {
  if (TICKET.test(said)) return { identifier: said, workspace: null };
  const match = URL_TICKET.exec(said);
  if (!match || new URL(said).pathname.split("/")[3] !== match[2]) return null;
  return { identifier: match[2]!, workspace: match[1]!.toLowerCase() };
};

type Seen = {
  readonly workspace: string;
  readonly status: WordDetail["status"];
  readonly at: number;
};
const seenBy = new WeakMap<Tend["world"], Map<string, Seen>>();
const STATUS_AGE_MS = 60_000;

const remember = (
  tend: Tend,
  key: string,
  workspace: string,
  status: WordDetail["status"],
) => {
  const seen = seenBy.get(tend.world) ?? new Map<string, Seen>();
  const at = tend.world.clock.now();
  for (const [old, value] of seen)
    if (at - value.at >= STATUS_AGE_MS) seen.delete(old);
  if (seen.size >= 128) seen.delete(seen.keys().next().value!);
  seen.set(key, { workspace, status, at });
  seenBy.set(tend.world, seen);
};

export const ticketWord = async (
  tend: Tend,
  said: string,
): Promise<LiveWord | null> => {
  const ref = referenceOf(said);
  if (!ref) return null;
  const key = statusKey(tend, ref.identifier);
  if (key === null) return null;
  const seen = seenBy.get(tend.world)?.get(key);
  const current =
    seen &&
    tend.world.clock.now() - seen.at < STATUS_AGE_MS &&
    (ref.workspace === null || ref.workspace === seen.workspace);
  const chip: LiveWord["chip"] = current
    ? seen.status
    : { words: "", tone: "plain" };
  const workspace = ref.workspace ?? seen?.workspace ?? null;
  return {
    chip,
    card: `root = Stack("stack", [Text("Linear · ${ref.identifier}")])`,
    url:
      workspace === null
        ? null
        : `https://linear.app/${workspace}/issue/${ref.identifier}`,
  };
};

const DETAIL = `query TicketDetail($identifier: String!) {
  viewer { id }
  issue(id: $identifier) {
    id identifier url title updatedAt archivedAt trashed
    description priorityLabel dueDate assignee { name } project { name }
    state { id name type }
    team {
      id name key organization { id urlKey }
      states(first: 100, includeArchived: false) { nodes { id name type position archivedAt } }
    }
  }
}`;

const named = struct({ name: text });
const state = { id: text, name: text, type: text };
const candidate = struct({
  ...state,
  position: real,
  archivedAt: nullable(text),
});
const ticket = struct({
  id: text,
  identifier: text,
  url: text,
  title: text,
  updatedAt: text,
  archivedAt: nullable(text),
  trashed: nullable(flag),
  description: nullable(text),
  priorityLabel: text,
  dueDate: nullable(text),
  assignee: nullable(named),
  project: nullable(named),
  state: struct(state),
  team: struct({
    id: text,
    name: text,
    key: text,
    organization: struct({ id: text, urlKey: text }),
    states: struct({ nodes: list(candidate) }),
  }),
});

const detail = struct({
  viewer: struct({ id: text }),
  issue: nullable(ticket),
});
type Ticket = ReturnType<typeof ticket.decode>;
type Action = WordDetail["actions"][number];

const stateOf = ({ type, name }: Ticket["state"]): WordDetail["status"] => {
  if (type === "completed") return { words: name, tone: "ok" };
  if (type === "started") return { words: name, tone: "waits" };
  if (type === "triage") return { words: name, tone: "warn" };
  return { words: name, tone: "plain" };
};

const facts = (issue: Ticket): string => {
  const labels = [issue.assignee?.name ?? "Unassigned", issue.priorityLabel];
  if (issue.dueDate !== null) labels.push(`Due ${issue.dueDate}`);
  const items = [`Text(${JSON.stringify(labels.join(" · "))})`];
  const description = issue.description?.trim().replace(/\s+/gu, " ");
  if (description) {
    const letters = [...description];
    const summary =
      letters.length > 240 ? letters.slice(0, 239).join("") + "…" : description;
    items.push(`Text(${JSON.stringify(summary)})`);
  }
  return `root = Stack("stack", [${items.join(", ")}])`;
};

const groups = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
];

const targetsOf = (issue: Ticket) => {
  if (issue.archivedAt !== null) return [];
  const available = issue.team.states.nodes.filter(
    (one) =>
      one.archivedAt === null &&
      groups.includes(one.type) &&
      one.name.trim() &&
      one.id.trim(),
  );
  return available
    .filter(
      (one) =>
        one.id !== issue.state.id &&
        available.filter((other) => other.name.trim() === one.name.trim())
          .length === 1,
    )
    .sort(
      (one, other) =>
        groups.indexOf(one.type) - groups.indexOf(other.type) ||
        one.position - other.position ||
        one.id.localeCompare(other.id),
    )
    .slice(0, 31);
};

const actionsOf = (
  issue: Ticket,
  targets: ReturnType<typeof targetsOf>,
): readonly Action[] => {
  if (issue.archivedAt !== null) return [];
  const comment: Action = {
    label: "Comment",
    confirm: `Post this comment to ${issue.identifier} in Linear?`,
    prompt: "Write a comment",
    then: [],
    by: null,
    call: { tool: "tickets.comment", input: { issueId: issue.id } },
  };
  const moves = targets.map((one): Action => ({
    label: `Move to ${one.name}`,
    confirm: `Move ${issue.identifier} from ${issue.state.name} to ${one.name} in Linear?`,
    prompt: null,
    then: [],
    by: null,
    call: {
      tool: "tickets.move",
      input: {
        identifier: issue.identifier,
        issueId: issue.id,
        stateId: one.id,
      },
    },
  }));
  return [comment, ...moves];
};

export const ticketDetail = async (
  tend: Tend,
  said: string,
): Promise<WordDetail | null> => {
  const ref = referenceOf(said);
  if (!ref) return null;
  const key = statusKey(tend, ref.identifier);
  if (key === null) return null;
  seenBy.get(tend.world)?.delete(key);
  const read = await cardRequest(tend, DETAIL, { identifier: ref.identifier });
  if (read.kind !== "value")
    throw new Error(
      read.kind === "refused" ? read.refusal.why : "Linear is unavailable.",
    );
  if (key !== statusKey(tend, ref.identifier))
    throw new Error("The Linear account changed. Refresh this ticket.");
  const response = decodeWith(detail, read.value);
  if (response.kind !== "decoded")
    throw new Error("Linear returned an incomplete ticket.");
  const { issue, viewer } = response.value;
  if (issue === null || issue.trashed) return null;
  const { team } = issue;
  const url = referenceOf(issue.url);
  const workspace = team.organization.urlKey.toLowerCase();
  if (
    issue.identifier !== ref.identifier ||
    !issue.identifier.startsWith(team.key + "-") ||
    url?.identifier !== ref.identifier ||
    url.workspace !== workspace ||
    (ref.workspace !== null && ref.workspace !== workspace)
  ) {
    throw new Error("Linear returned a different ticket or workspace.");
  }
  const identity = [
    team.organization.id,
    viewer.id,
    team.id,
    issue.id,
    issue.identifier,
    issue.url,
    issue.updatedAt,
    issue.state.id,
    issue.state.name,
    issue.state.type,
    issue.title,
  ];
  if (identity.some((value) => !value.trim()))
    throw new Error("Linear returned an incomplete ticket.");
  const targets = targetsOf(issue);
  const revision = JSON.stringify([
    identity,
    issue.archivedAt,
    targets.map((one) => [one.id, one.name, one.type]),
  ]);
  const status: WordDetail["status"] =
    issue.archivedAt === null
      ? stateOf(issue.state)
      : { words: "Archived", tone: "plain" };
  remember(tend, key, workspace, status);
  return {
    provider: "Linear",
    reference: issue.identifier,
    title: issue.title,
    url: issue.url,
    revision,
    subtitle:
      issue.project === null
        ? team.name
        : `${team.name} · ${issue.project.name}`,
    status,
    card: facts(issue),
    actions: actionsOf(issue, targets),
  };
};

const COMMENT = `mutation TicketComment($input: CommentCreateInput!) {
  commentCreate(input: $input) { success comment { id issue { id identifier } } }
}`;

const MOVE = `mutation TicketMove($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success issue { id identifier state { id name type } } }
}`;

const denied = () =>
  refused(
    "denied",
    "Only a person confirming a Linear ticket action can do this.",
  );

const byToolkitCode = (tend: Tend): boolean =>
  tend.madeBy.kind === "listener" || tend.madeBy.kind === "toolkit";

const COMMENT_DENIED =
  "A Linear comment is posted by a person confirming it on a ticket's card, or by a toolkit's own code: its listener, or what it does when a Tendy ends.";

const isOn = (issue: ReturnType<typeof fieldsAt>, issueId: string): boolean =>
  issue !== null && (issue.id === issueId || issue.identifier === issueId);

export const comment = defineTool({
  says: "Posts a comment on a Linear ticket, named by its id or its identifier such as GAR-12: one a person confirmed on the ticket's card, or one a toolkit's own code writes from its listener or when a Tendy ends.",
  input: { issueId: "string", body: "string" },
  onlyReads: false,
  calledBy: "anyone",
  call: async (tend, { issueId, body }) => {
    if (!answeredByThePerson(tend, "tickets") && !byToolkitCode(tend))
      return refused("denied", COMMENT_DENIED);
    if (!body.trim() || body.length > 10_000)
      return refused("invalid", "Write a comment of up to 10,000 characters.");
    const read = await cardRequest(tend, COMMENT, { input: { issueId, body } });
    if (read.kind !== "value") return read;
    const created = fieldsAt(read.value, "commentCreate");
    const id = fieldsAt(created, "comment")?.id;
    if (
      created?.success !== true ||
      typeof id !== "string" ||
      !id ||
      !isOn(fieldsAt(created, "comment", "issue"), issueId)
    ) {
      return refused(
        "unreachable",
        "Linear did not confirm this comment. Refresh the ticket before posting again.",
      );
    }
    return done("comment", id);
  },
});

export const move = defineTool({
  says: "Change the status confirmed on a Linear ticket card.",
  input: { identifier: "string", issueId: "string", stateId: "string" },
  onlyReads: false,
  calledBy: "anyone",
  call: async (tend, { identifier, issueId, stateId }) => {
    if (!answeredByThePerson(tend, "tickets")) return denied();
    const key = statusKey(tend, identifier);
    if (key === null)
      return refused("invalid", "Set a Linear API key to change this status.");
    const seen = seenBy.get(tend.world)?.get(key);
    seenBy.get(tend.world)?.delete(key);
    const read = await cardRequest(tend, MOVE, {
      id: issueId,
      input: { stateId },
    });
    if (read.kind !== "value") return read;
    const updated = fieldsAt(read.value, "issueUpdate");
    const changed = fieldsAt(updated, "issue");
    const status = decodeWith(struct(state), changed?.state);
    if (
      updated?.success !== true ||
      changed?.id !== issueId ||
      changed.identifier !== identifier ||
      status.kind !== "decoded" ||
      status.value.id !== stateId
    ) {
      return refused(
        "unreachable",
        "Linear did not confirm this status. Refresh the ticket before trying again.",
      );
    }
    if (seen) remember(tend, key, seen.workspace, stateOf(status.value));
    return done("state", stateId);
  },
});
