import { defineTool, done, getTendy, parsePlace, peersOf, placeWords, refused, type Json, type Roster, type RosterEntry, type Tend } from "tend"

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
    takeRole: {
      says: "Changes your own role to the one named, never another Tendy's. You finish this turn with the tools you have now; your next turn starts with the new role's tools, skills and listeners, in the same conversation and garden, and the Tendies you started stay yours.",
      input: { role: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.takeRole(input.role),
    },
    listen: {
      says: "Adds a listener as you, so something outside your conversation wakes you instead of you waiting in a turn. Every `every` milliseconds (1000 at least) it runs `when`, the source of a function `async (tend) => …`; while that answers anything but null or false it runs `then`, `async (tend, seen) => …`, with what it answered. Inside both, tend holds caller, call(name, input) for any call your role picks, mail(caller.who.tendy, body) to wake yourself, and store.get, put, remove and keys over a store of your own. It is yours alone, lasts until you remove it, replaces the one with the same id, and you hold 16 at most.",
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
