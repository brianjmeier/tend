import { defineTool, done, inReach, parsePlace, placeWords, refused, type Json } from "tend"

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
    leaveResult: {
      says: "Leaves your own result, never another Tendy's, and tells nobody: whoever reads it learns it from tendy.peers and tendy.result. outcome is a short label of 1 to 40 characters on one line that the reader branches on, such as approved, changes wanted or done; words say the rest, up to 4,000 characters. A new result replaces the one before, and nothing clears it.",
      input: { outcome: "string", words: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.leaveResult(input.outcome, input.words),
    },
    result: {
      says: "Reads the whole result a Tendy left (its outcome, words and when) or says none was left. of is an id or a name: your own, or one tendy.peers lists for you. It only reads.",
      input: { of: "string" },
      onlyReads: true,
      call: async (tend, input) => tend.resultOf(input.of),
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
      says: "You, the Tendies beside you in your garden and those below you: each one's id, name, role, parent, state and result, the outcome and when of the last result it left or null.",
      input: {},
      onlyReads: true,
      call: async (tend) =>
        done(
          "peers",
          inReach(tend.roster(), tend.caller.who).map((entry): Json => ({ id: entry.id, name: entry.name, role: entry.role, parent: entry.parent, state: entry.state as Json, result: entry.result })),
        ),
    },
  },
  listens: [],
  publishes: {},
  ended: async () => {},
})
