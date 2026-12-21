import {
  decodedOr,
  defineToolkit,
  done,
  list,
  refused,
  text,
  type Json,
} from "tend";

const ITEMS = "items";

const itemsOf = (kept: Json | null): readonly string[] =>
  decodedOr(list(text), kept, []);

export default defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    put: {
      says: "Puts an item on the garden's shelf.",
      input: { item: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const shelved: { items: string[] } = { items: [] };
        const written = await tend.store.update(ITEMS, (kept) => {
          shelved.items = [...itemsOf(kept), input.item];
          return shelved.items;
        });
        return written.kind === "written"
          ? done("items", shelved.items)
          : refused("gone", "the call ended before the item was shelved");
      },
    },
    peek: {
      says: "The items on the garden's shelf.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => done("items", itemsOf(await tend.store.get(ITEMS))),
    },
    count: {
      says: "How many items are on the garden's shelf.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) =>
        done("count", itemsOf(await tend.store.get(ITEMS)).length),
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
