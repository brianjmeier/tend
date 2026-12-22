import { defineToolkit, done } from "tend";

export default defineToolkit({
  id: "tendy",
  name: "Tendy",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    takeRole: {
      says: "Changes your own role to the one named, never another Tendy's. You finish this turn with the tools you have now; your next turn starts with the new role's tools, skills and listeners, in the same conversation and garden, and the Tendies you started stay yours. It may move you to another program.",
      input: { role: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.takeRole(input.role),
    },
    proposeName: {
      says: "Proposes a name for your own garden, never another's. It waits as one question on your proposals card, where the person picks Rename or Keep the name, and their answer reaches you as a letter: proposing renames nothing by itself. A name is 1 to 64 characters that no other Tendy here goes by, and a new proposal replaces the one before.",
      input: { name: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.proposeName(input.name),
    },
    standing: {
      says: "After each step, set where your own work stands, never another Tendy's, in one short line of at most 80 characters. It replaces the last one you set and is shown with its age on every board above you, as your line wherever you are listed, so do not repeat it in your reply.",
      input: { line: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.stand(input.line),
    },
    compact: {
      says: "Compacts your own conversation when this turn ends: use it after you finish a piece of work and before a long next one, then end your turn. keep is what you need afterwards (what is done, where it is kept, what comes next), and Tend hands it back to you once the compaction is over.",
      input: { keep: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.compact(input.keep),
    },
    listen: {
      says: [
        "A listener runs on a schedule as the Tendy that holds it. When every Builder gets a copy, each copy runs in that Builder’s own context.",
        "For a change, the first good reading is the baseline. There is no change until two readings differ. For example, with a string: `const old = await tend.store.get(key); await tend.store.put(key, current); return old === null || old === current ? null : {current}`. A missing key reads as null. Save the latest reading even when only one direction matters.",
        'Who needs to know? A person and a Tendy have separate inboxes. To alert the person without a question, use `await tend.call("messages.show", {key, what, at:{kind:"none"}})` with a stable key and what changed, naming a pull request or a ticket “its title” (#41). To wake the Builder running the check, use `await tend.mail(tend.caller.who.tendy, body)`. That always means this Builder, even in a future copy. Names and IDs captured at creation can point to the wrong Tendy. When both need to know, send both.',
        "A board.note alone quietly displays information. For a card, read the visual-kit skill and check the exact OpenUI syntax with board.kit before writing the listener. Check that the call succeeds.",
        'Every `every` milliseconds (1000 at least) it runs `when`, the source of a function `async (tend) => …`; while that answers anything but null or false it runs `then`, `async (tend, seen) => …`, with what it answered. Inside both, tend holds caller, call(name, input) for every call you hold but forking yourself and choosing your repository, so it does the work itself, and if your role holds its program\'s own tools, run(line) to run one shell command in your worktree or folder and fetch(url) to read an http or https address; Safety judges each as it would the same one in your turn, so one its rules leave open waits for review, and one undecided after 45 s answers queued and in then fails the run; when and then each end after 60 s, waits for Safety included; run answers done with exit, stdout and stderr (success means `r.kind === "done" && r.done.exit.kind === "code" && r.done.exit.code === 0`), fetch with status, type, body and movesTo, the address a redirect leads to, which is not followed, each kept to 64 KiB with cut saying what was left out; store.get, put, remove and keys over a store of your own. call answers { kind: "done" | "refused" | "queued", … }: read a value as `r.kind === "done" ? r.done.<field> : null` and a refusal\'s words as `r.refusal.why`. An error thrown in when or then is kept and shown by tendy.listeners, and three in a row mail you once, so do not catch it. Mail to yourself reaches you when your turn ends. The first look comes one `every` after you add it, at the firstLook the answer gives. It is yours alone, lasts until you remove it, replaces the one with the same id, and you hold 16 at most.',
      ].join("\n\n"),
      input: { id: "string", every: "number", when: "string", then: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.listen({
          id: input.id,
          every: input.every,
          when: input.when,
          then: input.then,
        }),
    },
    unlisten: {
      says: "Removes one of your listeners, by its id.",
      input: { id: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.unlisten(input.id),
    },
    listeners: {
      says: "Lists only listeners you added with `tendy.listen`. For role and toolkit listeners check active.listeners in saving.where when available. They can be running even when this list is empty. Each entry includes id, every, the source of when and then, and looks (the check count). Before the first check last is null. Afterward it gives the time at and the outcome, either nothing, fired (thenRan) or threw (error). The next check is due at next, which is null while Automations are off in the garden you stand in.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) =>
        done(
          "listeners",
          tend.listeners().map((one) => ({
            id: one.id,
            every: one.every,
            when: one.when,
            then: one.then,
            looks: one.looks,
            last: one.last,
            next: one.next,
          })),
        ),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
