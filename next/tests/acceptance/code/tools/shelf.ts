import { defineTool, done } from "tend"

const ITEMS = "items"

const itemsOf = (kept: unknown): readonly string[] => (Array.isArray(kept) ? kept.filter((item): item is string => typeof item === "string") : [])

export default defineTool({
  id: "shelf",
  settings: [],
  secrets: [],
  actions: {
    put: {
      says: "Puts an item on the garden's shelf.",
      input: { item: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        const items = [...itemsOf(await tend.store.get(ITEMS)), input.item]
        await tend.store.put(ITEMS, items)
        return done("items", items)
      },
    },
    peek: {
      says: "The items on the garden's shelf.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("items", itemsOf(await tend.store.get(ITEMS))),
    },
    count: {
      says: "How many items are on the garden's shelf.",
      input: {},
      onlyReads: true,
      call: async (tend) => done("count", itemsOf(await tend.store.get(ITEMS)).length),
    },
  },
  ended: async () => {},
})
