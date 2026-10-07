
import type { Item } from "./lib/published-items"
import { SCOPE_KINDS } from "./north"
import { TONIGHT_KINDS } from "./night"
import { SNOOZES } from "./presentation"
import { TIDY_KINDS } from "./lib/tidy-requests"

export const doubleBriefInput = {
  workerId: { type: "string", description: "The one session you are working with." },
} as const

export const doubleDecisionInput = {
  claimId: { type: "string", description: "The stable claim id from Day's message." },
  workerId: { type: "string", description: "The one session this record is about." },
  outcome: { type: "string", enum: ["answered", "held", "declined", "nothing needed", "provisional", "folded", "not needed"], description: "held: a question left open. provisional: a choice taken under uncertainty. folded or not needed: a suggested ticket done in this pull request, or not wanted." },
  question: { type: "string", description: "The question or choice as understood; empty only when nothing was needed." },
  options: { type: "array", items: "string", description: "The options weighed." },
  answer: { type: "string", description: "For answered or provisional: what was given or chosen. Empty otherwise." },
  reason: { type: "string", description: "Why, from the goal and the evidence. Required for provisional, folded and not needed." },
  undo: { type: "string", description: "How to undo it; for provisional, how to revisit it." },
  reading: { type: "string", optional: true, description: "Your account of the transcript pages and ask evidence you read." },
  reach: { type: "string", enum: ["local", "shared", "product", "architecture"] },
  performedOperation: { type: "string", optional: true, description: "For an answer, the exact action that carried it." },
  performedInputJson: { type: "string", optional: true, description: "For an answer, the exact JSON input sent to that action." },
  proposedDefault: { type: "string", optional: true, description: "For a small, contained held question: the exact reply you would give." },
  inputRevision: { type: "number", optional: true, description: "The session's inputRevision read from its transcript alongside this question." },
} as const

export const standDoubleInput = {
  claimId: { type: "string", optional: true, description: "One answered Catch up row; omit to stand all verified answers in the current window." },
} as const

export const createGoalInput = {
  line: { type: "string", description: "The Goal's name, one line. Its id and revision history are independent of any repository or block." },
  repository: { type: "string", optional: true, description: "An optional repository Workers manages; several Goals may use the same one." },
} as const

export const reviseGoalInput = {
  id: { type: "string", description: "The Goal's independent id." },
  line: { type: "string", description: "The Goal's revised name, one line." },
} as const

export const attachGoalInput = {
  id: { type: "string", description: "The Day block to attach a Goal to or detach from." },
  goalId: { type: "string", optional: true, description: "A standing Goal's id; omitted to leave the block with no Goal." },
} as const

const proposeGoalInput = {
  kind: { type: "string", enum: ["new", "existing"], description: "Suggest a new Goal or a revision/attachment of an existing one." },
  line: { type: "string", optional: true, description: "One proposed Goal line; required for a new Goal, optional for attaching an existing Goal." },
  goalId: { type: "string", optional: true, description: "The existing Goal's id when kind is existing." },
  repository: { type: "string", optional: true, description: "An optional repository suggestion for a new Goal." },
  ticket: { type: "string", optional: true, description: "An optional ticket title Brian may file after approving." },
} as const

export const approveGoalInput = {
  id: { type: "string", description: "The durable Goal suggestion to review." },
  targetKind: { type: "string", enum: ["new", "existing"], description: "Create a new Goal or use a chosen existing Goal." },
  goalId: { type: "string", optional: true, description: "The chosen existing Goal's id." },
  expectedRevision: { type: "number", optional: true, description: "The revision of the chosen existing Goal shown during review." },
  attachToBlock: { type: "boolean", description: "Whether to attach the source block to the chosen Goal." },
  line: { type: "string", optional: true, description: "Brian's edited Goal line, if any." },
  repository: { type: "string", optional: true, description: "A managed repository for a new Goal, if any." },
} as const

export const agreeNorthInput = {
  scope: {
    type: "object",
    description: "The scope the north answers for.",
    properties: { kind: { type: "string", enum: SCOPE_KINDS }, id: "string", name: "string" },
  },
  line: { type: "string", description: "The north: one line." },
  steer: { type: "array", items: "string", optional: true, description: "The sessions to tell of the change; usually none." },
} as const

export const proposeNorthInput = {
  scope: {
    type: "object",
    description: "The scope the north answers for: your block's project, or — for a block that is a line of text — the scope you ask Brian to agree.",
    properties: { kind: { type: "string", enum: SCOPE_KINDS }, id: "string", name: "string" },
  },
  line: { type: "string", description: "The north you propose: one line saying what the work is for." },
  ticket: { type: "string", optional: true, description: "The title of a ticket you suggest creating for it, one line; Brian files it or not." },
} as const

export const proposalInput = {
  id: { type: "string", description: "The proposal pressed on." },
} as const

export const agreeProposalInput = {
  ...proposalInput,
  line: { type: "string", optional: true, description: "Brian's words, when he edited the proposed line before agreeing it." },
} as const

const ITEM_KINDS: readonly Item["kind"][] = ["ticket", "project"]

export const cutInput = {
  start: { type: "number", description: "Where the block starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it ends: an instant after the start." },
  name: { type: "string", description: "The words typed in the name field, one line." },
  purpose: { type: "string", enum: ["afk"], optional: true, description: "Plan a named AFK event at these fixed hours. Live AFK still ends only on Back." },
  item: {
    type: "object",
    optional: true,
    description: "The item picked from the matches under the name, by its kind and id as it was published; without one, the words are a line of text.",
    properties: { kind: { type: "string", enum: ITEM_KINDS }, id: "string" },
  },
} as const

export const rowInput = {
  id: { type: "string", description: "The block in the day, or the row in Later, pressed on." },
} as const

export const attachInput = {
  id: { type: "string", description: "The block, or the row of Later, that resolves no repository." },
  repository: { type: "string", description: "The repository its worker starts in, by the name Workers manages it under." },
} as const

export const arrangeInput = {
  id: { type: "string", description: "The block carried." },
  start: { type: "number", description: "Where it now starts: an instant, milliseconds since the epoch." },
  end: { type: "number", description: "Where it now ends: an instant after the start." },
} as const

export const logDayInput = {
  day: { type: "string", description: "The planning day of the log to draw, YYYY-MM-DD in Day's zone; today's, or a later one, draws today." },
} as const

export const afkInput = {
  name: { type: "string", optional: true, description: "An optional name for this open AFK period, such as Huddle with Jake. It has no planned end; Back closes it." },
  id: { type: "string", optional: true, description: "A planned AFK block to start. Its planned span remains fixed while actual AFK runs until Back." },
} as const

export const selectCalendarsInput = {
  calendarIds: { type: "array", items: "string", description: "The calendars Day may watch for meeting starts; an empty list watches none." },
} as const
export const listCalendarsInput = {}
export const completeCalendarAuthorizationInput = {
  redirect: { type: "string", optional: true, description: "The complete transient browser redirect for a paste-based consent flow." },
  attempt: { type: "string", optional: true, description: "The opaque transient attempt returned by poll-based consent." },
} as const

export const skipMeetingInput = {
  key: { type: "string", description: "The UID and original-start key of the meeting to skip." },
} as const

export const takeOverMeetingInput = {
  key: { type: "string", optional: true, description: "The selected meeting's occurrence key; omitted for the currently open prompt." },
} as const

export const reportRunInput = { id: { type: "string", description: "A stable id for this press, reused if its response is retried." } } as const
export const reportDraftInput = { id: { type: "string", description: "The durable report draft to open." } } as const
export const reportEditInput = {
  id: { type: "string", description: "The durable report draft to edit." },
  expectedRevision: { type: "number", description: "The report revision shown when editing began; Day refuses a stale save." },
  recap: { type: "string", description: "The edited plain-language recap." },
  changes: { type: "array", description: "The edited Backlog proposals; nothing applies until a later explicit Backlog action.", items: {
    type: "object", properties: {
      id: "string", kind: { type: "string", enum: ["status", "close", "estimate", "comment"] as const },
      itemId: "string", reason: "string", value: { type: "string", optional: true }, body: { type: "string", optional: true },
    },
  } },
} as const
export const reportApplyInput = { id: { type: "string", description: "The saved report draft to apply." }, expectedRevision: { type: "number", description: "The saved report revision shown when Apply was pressed." } } as const

export const rememberInput = {
  text: { type: "string", description: "Your whole memory, as markdown, at most 64 KiB. It replaces what was there: recall first, keep what will matter tomorrow." },
} as const

export const readReportInput = {
  fresh: { type: "boolean", optional: true, description: "Run a new sweep of every worker first — it takes minutes; otherwise read the latest report Day already has." },
} as const

const ITEM_INPUT = {
  type: "object",
  optional: true,
  description: "A published Backlog item to name it by, by its kind and id as read gives them; without one, the title is a line of text.",
  properties: { kind: { type: "string", enum: ITEM_KINDS }, id: "string" },
} as const

export const proposedBlockFields = {
  title: { type: "string", description: "The block's name, one line." },
  start: { type: "number", description: "Where it starts: an instant inside today, milliseconds since the epoch, as read prints them." },
  end: { type: "number", description: "Where it ends: an instant after the start, inside today." },
  later: { type: "string", optional: true, description: "The Later row it plans into today, by the id read gives; taking it moves that row." },
  item: ITEM_INPUT,
  goalId: { type: "string", optional: true, description: "A standing Goal's id the block serves." },
  reason: { type: "string", description: "Why, in one line Brian reads beside the proposal." },
} as const

export const proposeLaterInput = {
  title: { type: "string", description: "What goes on Brian's radar, one line." },
  item: ITEM_INPUT,
  goalId: { type: "string", optional: true, description: "A standing Goal's id it serves." },
  reason: { type: "string", description: "Why, in one line." },
} as const

export const proposeCutInput = {
  blocks: { type: "array", description: "The blocks you would put in today, in order; this cut replaces your earlier one Brian has not taken.", items: {
    type: "object", properties: {
      title: "string", start: "number", end: "number",
      later: { type: "string", optional: true }, item: ITEM_INPUT, goalId: { type: "string", optional: true }, reason: "string",
    },
  } },
} as const

export const proposeTidyInput = {
  proposals: { type: "array", description: "What you propose, in order: file a worker in a folder, make a folder or rename one — Workers does these at once — or start a worker fresh, archive it or delete its clone, which Brian confirms on Workers' page.", items: {
    type: "object", properties: {
      kind: { type: "string", enum: TIDY_KINDS },
      workerId: { type: "string", optional: true, description: "fresh, archive, delete and file: the worker's session id, as workers gives it." },
      folder: { type: "string", optional: true, description: "file and renameFolder: the folder, by the name Brian sees on Workers' page." },
      name: { type: "string", optional: true, description: "newFolder: the new folder's name; renameFolder: its new name." },
      reason: { type: "string", description: "Why, in one line Brian reads beside it." },
    },
  } },
} as const

export const fileAndSpecInput = {
  title: { type: "string", description: "The ticket's title, one line." },
  notes: { type: "string", optional: true, description: "What you and Brian already know, to seed Backlog's spec conversation." },
  repository: { type: "string", optional: true, description: "The repository the spec reads, by the name Workers manages it under; Backlog's own when absent." },
  reason: { type: "string", description: "Why, in one line Brian reads beside the proposal." },
} as const

export const proposeLandInput = {
  pr: { type: "number", description: "The pull request's number, as read lists it under Pull requests." },
  start: { type: "number", description: "Where the block starts: an instant inside today, milliseconds since the epoch." },
  end: { type: "number", description: "Where it ends: an instant after the start, inside today." },
  reason: { type: "string", description: "Why, in one line Brian reads beside the proposal." },
} as const

export const tonightInput = {
  id: { type: "string", description: "The block in the day or the row in Later pressed on; on the list, its key or that id." },
} as const

export const proposeTonightInput = {
  ref: {
    type: "object",
    description: "What runs tonight: a block, a Later row or a Backlog item, by its kind and id as read gives them.",
    properties: { kind: { type: "string", enum: TONIGHT_KINDS }, id: "string" },
  },
  note: { type: "string", optional: true, description: "The brief its worker gets, quoted as data: needed when its name is only a line of text; on a thing already listed, it replaces the brief it was listed with." },
  reason: { type: "string", description: "Why tonight, in one line Brian reads beside the proposal." },
  anyway: { type: "string", optional: true, description: "To run it over what Backlog says holds it back — blocked, not yet specced — your one-line why; also runs a thing Brian already listed anyway. Never over a gate or a missing repository." },
  program: { type: "string", optional: true, description: "The program its worker starts on, as Workers offers it: claude-code, pi. Absent, Workers' default program." },
  model: { type: "string", optional: true, description: "The model its worker starts on, by the exact value that program's catalogue names: fable, opus, litellm/openai/us/gpt-6.1-sol. Needs program." },
  thinkingLevel: { type: "string", optional: true, description: "The thinking level its worker starts at, as that program names it: low, medium, high, xhigh. Needs program." },
} as const

export const proposeRepositoryInput = {
  id: { type: "string", description: "The block in the day or the row in Later, by its id as read gives it." },
  repository: { type: "string", description: "A repository Workers manages, by the name read lists." },
  reason: { type: "string", description: "Why this repository, in one line Brian reads beside the proposal." },
} as const

export const proposeUnblockInput = {
  key: { type: "string", description: "The ticket Backlog publishes blocked, by its key." },
  blockedBy: { type: "string", description: "The ticket blocking it that Backlog is to take away, by its key." },
  reason: { type: "string", description: "Why the blocker can go, in one line Brian reads beside the proposal." },
} as const

export const removeBlockerInput = {
  id: { type: "string", description: "The ticket Backlog publishes blocked, by its key." },
  blockedBy: { type: "string", description: "The ticket blocking it that Backlog is to take away, by its key." },
} as const

export const seeNeedsInput = {
  ids: { type: "array", items: "string", description: "The Needs you rows Brian pressed or opened, by their ids." },
} as const

export const needInput = {
  id: { type: "string", description: "The Needs you row, by its id." },
} as const

export const meetingInput = {
  id: { type: "string", description: "The meeting, by the id its Needs you row carries." },
} as const

export const askFirstMeetingInput = {
  id: { type: "string", description: "The recurring meeting, by the series Day's settings list it under." },
} as const

export const noteFrictionInput = {
  station: { type: "string", optional: true, description: "The station whose flow it was, by its id: day, workers, prs, backlog… Day's own when absent." },
  flow: { type: "string", description: "The flow: Night, Tidy, a double's answer, a meeting transcript, the morning plan, Land…" },
  step: { type: "string", optional: true, description: "The step inside the flow where it happened, when there is one." },
  what: { type: "string", description: "What was awkward or went wrong: a step that took several tries, a confusing tool result, a flow that did not fit what was wanted, a workaround you had to invent." },
  why: { type: "string", description: "Why you judge it friction, in your words." },
  evidence: { type: "array", items: "string", optional: true, description: "The refs of Day's facts that bear on it, as frictionFacts lists them; only the ones you judge relevant." },
} as const

export const proposeRetrospectiveInput = {
  station: { type: "string", description: "The station the retrospective is on, by its id: Day's own, or another station whose flow you watched." },
  records: { type: "array", items: "string", description: "The friction records it looks at, by their ids, each about that station." },
  why: { type: "string", description: "Why this friction warrants a retrospective now, in a sentence Brian reads on the row." },
} as const

export const retrospectiveInput = {
  id: { type: "string", description: "The proposed retrospective, by the id its Needs you row carries." },
} as const

export const snoozeInput = {
  ...needInput,
  until: { type: "string", enum: SNOOZES, description: "hour: back in an hour; morning: back tomorrow at 08:00." },
} as const

export const talkInput = {
  text: { type: "string", description: "The words the assistant's composer opens holding; nothing is sent." },
} as const

export const talkToDoubleInput = {
  claimId: { type: "string", description: "The Catch up or held row's claim Brian talks to its double about." },
} as const

export const undoInput = {
  claimId: { type: "string", description: "The claim you were re-granted for, from Day's message." },
  workerId: { type: "string", description: "The Worker that claim is about." },
  what: { type: "string", description: "What you undid or corrected, or that it stands as you and the person reviewing it agreed; one or two sentences." },
  reason: { type: "string", description: "Why." },
} as const

export const changeInput = {
  claimId: { type: "string", description: "The Catch up answer Brian changes through its worker." },
} as const

export const assistantGoalInput = {
  ...proposeGoalInput,
  reason: { type: "string", optional: true, description: "Day's assistant only: why, in one line Brian reads beside the proposal." },
} as const

export const proposeActionInput = {
  station: { type: "string", description: "The station that owns the action, by its id as actions lists it." },
  action: { type: "string", description: "The action, by its name as actions lists it." },
  input: { type: "string", optional: true, description: "The action's exact input, as one JSON object; leave out a confirmation field — confirming is Brian's, on Take." },
  reason: { type: "string", description: "Why, in one line Brian reads beside the proposal." },
} as const

export const allowAssistantInput = {
  operations: { type: "array", items: "string", description: "The actions, by their operations: actions.<station>.<action>; a group's switch names every one in it." },
  isAllowed: { type: "boolean", description: "True lets the assistant call it directly; false leaves it a proposal." },
} as const

export const undoStepInput = {
  confirmed: { type: "boolean", optional: true, description: "True once Brian confirmed an undo that asks first: one that takes back a retrospective's Take, stopping the Retrospective's run and archiving it." },
} as const
