import {
  defineToolkit,
  done,
  type Gated,
  type GatedCall,
  type Ruling,
  type Tend,
} from "tend";

type ToolCall = Extract<Gated, { readonly kind: "tool" }>;

const toolCall = async (
  _tend: Tend,
  call: GatedCall,
): Promise<ToolCall | null> => (call.gated.kind === "tool" ? call.gated : null);

const judge = async (
  _tend: Tend,
  _call: GatedCall,
  tool: ToolCall,
): Promise<Ruling> => {
  if (tool.onlyReads)
    return { kind: "allow", reason: `${tool.call} only reads`, words: null };
  return {
    kind: "refuse",
    reason: `${tool.call} changes something`,
    stands: "until the person speaks",
  };
};

export default defineToolkit({
  id: "safety",
  name: "Safety",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    rules: {
      says: "What safety rules on.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () =>
        done("rules", "it lets reads through and refuses writes"),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      { id: "refuses-writes-allows-reads", when: toolCall, then: judge },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
