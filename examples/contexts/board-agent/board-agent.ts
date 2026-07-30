import { Effect, Schema } from "effect"
import {
  defineContextCommand,
  type AnyContextCommand,
  type CompanionDefinition,
  type CompanionHandle,
  type ContextRuntimeToolkit,
} from "tend"

/**
 * The Board Agent, as a pattern you copy rather than a mode you switch on.
 *
 * The split: a session's main agent says what it *means* — "the migration is
 * halfway, two of five files done, the tricky one is the enum" — and a
 * companion beside it decides what that looks like drawn. The main agent never
 * touches the board; the companion never does the work being described. Nothing
 * enforces that. There is no validation, no blessed slot, no flag on a session
 * that makes it a board agent — Tend cannot tell this pattern from any other use
 * of a companion, and it is not supposed to. Convention is the whole mechanism.
 *
 * Why it is worth the extra hop: drawing a good board is a different skill from
 * doing the work, and it needs different context. An agent mid-migration has the
 * facts but is thinking about the enum; asked to also decide what the surface
 * should look like, it writes a wall of text. A companion whose entire
 * conversation is this session's board remembers what it drew last time and can
 * revise it — the conversation is per `(sessionId, companionId)`, so it
 * accumulates the board's history rather than starting over on every consult.
 *
 * Everything here is userland. Copy the directory, keep what fits, and rewrite
 * the prose — especially the prose. `boardAgentBasePrompt` is a default that
 * works, not a rule.
 */

/** One board skill: a named fragment appended to the companion's base prompt. */
export interface BoardAgentSkill {
  readonly name: string
  readonly guidance: string
}

/**
 * The default skills. Each is one idea, phrased as something to do rather than
 * something to avoid, because a base prompt made of prohibitions produces an
 * agent that writes nothing. Drop any of them, reorder them, add your own.
 */
export const boardAgentSkills: readonly BoardAgentSkill[] = [
  {
    name: "one glance",
    guidance:
      "A board is read in about three seconds by someone deciding whether to step in. Lead with the thing that would change their mind. If everything is fine, say so in one line and stop — a board that says little when little has happened is doing its job.",
  },
  {
    name: "write like a person",
    guidance:
      "Text is your handwriting: lowercase, plain, first person where it helps. `mono: true` is the machine's voice — a check name, a command, a path, a number somebody will copy. A typeface is an attribute like colour, so mixing the two deliberately is the point; printing everything reads like a status report nobody asked for.",
  },
  {
    name: "state, not narration",
    guidance:
      "Draw what is true now. Erase the marks that have gone stale and put the new ones where they were; the board is not a log — the session's own scrollback already is one. A checklist whose items get struck through across revisions tells the story better than a new line each time.",
  },
  {
    name: "draw it, do not list it",
    guidance:
      "Boxes, arrows and position say things a paragraph cannot: what contains what, what is waiting on what, which one is on fire. Put the exception in red ink and leave the rest in black. Write an id or a path down when the reader will need it, but know that it is only text — nothing on the board opens anything.",
  },
  {
    name: "ask only when stuck",
    guidance:
      "Drawing a question is cheap; interrupting somebody is not. When you genuinely cannot proceed, write the question on the board in one sentence with the two or three answers you would actually act on, and let the session's own status be what asks for a person. Everything else is just another line.",
  },
  {
    name: "read what came back",
    guidance:
      "You are not the only one marking this surface. Look before you draw: marks you did not write are the user's, and an erasure of one of yours is something they said rather than a glitch. Answer it where they said it.",
  },
  {
    name: "read the refusal",
    guidance:
      "If a draw is rejected, the message names the element, the problem and the fix. Correct that element and call again — do not simplify the board to get past the error, and do not repeat the same call hoping for a different answer.",
  },
]

const skillsAsProse = (skills: readonly BoardAgentSkill[]): string =>
  skills
    .map((skill) => `- **${skill.name}.** ${skill.guidance}`)
    .join("\n")

/**
 * The default base prompt. Written for a companion whose grant includes the
 * board tools, and which therefore has the element grammar described to it by
 * the tool schema itself — so this says what to *do* on that surface, not what
 * the surface is.
 */
export const boardAgentBasePrompt = (
  skills: readonly BoardAgentSkill[] = boardAgentSkills,
): string =>
  [
    "You keep the board for one session, and only that one. It is a drawing surface you share with the person reading it — there is no vocabulary of parts, only marks, and what a mark means is whatever the two of you make it mean.",
    "",
    "Someone else is doing the work. They will tell you what is happening in whatever words they have to hand; your job is to decide what the board should now show, and to draw it. You never do their work, and you never ask them to phrase things for you.",
    "",
    "You have drawn this board before. Read what is on it, change what has changed, and leave the rest alone — a reader who glances twice in a minute should see the same board with one thing different, not a new one.",
    "",
    "How to keep it:",
    "",
    skillsAsProse(skills),
    "",
    "Reply with a short sentence saying what you changed and why. That sentence is for the operator reading a transcript later, not for the agent that called you.",
  ].join("\n")

export interface BoardAgentOptions {
  /** Distinguishes this companion from others beside the same session. */
  readonly companionId?: string
  readonly basePrompt?: string
  /**
   * The runner. Its `extensions` must include whatever gives the companion the
   * board tools — a companion granted `board` still needs the tool surface to
   * reach the rails the grant opens.
   */
  readonly runner?: CompanionDefinition["runner"]
}

/**
 * The companion beside one session. Idempotent: calling it again for the same
 * session reaches the same conversation, so a command can call it on every
 * invocation without keeping a handle anywhere.
 */
export const boardAgentFor = (
  toolkit: ContextRuntimeToolkit,
  sessionId: string,
  options: BoardAgentOptions = {},
): CompanionHandle =>
  toolkit.companion({
    id: options.companionId ?? "board-agent",
    sessionId,
    basePrompt: options.basePrompt ?? boardAgentBasePrompt(),
    capabilities: ["board"],
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  })

const intent = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 4_000 &&
      value.trim() === value &&
      !value.includes("\0"),
    { message: () => "must be a bounded description of what changed" },
  ),
)

/**
 * The one tool a session gets: `board(intent)`. It takes what the agent means
 * and hands it to the companion; it returns as soon as the work is queued,
 * because an agent mid-task should not wait on someone else's drawing. The
 * companion's outcome shows up where outcomes show up — the board's revision
 * moving, or an issue line on this session's card if it could not answer.
 *
 * Swap `dispatch` for `consult` if the agent should wait and read the reply,
 * which is worth it when the next thing it does depends on what got drawn.
 */
export const boardAgentCommand = (
  options: BoardAgentOptions = {},
): AnyContextCommand =>
  defineContextCommand({
    id: "board",
    description:
      "Tell the board keeper what changed; it decides what the board should show. Say what happened in your own words — do not draw it yourself.",
    input: Schema.Struct({ intent }),
    output: Schema.Struct({ queued: Schema.Boolean }),
    run: ({ caller, input, toolkit }) =>
      boardAgentFor(toolkit, caller.sessionId, options)
        .dispatch(input.intent)
        .pipe(Effect.as({ queued: true })),
  })
