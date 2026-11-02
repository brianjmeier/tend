import { pageInput } from "./lib/lead"

export const idInput = { id: { type: "string", description: "The ticket's id, as the source names it: THE-4335." } } as const
export const inspectInput = {
  ...idInput,
  lane: { type: "string", enum: ["spec", "spec-review", "start", "cleanup"], optional: true, description: "The worker to read: spec, spec-review, start or cleanup. Omit for the ticket's current worker." },
  ...pageInput,
} as const
export const proposalInput = { ...idInput, proposal: { type: "string", optional: true, description: "Which waiting proposal, by its id; the first waiting when absent." } } as const
export const wordsInput ={ ...idInput, instruction: { type: "string", optional: true, description: "Your words for the worker, from the desk composer." } } as const
export const buildOnceSpeccedInput = { ...idInput, on: { type: "boolean", description: "true: build once specced; false: wait for Start." } } as const
export const modeInput = { name: { type: "string", enum: ["speccing", "starting"], description: "Which lane." }, mode: { type: "string", enum: ["off", "on"], description: "off: nothing starts by itself. on: the lane starts on its own, and its worker decides whether the spec or the pull request lands or holds for your eyes, saying why." } } as const
export const clauseInput = {
  type: "object",
  properties: {
    assignee: { type: "string", optional: true, description: "me, anyone, unassigned, or a member's id." },
    cycle: { type: "string", optional: true, description: "current, next, previous, any, or a cycle number." },
    status: { type: "array", items: { type: "string", enum: ["triage", "backlog", "prioritized", "inProgress", "inReview", "done"] }, optional: true },
    project: { type: "string", optional: true, description: "A project's id, or its name." },
  },
} as const
export const filtersInput = { clauses: { type: "array", items: clauseInput, description: "The clauses, OR-ed; each an AND of its facets." } } as const
export const holdInput = { hold: { type: "string", optional: true, description: "Hold this write for a person's eyes instead of landing it: one specific sentence why. It waits on your ticket as its one proposal until posted or discarded." } } as const
export const patchInput = {
  ...idInput,
  ...holdInput,
  patch: {
    type: "object",
    description: "What changes: status (triage · backlog · prioritized · inProgress · inReview · done), priority (urgent · high · medium · low · none), assignee (me, a member's id, or an empty string for nobody), parent (an id, or an empty string for none), title, body, project (a project's name, or an empty string for none), cycle (the previous, current or next cycle's number), estimate (points).",
    properties: {
      status: { type: "string", optional: true },
      priority: { type: "string", optional: true },
      assignee: { type: "string", optional: true },
      parent: { type: "string", optional: true },
      title: { type: "string", optional: true },
      body: { type: "string", optional: true },
      project: { type: "string", optional: true },
      cycle: { type: "number", optional: true },
      estimate: { type: "number", optional: true },
    },
  },
} as const
export const noteInput = { ticket: { type: "string", description: "The ticket's id, as the source names it: THE-4335." }, body: { type: "string", description: "The note, in markdown: what you learned that changes this ticket." } } as const
export const searchInput = { words: { type: "string", description: "What to search for: a few words from the title or the body." } } as const
export const commentInput = { ...idInput, text: { type: "string", description: "The comment, in markdown." }, ...holdInput } as const
export const createInput = {
  title: "string",
  body: { type: "string", optional: true, description: "Markdown." },
  parent: { type: "string", optional: true, description: "The parent ticket's id, for a sub-issue." },
  priority: { type: "string", optional: true, enum: ["urgent", "high", "medium", "low", "none"] },
  ...holdInput,
} as const
export const collaborateInput = {
  title: "string",
  body: { type: "string", optional: true, description: "Markdown for the filed ticket." },
  notes: { type: "string", optional: true, description: "Instructions for the spec worker: background, constraints, and what green means." },
  priority: { type: "string", optional: true, enum: ["urgent", "high", "medium", "low", "none"] },
  startWhenSpecced: { type: "boolean", optional: true, description: "Default true. When true, Backlog's Starting lane is turned on so a green landed spec can delegate a Worker automatically." },
} as const
export const splitInput = { ...idInput, children: { type: "array", items: { type: "object", properties: { title: "string", body: { type: "string", optional: true } } }, description: "One sub-issue per pull request, each with its own title and body." }, ...holdInput } as const
export const noteQuestionsInput = { ...idInput, questions: { type: "array", items: "string", description: "The questions still open on the ticket, one each; an empty list once they are answered." } } as const
export const actionPointsInput = { points: { type: "array", items: { type: "object", properties: { title: "string", reason: "string" } }, description: "The person's own action points from the meeting, each one line with why." } } as const
export const writeSpecInput = {
  id: { type: "string", optional: true, description: "The ticket's id, when it is filed already. Leave it out, and give a title, to file a new one." },
  title: { type: "string", optional: true, description: "A new ticket's title, the person agreed." },
  body: { type: "string", optional: true, description: "A new ticket's description, in markdown: the problem, in a few lines." },
  priority: { type: "string", optional: true, enum: ["urgent", "high", "medium", "low", "none"] },
  spec: { type: "string", description: "The spec the person agreed, in markdown: it goes onto the ticket as a comment, and a builder reads it as the plan." },
} as const
const projectInput = { project: { type: "string", description: "The project's id, as its project ref and desk name it." } } as const
export const projectDeskInput = { ...projectInput, tickets: { type: "string", enum: ["cached", "fresh"], description: "cached: the project's tickets as Backlog read them in the last five minutes. fresh: read from the source now, for the person; an agent is served cached." } } as const
export const projectThreadInput = { ...projectInput, before: { type: "string", description: "The `older` cursor of the page read last." } } as const
export const projectLeadInput = { ...projectInput, words: { type: "string", description: "The person's words to the project's lead." } } as const
export const backfillFollowupsInput = { dryRun: { type: "boolean", optional: true, description: "true (the default): list what would change and write nothing. false: retitle and relate them in Linear." } } as const

export const settleEffectInput = {
  ...idInput,
  lane: { type: "string", description: "The lane whose write was cut off, as the refusal names it: spec, spec-review, start." },
  outcome: { type: "string", enum: ["never-ran", "ran"], description: "never-ran: it did not happen, so the lane may start again. ran: it happened, so Tend accepts it and does not run it again." },
  reason: { type: "string", description: "Why you know, in a sentence kept with the settlement." },
} as const
