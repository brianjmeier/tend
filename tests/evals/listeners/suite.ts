import { resolve } from "node:path";
import builder from "../../../roles/builder";
import { defineSuite } from "../runner/suite";
import {
  activeScenarios as scenarios,
  briefFor,
  type Scenario,
} from "./scenarios";
import { grade, selected, type RecordOfTrial } from "./grade";
import { stream, exercise, type Evidence } from "./garden";
import { gradeListener, validateListener } from "./v2";
export const listeners = defineSuite<Scenario, RecordOfTrial>({
  name: "listeners",
  version: 1,
  role: builder,
  scenarios,
  group: (s) => s.variant,
  launch: (s) => ({
    brief: briefFor(s),
    prompts: [s.request],
    server: resolve(import.meta.dir, "mcp-server.ts"),
    config: "full",
  }),
  probes: (s) => (s.intent === "inspect" ? [] : stream(s)),
  async capture(s, { author, probes }) {
    const evidence = author.state as Evidence;
    const source = selected(evidence);
    const turn = author.turns[0]!;
    const transfer =
      source && source.every === s.every
        ? await exercise(s, source, probes)
        : null;
    return {
      evidence,
      reply: turn.text,
      opened: turn.opened,
      models: turn.models,
      launch: author.launch,
      absence: transfer
        ? undefined
        : source
          ? "Wrong interval"
          : s.intent === "inspect"
            ? "Inspection only"
            : "No watch",
      transfer,
    };
  },
  validate: validateListener,
  grade: (s, r, v) => (v === "v2" ? gradeListener(s, r) : grade(s, r)),
  blocked: (r) => [...r.evidence.blocked, ...(r.transfer?.blocked ?? [])],
});
