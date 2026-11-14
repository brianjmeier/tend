import { defineTool, done, queued, refused, valueOf, whole, type Tend, type Got } from "tend"

export default defineTool({
  id: "tally",
  settings: [{ id: "tally.step", label: "How much each add counts", default: 1, control: { kind: "json" } }],
  secrets: [],
  actions: {
    add: {
      says: "Adds the step to the count under a name, and answers the count.",
      input: { name: { type: "string", description: "The count to add to." } },
      onlyReads: false,
      call: async (tend, input) => {
        const step = tend.setting("tally.step", whole)
        if (step.kind === "refused") return step
        let count = 0
        const written = await tend.store.update(input.name, (now) => {
          count = (typeof now === "number" ? now : 0) + step.value
          return count
        })
        if (written.kind === "closed") return refused("gone", "the call ended before the count was kept")
        if (tend.caller.who.kind === "session") await tend.store.put(`last:${tend.caller.who.session}`, input.name)
        return done("count", count)
      },
    },
    read: {
      says: "The count under a name; 0 for a name nothing added to.",
      input: { name: "string" },
      onlyReads: true,
      call: async (tend, input) => done("count", (await tend.store.get(input.name)) ?? 0),
    },
    last: {
      says: "The name the calling session last added to, or null.",
      input: {},
      onlyReads: true,
      call: async (tend) => {
        if (tend.caller.who.kind !== "session") return refused("denied", "only a session adds, so only a session has a last name")
        return done("name", await tend.store.get(`last:${tend.caller.who.session}`))
      },
    },
    hold: {
      says: "Waits until the person opens the tally.",
      input: {},
      onlyReads: true,
      call: async () => queued("the person to open the tally", "authored"),
    },
  },
  ended: async (tend, session) => {
    await tend.store.remove(`last:${session}`)
  },
})

export const tally = {
  add: async (tend: Tend, name: string): Promise<Got<number>> => valueOf(await tend.call("tally.add", { name }), "count", whole),
  read: async (tend: Tend, name: string): Promise<Got<number>> => valueOf(await tend.call("tally.read", { name }), "count", whole),
  hold: async (tend: Tend): Promise<Got<number>> => valueOf(await tend.call("tally.hold", {}), "count", whole),
}
