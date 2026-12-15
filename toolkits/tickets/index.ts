import { defineToolkit, doneAll, list, nullable, queued, refused, struct, text, TOOL_DEADLINE_MS, type Answer, type Got, type Json, type Tend } from "tend"

import { changeFilings, filedOf, filingsIn, generationOf, type Filed, type Filing } from "./filings"
import { answered, eachOf, fieldsAt, graphql, no, nodesAt, TOKEN } from "./linear"
import { comment as postComment, move, ticketDetail, ticketWord, TICKET_WORD } from "./word"

const ROWS_QUERY = `query TicketRows($team: String!, $after: String) {
  issues(filter: { team: { key: { eq: $team } }, state: { type: { nin: ["completed", "canceled"] } } }, first: 100, after: $after) {
    nodes { identifier title state { name } project { name } inverseRelations(first: 50) { nodes { type issue { identifier state { type } } } } }
    pageInfo { hasNextPage endCursor }
  }
}`

const LED_QUERY = `query TicketsLed {
  projects(first: 100, filter: { lead: { isMe: { eq: true } }, state: { nin: ["completed", "canceled"] } }) { nodes { id name targetDate } }
}`

const CREATE_MUTATION = `mutation TicketFile($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier } }
}`

const RELATE_MUTATION = `mutation TicketRelate($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) { success }
}`

const CLOSING_FIELDS = "identifier state { type } relations(first: 20) { nodes { type relatedIssue { identifier } } } comments(first: 50) { nodes { body createdAt } }"

const CLOSED_TYPES = ["completed", "canceled", "duplicate"]

const SQUASHED = /\b(?:squashed into|duplicate of)\s+([a-z][a-z0-9]*-\d+)/i

type Named = { readonly name: string }

type Blocker = { readonly type: string; readonly issue: { readonly identifier: string; readonly state: { readonly type: string } } }

type Node = {
  readonly identifier: string
  readonly title: string
  readonly state: Named
  readonly project: Named | null
  readonly inverseRelations: { readonly nodes: readonly Blocker[] }
}

const named = struct<Named>({ name: text })

const node = struct<Node>({
  identifier: text,
  title: text,
  state: named,
  project: nullable(named),
  inverseRelations: struct({
    nodes: list(struct<Blocker>({ type: text, issue: struct({ identifier: text, state: struct({ type: text }) }) })),
  }),
})

type Project = { readonly id: string; readonly name: string; readonly targetDate: string | null }

const project = struct<Project>({ id: text, name: text, targetDate: nullable(text) })

type Made = { readonly id: string; readonly identifier: string }

const made = struct<Made>({ id: text, identifier: text })

export type Row = {
  readonly identifier: string
  readonly title: string
  readonly state: string
  readonly project: string | null
  readonly blockedBy: readonly string[]
  readonly generation: number
}

export type Closing = { readonly kind: "done" } | { readonly kind: "canceled" } | { readonly kind: "duplicate"; readonly of: string } | { readonly kind: "gone" }

type Page = { readonly nodes: readonly unknown[]; readonly next: string | null }

const pageOf = (data: unknown, after: string | null): Page => {
  const issues = fieldsAt(data, "issues")
  const info = fieldsAt(issues, "pageInfo")
  const cursor = info?.endCursor
  const more = info?.hasNextPage === true && typeof cursor === "string" && cursor !== after
  return { nodes: nodesAt(issues), next: more ? cursor : null }
}

const rowOf = (one: Node, filings: readonly Filed[]): Row => ({
  identifier: one.identifier,
  title: one.title,
  state: one.state.name,
  project: one.project?.name ?? null,
  blockedBy: one.inverseRelations.nodes.filter((relation) => relation.type === "blocks" && !CLOSED_TYPES.includes(relation.issue.state.type)).map((relation) => relation.issue.identifier),
  generation: generationOf(filings, one.identifier),
})

const pagesOf = async (tend: Tend, team: string): Promise<Got<{ readonly nodes: readonly unknown[] }>> => {
  const walk = async (after: string | null, nodes: readonly unknown[]): Promise<Got<{ readonly nodes: readonly unknown[] }>> => {
    const data = await graphql(tend, ROWS_QUERY, { team, after })
    if (data.kind !== "value") return data
    const page = pageOf(data.value, after)
    const all = [...nodes, ...page.nodes]
    return page.next === null ? { kind: "value", value: { nodes: all } } : walk(page.next, all)
  }
  return walk(null, [])
}

const rows = async (tend: Tend, team: string): Promise<Answer> => {
  const pages = await pagesOf(tend, team)
  if (pages.kind !== "value") return pages
  const stored = await filingsIn(tend.store)
  if (stored.kind === "closed") return refused("gone", "the call ended before its rows were read")
  const read = eachOf(pages.value.nodes, node, "ticket")
  return doneAll({ rows: read.kept.map((one) => rowOf(one, stored.value)), warnings: [...read.warnings, ...stored.warnings] })
}

const led = async (tend: Tend): Promise<Answer> => {
  const data = await graphql(tend, LED_QUERY, {})
  if (data.kind !== "value") return data
  const read = eachOf(nodesAt(data.value, "projects"), project, "project")
  return doneAll({ projects: read.kept, warnings: read.warnings })
}

const create = async (tend: Tend, filed: Filed): Promise<Got<Made>> => {
  const data = await graphql(tend, CREATE_MUTATION, { input: { teamId: filed.team, title: filed.title, description: filed.description } })
  if (data.kind !== "value") return data
  const issue = eachOf([fieldsAt(data.value, "issueCreate", "issue")], made, "ticket").kept[0]
  return issue === undefined ? no("unreachable", "Linear answered, but made no ticket") : { kind: "value", value: issue }
}

const related = async (tend: Tend, ticket: Made, follows: string): Promise<string | null> => {
  const data = await graphql(tend, RELATE_MUTATION, { input: { issueId: ticket.id, relatedIssueId: follows, type: "related" } })
  if (data.kind === "value" && fieldsAt(data.value, "issueRelationCreate")?.success === true) return null
  const why = data.kind === "refused" ? data.refusal.why : "Linear made no relation"
  return `Filed ${ticket.identifier}, but it is not related to ${follows}: ${why}`
}

type Found = { readonly kind: "send"; readonly filed: Filed } | { readonly kind: "answer"; readonly answer: Answer }

const file = async (tend: Tend, filing: Filing): Promise<Answer> => {
  const now = tend.world.clock.now()
  const found = await changeFilings<Found>(tend.store, (filings) => {
    const same = filings.find((one) => one.key === filing.key)
    if (same !== undefined && same.ticket !== null) return { filings, value: { kind: "answer", answer: doneAll({ ticket: same.ticket, already: true, warnings: [] }) } }
    if (same !== undefined && same.sending !== null && now - same.sending < TOOL_DEADLINE_MS) {
      return { filings, value: { kind: "answer", answer: queued(`the filing of ${filing.key} already under way`, "authored") } }
    }
    const others = filings.filter((one) => one.key !== filing.key)
    const filed = filedOf(filing, others)
    return { filings: [...others, { ...filed, sending: now }], value: { kind: "send", filed } }
  })
  if (found.kind === "closed") return refused("gone", "the call ended before the filing was kept")
  if (found.value.kind === "answer") return withWarnings(found.value.answer, found.warnings)
  const filed = found.value.filed
  const sent = await create(tend, filed)
  const ticket = sent.kind === "value" ? sent.value.identifier : null
  await changeFilings(tend.store, (filings) => ({
    filings: filings.map((one) => (one.key === filed.key ? { ...one, ticket, sending: null } : one)),
    value: null,
  }))
  if (sent.kind !== "value") return sent
  const relation = filed.follows === null ? null : await related(tend, sent.value, filed.follows)
  return doneAll({ ticket: sent.value.identifier, already: false, warnings: [...found.warnings, ...(relation === null ? [] : [relation])] })
}

const withWarnings = (answer: Answer, warnings: readonly string[]): Answer =>
  answer.kind === "done" && warnings.length > 0 ? { kind: "done", done: { ...answer.done, warnings: [...warnings] } } : answer

const squashedInto = (body: string): string | null => SQUASHED.exec(body)?.[1]?.toUpperCase() ?? null

type Comment = { readonly body: string; readonly createdAt: string }

const comment = struct<Comment>({ body: text, createdAt: text })

const closingOf = (issue: unknown): Closing | null => {
  const type = fieldsAt(issue, "state")?.type
  if (type === "completed") return { kind: "done" }
  if (type === "canceled") return { kind: "canceled" }
  if (type !== "duplicate") return null
  const relation = nodesAt(issue, "relations")
    .map((one) => fieldsAt(one))
    .find((one) => one?.type === "duplicate" && typeof fieldsAt(one, "relatedIssue")?.identifier === "string")
  const byRelation = fieldsAt(relation, "relatedIssue")?.identifier
  if (typeof byRelation === "string") return { kind: "duplicate", of: byRelation }
  const latestFirst = [...eachOf(nodesAt(issue, "comments"), comment, "comment").kept].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const bySquash = latestFirst.map((one) => squashedInto(one.body)).find((of) => of !== null) ?? null
  return bySquash === null ? { kind: "canceled" } : { kind: "duplicate", of: bySquash }
}

const closed = async (tend: Tend, tickets: readonly string[]): Promise<Answer> => {
  if (tickets.length === 0) return doneAll({ closed: [], warnings: [] })
  const alias = (at: number): string => `t${at}`
  const declared = tickets.map((_, at) => `$${alias(at)}: String!`).join(", ")
  const fields = tickets.map((_, at) => `${alias(at)}: issue(id: $${alias(at)}) { ${CLOSING_FIELDS} }`).join(" ")
  const variables: { [name: string]: Json } = Object.fromEntries(tickets.map((ticket, at) => [alias(at), ticket]))
  const whole = await answered(tend, `query TicketsClosed(${declared}) { ${fields} }`, variables)
  if (whole.kind !== "value") return whole
  const { data, errors } = whole.value
  const unplaced = errors.find((error) => error.at === null)
  if (unplaced !== undefined) return refused("invalid", `Linear refused the request: ${unplaced.message}`)
  const read = tickets.map((ticket, at) => {
    const name = alias(at)
    const missing = data[name] === null || (data[name] === undefined && errors.some((error) => error.at === name))
    if (missing) return { ticket, closing: { kind: "gone" } as Closing, warning: null }
    if (data[name] === undefined) return { ticket, closing: null, warning: `Linear did not answer for ${ticket}, so how it closed was not read` }
    return { ticket, closing: closingOf(data[name]), warning: null }
  })
  return doneAll({
    closed: read.flatMap((one) => (one.closing === null ? [] : [{ ticket: one.ticket, closing: one.closing }])),
    warnings: read.flatMap((one) => (one.warning === null ? [] : [one.warning])),
  })
}

export default defineToolkit({
  id: "tickets",
  name: "Tickets",
  needs: "Needs the Linear API key, asked with secrets.ask.",
  settings: [],
  secrets: [{ id: TOKEN, label: "Linear API key" }],
  tools: {
    comment: postComment,
    move,
    rows: {
      says: "A Linear team's open tickets as plan rows: identifier, title, state, project, the open tickets that block it, and how many follow-ups deep Tend filed it.",
      input: { team: { type: "string", description: "The Linear team's key, such as GAR." } },
      onlyReads: true,
      call: (tend, input) => rows(tend, input.team),
    },
    led: {
      says: "The open Linear projects the person whose API key this is leads.",
      input: {},
      onlyReads: true,
      call: (tend) => led(tend),
    },
    file: {
      says: "Files a flake or follow-up ticket in Linear; filing the same key again answers the ticket already filed.",
      input: {
        key: { type: "string", description: "What the ticket is about, such as flake:garden/app#41:unit; the same key files once." },
        kind: { type: "string", enum: ["flake", "followUp"] },
        team: { type: "string", description: "The Linear team's id." },
        title: "string",
        description: "string",
        follows: { type: "string", optional: true, description: "For a follow-up, the ticket it follows from, such as GAR-12." },
      },
      onlyReads: false,
      call: (tend, input) => file(tend, { key: input.key, kind: input.kind, team: input.team, title: input.title, description: input.description, follows: input.follows ?? null }),
    },
    closed: {
      says: "Of the tickets named, those no longer open, each with how it closed: done, canceled, gone, or a duplicate of the ticket it went into.",
      input: { tickets: { type: "array", items: "string", description: "Ticket identifiers, such as GAR-12." } },
      onlyReads: true,
      call: (tend, input) => closed(tend, input.tickets),
    },
  },
  listens: [],
  words: { ticket: { pattern: TICKET_WORD, read: ticketWord, detail: ticketDetail } },
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
