import {
  decodedOr,
  defineToolkit,
  done,
  list,
  text,
  type Json,
  type Tend,
} from "tend";

export const JARS = 3;

const jarsOf = (kept: Json | null): readonly string[] =>
  decodedOr(list(text), kept, []);

const jarsIn = async (tend: Tend): Promise<readonly string[]> =>
  jarsOf(await tend.store.get("jars"));

const short = async (tend: Tend): Promise<number | null> => {
  const missing = JARS - (await jarsIn(tend)).length;
  return missing > 0 ? missing : null;
};

const restock = async (tend: Tend) => {
  const at = new Date(tend.world.clock.now()).toISOString();
  await tend.store.update("jars", (kept) => [
    ...jarsOf(kept),
    `jam stocked at ${at}`,
  ]);
  return { kind: "settled" } as const;
};

export default defineToolkit({
  id: "pantry",
  name: "Pantry",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    take: {
      says: "Takes the oldest jar out of the pantry and answers it, or null when the pantry is empty.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend) => {
        const taken: { jar: string | null } = { jar: null };
        await tend.store.update("jars", (kept) => {
          const [oldest, ...rest] = jarsOf(kept);
          taken.jar = oldest ?? null;
          return rest;
        });
        return done("jar", taken.jar);
      },
    },
  },
  listens: [{ id: "restock", every: 3_600_000, when: short, then: restock }],
  words: {
    jar: {
      pattern: String.raw`\bjar-\d+\b`,
      detail: async (_tend, said) => ({
        provider: "Pantry",
        reference: said,
        title: "Jar of jam",
        subtitle: "Top shelf",
        url: "https://example.com/pantry/" + said,
        status: { words: "available", tone: "ok" },
        revision: said,
        card: 'root = Stack("stack", [Text("Jam")])',
        actions: [
          {
            label: "Take jar",
            confirm: "Take a jar?",
            prompt: null,
            then: [],
            by: null,
            call: { tool: "pantry.take", input: {} },
          },
        ],
      }),
      read: async (_tend, said) =>
        Number(said.slice(4)) <= JARS
          ? {
              chip: { words: "on the shelf", tone: "ok" },
              card: `root = Stack("stack", [Title(${JSON.stringify(said)})])`,
              url: null,
            }
          : null,
    },
  },
  publishes: {
    stocked: {
      shape: "list",
      every: 60_000,
      read: async (tend) => ({
        from: "pantry",
        groups: [{ name: "pantry", waits: false }],
        items: (await jarsIn(tend)).map((jar, at) => ({
          id: `jar-${at + 1}`,
          title: jar,
          end: "",
          word: null,
          tone: "plain",
          group: "pantry",
          tags: [],
          progress: null,
        })),
      }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
