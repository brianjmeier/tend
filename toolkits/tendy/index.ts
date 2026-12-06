import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "tendy",
  name: "Tendy",
  settings: [],
  secrets: [],
  tools: {
    takeRole: {
      says: "Changes your own role to the one named, never another Tendy's. You finish this turn with the tools you have now; your next turn starts with the new role's tools, skills and listeners, in the same conversation and garden, and the Tendies you started stay yours. It may move you to another program.",
      input: { role: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.takeRole(input.role),
    },
    leaveResult: {
      says: "Leaves your own result, never another Tendy's, and tells nobody: whoever reads it learns it from garden.peers and tendy.result. outcome is a short label of 1 to 40 characters on one line that the reader branches on, such as approved, changes wanted or done; words say the rest, up to 4,000 characters. A new result replaces the one before under a new id that the answer names, and nothing clears it.",
      input: { outcome: "string", words: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.leaveResult(input.outcome, input.words),
    },
    proposeName: {
      says: "Proposes a name for your own garden, never another's. It waits as one question on your proposals card, where the person picks Rename or Keep the name, and their answer reaches you as a letter: proposing renames nothing by itself. A name is 1 to 64 characters that no other Tendy here goes by, and a new proposal replaces the one before.",
      input: { name: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.proposeName(input.name),
    },
    standing: {
      says: "After each step, set where your own work stands, never another Tendy's, in one short line of at most 80 characters. It replaces the last one you set and is shown with its age on every board above you, as your line wherever you are listed, so do not repeat it in your reply.",
      input: { line: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.stand(input.line),
    },
    result: {
      says: "Reads the whole result a Tendy left (its id, outcome, words and when) or says none was left. of is an id or a name: your own, or one garden.peers lists for you. It only reads.",
      input: { of: "string" },
      onlyReads: true,
      call: async (tend, input) => tend.resultOf(input.of),
    },
    compact: {
      says: "Compacts your own conversation when this turn ends: use it after you finish a piece of work and before a long next one, then end your turn. keep is what you need afterwards (what is done, where it is kept, what comes next), and Tend hands it back to you once the compaction is over.",
      input: { keep: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.compact(input.keep),
    },
    listen: {
      says: "Adds a listener as you, so something outside your conversation wakes you instead of you waiting in a turn. Every `every` milliseconds (1000 at least) it runs `when`, the source of a function `async (tend) => …`; while that answers anything but null or false it runs `then`, `async (tend, seen) => …`, with what it answered. Inside both, tend holds caller, call(name, input) for every call you hold but forking yourself and choosing your repository, so it does the work itself, and if your role holds its program's own tools, run(line) to run one shell command in your worktree or folder and fetch(url) to read an http or https address; Safety judges each as it would the same one in your turn, so one its rules leave open waits for review, and one undecided after 45 s answers queued and in then fails the run; when and then each end after 60 s, waits for Safety included; run answers done with exit, stdout and stderr, fetch with status, type, body and movesTo, the address a redirect leads to, which is not followed, each kept to 64 KiB with cut saying what was left out; mail(caller.who.tendy, body) to wake yourself only when the work needs you, and store.get, put, remove and keys over a store of your own. call answers { kind: \"done\" | \"refused\" | \"queued\", … }: read a value as `r.kind === \"done\" ? r.done.<field> : null` and a refusal's words as `r.refusal.why`. An error thrown in when or then is kept and shown by tendy.listeners, and three in a row mail you once, so do not catch it. Mail to yourself reaches you when your turn ends. The first look comes one `every` after you add it, at the firstLook the answer gives. It is yours alone, lasts until you remove it, replaces the one with the same id, and you hold 16 at most.",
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
      says: "Your listeners, each with its id, every, the source of its when and then, and what it did: looks counts its looks; last is null before the first, else its time at and what it answered: nothing, fired (thenRan, when then ran) or threw (error, in the error's words); next is when the next look is due, null while automations are off.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("listeners", tend.listeners().map((one) => ({ id: one.id, every: one.every, when: one.when, then: one.then, looks: one.looks, last: one.last, next: one.next }))),
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})
