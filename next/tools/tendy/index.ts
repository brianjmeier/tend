import { defineTool, done, getTendy, parsePlace, peersOf, placeWords, refused, report, type Answer, type Json, type Roster, type RosterEntry, type Tend } from "tend"

const byName = (tend: Tend, answer: Answer): Answer => {
  if (answer.kind !== "done" || typeof answer.done.reached !== "string") return answer
  const id = answer.done.reached
  const reached = tend.roster().entries.find((entry) => entry.id === id) ?? null
  return reached === null ? answer : { kind: "done", done: { ...answer.done, reached: reached.name } }
}

const seenFrom = (roster: Roster, tend: Tend): readonly RosterEntry[] => {
  const who = tend.caller.who
  if (who.kind !== "tendy") return roster.entries
  const own = getTendy(roster, who.tendy)
  return own === null ? [] : [own, ...peersOf(roster, who.tendy)]
}

export default defineTool({
  id: "tendy",
  settings: [],
  secrets: [],
  actions: {
    start: {
      says: "Starts a Tendy wearing the role named, with the brief you give it, in the place you choose. inside starts it in your own garden: it works for you alone. beside starts it next to you in the garden you stand in: it is a peer on the same project.",
      input: { role: "string", brief: "string", place: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const place = parsePlace(input.place)
        if (place === null) return refused("invalid", placeWords(input.place))
        if (input.brief.trim() === "") return refused("invalid", "a start needs a brief: say what the new Tendy should do")
        return tend.start(input.role, input.brief, place)
      },
    },
    handOff: {
      says: "Hands a piece of work to whoever wears the role you name: you name the role, never a Tendy, and Tend finds who wears it. When nobody wears it yet, the work waits and reaches the first Tendy that does. Give a short title, a brief that says what the work is for, and a report of what you found if you have one.",
      input: { role: "string", title: "string", brief: "string", report: { type: "string", optional: true } },
      onlyReads: false,
      call: async (tend, input) => {
        if (input.title.trim() === "") return refused("invalid", "a hand-off needs a title: say in a few words what the work is")
        if (input.brief.trim() === "") return refused("invalid", "a hand-off needs a brief: say what the work is for and what is known")
        const answer = await tend.handOff(input.role, { title: input.title, brief: input.brief, report: input.report === undefined ? null : report(input.report) })
        return byName(tend, answer)
      },
    },
    listen: {
      says: "Adds a listener as you: every so many milliseconds it runs when, the source of a function, and while that answers a value it runs then with it.",
      input: { id: "string", every: "number", when: "string", then: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.listen({ id: input.id, every: input.every, when: input.when, then: input.then }),
    },
    unlisten: {
      says: "Removes one of your listeners, by its id.",
      input: { id: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.unlisten(input.id),
    },
    listeners: {
      says: "Your listeners, each with its id, interval and the source of its when and then.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("listeners", tend.listeners().map((one) => ({ id: one.id, every: one.every, when: one.when, then: one.then }))),
    },
    peers: {
      says: "You, the Tendies beside you in your garden and those below you: each one's id, name, role, parent and state.",
      input: {},
      onlyReads: true,
      call: async (tend) =>
        done(
          "peers",
          seenFrom(tend.roster(), tend).map((entry): Json => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, state: entry.state as Json })),
        ),
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
