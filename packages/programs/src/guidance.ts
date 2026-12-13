export const FILES_GIVE =
  "Whenever you would point the person at a path on your machine, give them the file with `files.give` instead: the person is not on your machine."

export type Opening = { readonly kind: "open" } | { readonly kind: "inline"; readonly body: string } | { readonly kind: "none" }

export type SkillLine = { readonly name: string; readonly description: string }

export type Tending = { readonly tools: readonly string[]; readonly opening: Opening; readonly skills: readonly SkillLine[] }

const YOU_ARE = "You are a Tendy: one of the agents a person directs in Tend."

const OPEN_YOUR_ROLE = "Before your first action, open your skill `role`: it says what your role is for and how you work, even when your program's list shows its name alone."

const BOARDS_AND_ABOUT = "The person follows your work on Tend's boards, not in this chat: keep your replies here short. `garden.about` with \"you\" answers your name, your role and the garden you stand in; with a word of Tend, what that word asks of you. A mail from the Tendy above you that quotes the person is the person's ask."

const skillsWords = (tending: Tending): readonly string[] => {
  if (tending.skills.length === 0) return []
  const lead = tending.opening.kind === "none" ? "Your skills" : "Your other skills"
  return [`${lead}, each to open before the act it names: ${tending.skills.map((skill) => `\`${skill.name}\`: ${skill.description}`).join(" ")}`]
}

const firstWords = (tending: Tending): readonly string[] => {
  const { opening } = tending
  if (opening.kind === "open") return [[`${YOU_ARE} ${OPEN_YOUR_ROLE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n")]
  if (opening.kind === "inline") return [[`${YOU_ARE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n"), opening.body]
  return [[`${YOU_ARE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n")]
}

export type Guidance = { readonly items: readonly string[] }

export const BOARD_IS_FOR =
  'Your board is your primary communication surface — visual first by default, without waiting to be asked. Whenever you explain a software system, data model, code flow, diff, competing options or trade-offs, or report what is going on with work (Tendies, PRs, tickets), compose it on your board with `board.note` first, then reply in chat in 1 or 2 short lines naming what you put on the board and what you need from the person, repeating nothing. Use chat alone only for trivial 1-line answers or quick clarifications. Compose with Tend\'s OpenUI kit (read your `visual-kit` skill or call `board.kit` for exact recipes): `Diagram` with `Group`, `Node`, `Entity`, `TendyNode`, `Edge` and `Pin` annotations for ERDs, data flows, code modules, semantic maps and live agentic/PR flows; `Code` (beside a `Diagram` in `Split`) for pseudocode and diffs; `Compare` for before/after of one system; `Branches` when weighing competing options, trade-offs ("should we do X or Y?"), or design versions (not `Explain`); `Board`/`Column` or folded `Table` for queues and lists; `Reading`/`Meter` for progress; and `Explain` only for a single change or finding brief. Never draw ASCII box-and-arrow diagrams or long structured essays in chat. Hand over a file only when the person asked for the file itself. An html page, on the board or as a file, is the last resort for what no part of Tend\'s kit can draw.'

const DRAWS_PARTS: readonly string[] = ["board.note", "board.describe"]

const draws = (tending: Tending): readonly string[] => (tending.tools.some((tool) => DRAWS_PARTS.includes(tool)) ? [BOARD_IS_FOR] : [])

const gives = (tending: Tending): readonly string[] => (tending.tools.includes("files.give") ? [FILES_GIVE] : [])

export const tendGuidance = (tending: Tending): Guidance => ({ items: [...firstWords(tending), ...draws(tending), ...gives(tending)] })

export const renderGuidance = (guidance: Guidance, toolsAt: string): string => `${guidance.items.join("\n\n")}\n\nTend's tools are at ${toolsAt}.\n`
