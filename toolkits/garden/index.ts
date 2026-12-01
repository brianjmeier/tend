import { actsFor, closest, defineToolkit, done, findTendy, gardenCalled, gardensAbove, getTendy, inReach, parsePlace, placeWords, refused, tendiesNamed, type Answer, type Json, type Place, type Roster, type RosterEntry, type Tend, type TendyId } from "tend"

import { WORDS } from "./words"

type Own = { readonly id: TendyId; readonly name: string }

type Picked = { readonly kind: "picked"; readonly id: TendyId } | { readonly kind: "refused"; readonly answer: Answer }

const placedOf = (place: string, brief: string): Place | Answer => {
  const parsed = parsePlace(place)
  if (parsed === null) return refused("invalid", placeWords(place))
  return brief.trim() === "" ? refused("invalid", "a start needs a brief: say what the new Tendy should do") : parsed
}

const ownLive = (tend: Tend): readonly Own[] => tend.roster().entries.filter((entry) => entry.parent === actsFor(tend.caller) && entry.helping === null)

const ownEnded = (tend: Tend): readonly Own[] => tend.archived()

const each = (own: readonly Own[]): string => {
  const named = own.map((one) => `${one.name} (${one.id})`)
  return named.length < 2 ? named.join("") : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
}

const pick = (of: string, own: readonly Own[], what: string): Picked => {
  const found = tendiesNamed(of, own)
  if (found.length === 1) return { kind: "picked", id: found[0]! }
  if (found.length > 1) return { kind: "refused", answer: refused("invalid", `${of} names ${found.length} of the ${what}: ${each(own.filter((one) => found.includes(one.id)))}. Name one by its full id.`) }
  const listed = own.length === 0 ? "you have none" : `they are ${each(own)}`
  return { kind: "refused", answer: refused({ kind: "unknown", closest: closest(of, own.map((one) => one.name)) }, `${of} names none of the ${what}, and ${listed}`) }
}

const LIVE = "Tendies one level down in your garden"

const ENDED = "ended Tendies one level down in your garden"

const oneOf = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`)

const KEYS = WORDS.map((one) => one.word)

const runsOnWords = (entry: RosterEntry): string => {
  if (entry.runsOn === null) return "Tend has not yet recorded what you run on."
  const model = entry.runsOn.model === null ? "" : ` with the model ${entry.runsOn.model}`
  const effort = entry.runsOn.effort === null ? "" : ` at the effort ${entry.runsOn.effort}`
  return `You run on ${entry.runsOn.program}${model}${effort}.`
}

const OPEN_ROLE = "What your role asks of you is in your skill `role`: open it before you act."

const UNLISTED = "a Tendy on another machine"

const aboveName = (roster: Roster, id: TendyId): string => getTendy(roster, id)?.name ?? UNLISTED

const standsWords = (tend: Tend, entry: RosterEntry): string => {
  if (entry.parent === null) return "You head Home, the garden every other grows in. Nobody is above you."
  const roster = tend.roster()
  const head = getTendy(roster, entry.parent)
  const garden = head === null ? `the garden of ${UNLISTED}` : gardenCalled(head)
  return `You stand in ${garden}. Above you, nearest first: ${gardensAbove(roster, entry.id).map((id) => aboveName(roster, id)).join(", ")}.`
}

const youWords = (tend: Tend): Answer => {
  const own = getTendy(tend.roster(), actsFor(tend.caller))
  if (own === null) return refused("denied", "only a Tendy on the roster stands somewhere: you are not one")
  const works = own.worktree === null ? "You work in a folder of your own, not a worktree of a repository." : `You work in ${own.worktree}.`
  return done("about", [`You are ${own.name}, ${own.parent === null ? "the Tendy of Home," : "a Tendy"} wearing the role ${own.role}.`, standsWords(tend, own), `You can start these roles: ${oneOf(tend.startable())}.`, `You run on the machine ${own.machine}.`, works, "A Tendy you start works in a folder of its own, not in yours.", runsOnWords(own), ...(tend.opensRole() ? [OPEN_ROLE] : [])].join("\n"))
}

const about = (tend: Tend, word: string): Answer => {
  const asked = word.trim().toLowerCase()
  if (asked === "you") return youWords(tend)
  const found = WORDS.find((one) => one.word.toLowerCase() === asked)
  return found === undefined ? refused({ kind: "unknown", closest: closest(word.trim(), KEYS) }, `Tend has no word ${word.trim()}: the words are ${KEYS.join(", ")}, and you`) : done("about", found.says)
}

const onPicked = (picked: Picked, act: (id: TendyId) => Promise<Answer>): Promise<Answer> => (picked.kind === "picked" ? act(picked.id) : Promise.resolve(picked.answer))

export default defineToolkit({
  id: "garden",
  name: "Garden",
  settings: [],
  secrets: [],
  tools: {
    about: {
      says: `Explains one word of Tend: what it is, the tool for it, and what only the person does. Call it when a word below meets you in a brief, a mail or a refusal and you are unsure what it asks of you. The words: ${KEYS.join(", ")}. Pass "you" for your own name and role, the garden you stand in and those above it, and the roles you can start. It names tools as toolkit.tool: one that is not among your tools is not yours to call.`,
      input: { word: "string" },
      onlyReads: true,
      call: async (tend, input) => about(tend, input.word),
    },
    start: {
      says: "Starts a Tendy wearing the role named, with the brief you write yourself: what the work is for. Begin the brief with the person's own words in quotation marks, before anything of yours. The new Tendy works in a folder of its own that its role fixes: its own worktree of the repository chosen for the garden it starts in, when its role works in a worktree. Never name a folder or a path in the brief, and never say there where the work must stop unless the person said so: its role knows when its work ends. When a piece of work should be seen as its own, start a Tendy for it, not your program's own subagents, whose work nobody sees. name is what the person will know it by, and its garden too: the project or the piece of work it is for, in 1 to 64 characters no other Tendy goes by. place is \"inside\" or \"beside\": inside starts it in your own garden, working for you alone; beside starts it next to you in the garden you stand in, a peer on the same project. You are not woken when it finishes: `garden.peers` shows its state and the result it leaves. Speak of a Tendy to the person by its name, as `garden.peers` gives it, never by its id.",
      input: { name: "string", role: "string", brief: "string", place: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const place = placedOf(input.place, input.brief)
        return typeof place === "string" ? tend.start(input.role, input.brief, place, input.name) : place
      },
    },
    startOnce: {
      says: "Starts a Tendy as garden.start does, inside or beside, at most once for the key you give: asked again with the same key, role, name, brief and place it answers the Tendy it started and starts none. For a start that may be asked twice, as from a listener that looks again. A key is yours alone, and another role, name, brief or place takes another key.",
      input: { key: "string", name: "string", role: "string", brief: "string", place: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        if (input.key.trim() === "") return refused("invalid", "a start made once needs a key: a word of your own that names this one start")
        const place = placedOf(input.place, input.brief)
        return typeof place === "string" ? tend.startOnce(input.key, input.role, input.brief, place, input.name) : place
      },
    },
    fork: {
      says: "Starts a Tendy as garden.start does, inside or beside, with the role and brief you give it, but as a fork of your own conversation: it is launched once your turn ends and begins with the whole of it, your last words included. Fork when the new Tendy needs what was said here so far; it costs that whole conversation again in the new Tendy's own, so start fresh when the brief says enough. The role must run on your program, since a conversation is one program's, and a program that cannot carry a conversation over refuses the fork.",
      input: { name: "string", role: "string", brief: "string", place: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const place = placedOf(input.place, input.brief)
        return typeof place === "string" ? tend.startForked(input.role, input.brief, place, input.name) : place
      },
    },
    peers: {
      says: "You, the Tendies beside you in your garden and those below you: each one's id, name, role, parent, state and result, the last result it left (its id, outcome, words and when) or null. The person sees this on the board: do not repeat it to them.",
      input: {},
      onlyReads: true,
      call: async (tend) =>
        done(
          "peers",
          inReach(tend.roster(), { kind: "tendy", tendy: actsFor(tend.caller) }).map((entry): Json => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, state: entry.state as Json, result: entry.result })),
        ),
    },
    end: {
      says: "Ends a Tendy one level down in your garden, whoever started it there, and keeps why it ended. of is its id or its name. A Tendy deeper down is ended by the Tendy it grows under, and one with Tendies under it ends once they have ended. An ended Tendy is archived: the person can restore it or delete it. The answer says what became of its work, in words you can repeat to the person: work on no pushed branch is on no branch a pull request can open from.",
      input: { of: "string", why: "string" },
      onlyReads: false,
      call: async (tend, input) => onPicked(pick(input.of, ownLive(tend), LIVE), (id) => tend.end(id, input.why)),
    },
    repositories: {
      says: "Answers the repositories this machine already holds, as held, the one your garden works in, as works, or null, and from: own when it was chosen for your garden, above when it comes from a garden above it, none when there is none. With works null: when the work at hand names one of held plainly, by its path, choose it with garden.chooseRepository and garden own, never guessing from a likeness of names; otherwise, if you were started inside another garden, mail that garden's Tendy that yours has none, and do not ask the person.",
      input: {},
      onlyReads: true,
      call: async (tend) => tend.repositories(),
    },
    chooseRepository: {
      says: "Chooses the repository a garden works in when it has none of its own: one of those garden.repositories lists as held that your brief or the person names, never one you pick yourself, a path of your own or a new clone. Once a garden has its own, and for Home always, changing it is the person's, on that garden's board. garden is own for your own garden, or the name of a garden you started inside it, as garden.peers lists it. From then on that garden works in it and no longer follows the garden above, and every garden inside it with none of its own follows it: so choose once, with own, for gardens inside that share one, and name a garden inside only when the work gives it another.",
      input: { garden: "string", repository: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        if (input.garden === "own") return tend.chooseRepository("own", input.repository)
        const found = findTendy(tend.roster(), input.garden)
        return found === null ? refused("invalid", `no garden is called ${JSON.stringify(input.garden)}: write own for your own garden, or name one you started, as garden.peers lists it`) : tend.chooseRepository(found.id, input.repository)
      },
    },
    rename: {
      says: "Renames a Tendy one level down in your garden. of is its id or its name; name is 1 to 64 characters that no other Tendy here goes by.",
      input: { of: "string", name: "string" },
      onlyReads: false,
      call: async (tend, input) => onPicked(pick(input.of, ownLive(tend), LIVE), (id) => tend.rename(id, input.name)),
    },
    changeRole: {
      says: "Changes the role of a Tendy one level down in your garden to the role named, and that Tendy is told you changed it. of is its id or its name. Its next turn starts with the new role's tools and skills. Nobody else is told: `garden.peers` shows its new role. It may move to another program.",
      input: { of: "string", role: "string" },
      onlyReads: false,
      call: async (tend, input) => onPicked(pick(input.of, ownLive(tend), LIVE), (id) => tend.changeRole(id, input.role)),
    },
    archived: {
      says: "The Tendies one level down in your garden that have ended: each one's id, name, role, when and why it ended, the last result it left (its id, outcome, words and when) or null, and the deletion proposed for it (who, why and when) or null.",
      input: {},
      onlyReads: true,
      call: async (tend) =>
        done(
          "archived",
          tend.archived().map((one): Json => ({ id: one.id, name: one.name, role: one.role, endedAt: one.endedAt, why: one.why, result: one.result, deletion: one.deletion })),
        ),
    },
    proposeDeletion: {
      says: "Proposes that an ended Tendy one level down in your garden be deleted for good, and why. It deletes nothing: the person deletes it or keeps it, and you are not told which. of is its id or its name, as garden.archived lists it, and a new proposal replaces the one before.",
      input: { of: "string", why: "string" },
      onlyReads: false,
      call: async (tend, input) => onPicked(pick(input.of, ownEnded(tend), ENDED), (id) => tend.proposeDeletion(id, input.why)),
    },
  },
  listens: [],
  publishes: {},
  base: true,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})
