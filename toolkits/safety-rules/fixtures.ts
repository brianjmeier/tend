import { defineToolkit, type GatedCall, type Ruling } from "tend";

export const ALLOWED: Ruling = { kind: "allow", reason: "fine", words: null };

export const refusing = (reason: string): Ruling => ({
  kind: "refuse",
  reason,
  stands: "until the person speaks",
});

// A supervisor of every command, for tests of the toolkits that run one. It keeps each command it was asked about.
export const commandJudge = () => {
  const judged: string[] = [];
  const rules: { now: (line: string) => Ruling } = { now: () => ALLOWED };
  const toolkit = defineToolkit({
    id: "judge",
    name: "Judge",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "commands",
          when: async (_tend, { gated, caller }: GatedCall) =>
            gated.kind === "command" && caller.kind !== "person"
              ? gated.line
              : null,
          then: async (_tend, _call, line: string) => {
            judged.push(line);
            return rules.now(line);
          },
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  return { toolkit, judged, rules };
};
