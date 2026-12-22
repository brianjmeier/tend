import { defineToolkit, type GatedCall, type Ruling } from "tend";

export const ALLOWED: Ruling = { kind: "allow", reason: "fine", words: null };

export const refusing = (reason: string): Ruling => ({
  kind: "refuse",
  reason,
  stands: "until the person speaks",
});

// A reviewer of every command, with no rules, for tests of the toolkits that run one. It keeps each command it was asked about, and the folder it was told a kept one runs in.
export const commandJudge = () => {
  const judged: string[] = [];
  const folders: { [line: string]: string } = {};
  const rules: { now: (line: string) => Ruling | Promise<Ruling> } = {
    now: () => ALLOWED,
  };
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
          then: async (_tend, { madeBy }, line: string): Promise<Ruling> => {
            if (madeBy.kind === "kept" && madeBy.rulesOnly)
              return {
                kind: "review",
                answer: { kind: "unjudged", reason: "" },
              };
            judged.push(line);
            if (madeBy.kind === "kept") folders[line] = madeBy.folder;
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
  return { toolkit, judged, folders, rules };
};
