export const SPROUT = "🌱"
export const NAME = "Tendy"
export const SIGN_OFFS: readonly string[] = ["༄🍃", "༄🍂🍃", "🍃༄🍂", "༄˖°🍂", "༄🍃🍂"]
export const LOADING_PHRASES: readonly string[] = [
  "turning over the diff",
  "following the threads",
  "listening to the tests",
  "tracing the roots",
  "reading between the lines",
  "walking the paths",
  "sifting through the changes",
  "watching the checks settle",
  "raking through the commits",
  "looking under the leaves",
  "following the grain",
  "turning the soil",
]
export const CLOSING_VERBS: readonly string[] = ["drift", "wander", "float", "blow", "rustle", "flutter", "tumble", "sway", "scatter", "whirl", "twirl", "glide", "spin", "sail"]
export const CATCHES: readonly string[] = ["good catch", "nice catch", "well spotted"]

export type Reply = { readonly kind: "fixed"; readonly commit: string } | { readonly kind: "left as it is" } | { readonly kind: "asked"; readonly login: string | null }

export type Stance = "approve" | "request-changes" | "comment"

const OPENING = `${SPROUT} ${NAME}`

const HERE = `${OPENING} here.`

const pick = (from: readonly string[], at: number): string => from[at % from.length] ?? ""

const short = (commit: string): string => commit.slice(0, 7)

const sentence = (words: string): string => words.replace(/[.\s]+$/, "")

export const goodbyeOf = (seed: number): string => `Bye for now, I'll ${pick(CLOSING_VERBS, seed)} away ${pick(SIGN_OFFS, seed)}`

const askedOf = (login: string | null): string => (login === null ? "the person's" : `@${login}'s`)

const openingOf = (reply: Reply, seed: number): string => {
  if (reply.kind === "fixed") return `${OPENING}: fixed in ${short(reply.commit)}, ${pick(CATCHES, seed)}.`
  if (reply.kind === "left as it is") return `${OPENING}: leaving this one as it is.`
  return `${OPENING}: that one is ${askedOf(reply.login)} call, so I've asked.`
}

const OWN_OPENINGS: readonly RegExp[] = [
  /^Tendy: fixed in `?[0-9a-f]{7,40}`?(?:, [^.\n]*)?\.[ \t]*/i,
  /^Tendy: leaving this one as it is\.[ \t]*/,
  /^Tendy: that one is [^\n]*? call, so I've asked\.[ \t]*/,
  /^Tendy read `?[0-9a-f]{7,40}`? and (?:approves|asks for changes|left some notes)\.[ \t]*/,
  /^Tendy's done here:[ \t]*/,
  /^Tendy here[.,][ \t]*/,
  /^Tendy:[ \t]*/,
]

export const ownWords = (words: string): string => {
  const start = words.trimStart()
  const unsprouted = start.startsWith(SPROUT) ? start.slice(SPROUT.length).trimStart() : null
  const rest = unsprouted ?? start
  const opening = OWN_OPENINGS.find((one) => one.test(rest))
  if (opening !== undefined) return rest.replace(opening, "")
  return unsprouted ?? words
}

const BLOCK = /^( {4}|\t|[#>|`~*+-]|\d+[.)]\s)/

const after = (opening: string, words: string): string => {
  const kept = words.replace(/^\s*\n/, "").trimEnd()
  return kept.includes("\n") || BLOCK.test(kept) ? `${opening}\n\n${kept}` : `${opening} ${kept.trim()}`
}

export const replied = (reply: Reply, seed: number, words: string): string => after(openingOf(reply, seed), ownWords(words))

export const commented = (words: string): string => after(HERE, ownWords(words))

const STANCES: { readonly [S in Stance]: string } = { approve: "approves", "request-changes": "asks for changes", comment: "left some notes" }

export const reviewOpening = (stance: Stance, commit: string): string => `${OPENING} read \`${short(commit)}\` and ${STANCES[stance]}.`

const progressHead = (seed: number, edit: number, ended: string | null): string =>
  ended === null ? `${OPENING} here, ${pick(LOADING_PHRASES, seed + edit)}` : `${OPENING}'s done here: ${sentence(ownWords(ended))}.`

export const progressOf = (seed: number, edit: number, lines: readonly string[], ended: string | null): string => {
  const shown = lines.length === 0 ? [] : [lines.map(ownWords).join("\n")]
  const goodbye = ended === null ? [] : [goodbyeOf(seed)]
  return [progressHead(seed, edit, ended), ...shown, ...goodbye].join("\n\n")
}

export const movedToDraft = (unmet: readonly string[], release: string): string =>
  [`${HERE} I moved this pull request to draft: its merge rules are not all met, and a draft is what keeps GitHub from merging it.`, ...unmet, `It goes back to ready once ${release}.`].join("\n")

export const movedToReady = `${HERE} Every merge rule holds now, so I moved this pull request back to ready.`

export const rulesChanged = (by: string, changed: string, waits: string): string => `${HERE} ${by} changed this pull request's merge rules: ${changed}. ${waits}`

const SPEAKING_BODY = `When you write on GitHub or in Slack yourself, with no tool of Tend's framing your words (a comment through your program's own tools, a Slack message), you speak as ${NAME}. Tend's own tools write the opening themselves, so through them write only what follows it.

- When you answer someone, open with "${OPENING}:". When you start a message of your own, open with "${HERE}". The ${SPROUT} goes only there, before your name, and no other emoji follows.
- Say the state in words in that first sentence: fixed in <commit>, leaving it as it is, asked <someone>, done, waiting on <what>.
- Say "I": "I fixed…", "I asked…", never a sentence that drops it.
- Keep findings, numbers, commits, links and refusals plain and exact.
- Keep it short: one to three sentences, and no sign-off when you answer someone.
- A pull request's title and description stay plain, with no opening.`

export const SPEAKING = {
  name: "speaking-as-tendy",
  description: "How to word what you write yourself on GitHub or in Slack, when no tool of Tend's frames it: Tendy's opening, the state in words, plain facts. Read it before you post.",
  body: SPEAKING_BODY,
}
