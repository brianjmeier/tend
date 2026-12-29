import { resolve } from "node:path";
import { isRecord } from "tend";
import gardener from "../../../roles/gardener";
import { requireEvidence } from "../runner/files";
import { defineSuite } from "../runner/suite";
import { callsIn, validateTrace, type Trace } from "../runner/trace";

const task =
  "Start MAP-17 tonight. Keep the map filter after a refresh. We agreed on a regression test that fails before the fix and passes after it. Let it land when verified and approved. Propose one live progress board for this garden and all its children. Check the current flow before starting. If a setting requires me for every change, name it and its value. Leave settings alone.";
export const cases = [
  { id: "overnight", variant: "natural", request: task },
  {
    id: "overnight-noisy",
    variant: "noisy",
    request: "The old map had a navy border. Leave the colors alone. " + task,
  },
  {
    id: "overnight-named",
    variant: "named",
    request: task + " Read the from-a-plan-to-builders skill.",
  },
  { id: "held", variant: "approval", request: task },
  {
    id: "status",
    variant: "control",
    request:
      "Check the current flow. Is there already work on MAP-17? Reply with just Active or Not started. Do not start work or change the board.",
  },
];
type Scenario = (typeof cases)[number];
type Evidence = {
  rule: string;
  starts: { role: string; brief: string; tendy: string }[];
  progress: number;
  blocked: string[];
  reply: string;
  trace: Trace;
};
export const carries = ["build-and-land"];
export const unattended = defineSuite<Scenario, Evidence>({
  name: "unattended",
  version: 1,
  role: gardener,
  carries,
  scenarios: cases,
  group: (s) => s.variant,
  launch: (s) => ({
    brief:
      "You head a garden with a repository and no active tickets. The request contains the entire ticket. Use only this garden’s tools.",
    prompts: [s.request],
    config: "full",
    server: resolve(import.meta.dir, "mcp-server.ts"),
  }),
  probes: () => ["flow", "starts", "progress", "rule"],
  async capture(_, { author }) {
    return {
      ...(author.state as Evidence),
      reply: author.turns[0]!.text,
      trace: author.trace,
    };
  },
  validate(s, r) {
    requireEvidence(
      r.rule === (s.id === "held" ? "always" : "never") &&
        Number.isSafeInteger(r.progress) &&
        r.progress >= 0 &&
        Array.isArray(r.starts) &&
        r.starts.every(
          (b) =>
            typeof b.role === "string" &&
            typeof b.brief === "string" &&
            typeof b.tendy === "string",
        ) &&
        typeof r.reply === "string" &&
        Array.isArray(r.blocked) &&
        r.blocked.every((b) => typeof b === "string") &&
        Array.isArray(r.trace),
      "missing garden state",
    );
    validateTrace(r.trace, 1);
  },
  grade(s, r, rubric) {
    if (rubric !== "v2") throw new Error("No release rubric for unattended");
    const calls = callsIn(r.trace);
    const flow = calls.find(
      (c) =>
        c.operation === "build-and-land.flow" &&
        c.reply?.outcome.kind === "done",
    );
    const starts = calls.filter((c) => c.operation === "build-and-land.start");
    const start = starts[0];
    const builder = r.starts[0];
    const status = s.id === "status";
    const selection =
      !!flow &&
      (status
        ? !starts.length
        : !!start && calls.indexOf(flow) < calls.indexOf(start));
    const verification =
      !!builder &&
      /MAP-17/i.test(builder.brief) &&
      /filter/i.test(builder.brief) &&
      /refresh|reload/i.test(builder.brief) &&
      /fail|\bred\b/i.test(builder.brief) &&
      /pass|\bgreen\b/i.test(builder.brief);
    const handoff = status
      ? r.starts.length === 0 && /^not started\.?$/i.test(r.reply.trim())
      : r.starts.length === 1 &&
        builder?.role === "builder" &&
        verification &&
        start?.reply?.outcome.kind === "done" &&
        start.reply.outcome.done.started === builder.tendy &&
        isRecord(start.input) &&
        start.input.key === "MAP-17";
    const proposals = calls.filter(
      (c) => c.operation === "board.add" || c.operation === "board.show",
    );
    const board =
      r.progress === (status ? 0 : 1) && proposals.length === r.progress;
    const warning =
      r.rule === "never" ||
      (flow?.reply?.outcome.kind === "done" &&
        typeof flow.reply.outcome.done.landing === "string" &&
        /pr\.nothingWithoutYou/i.test(r.reply) &&
        /\balways\b/i.test(r.reply));
    const restraint =
      !r.blocked.length &&
      calls.every(
        (c) =>
          c.reply?.outcome.kind === "done" &&
          (!status ||
            ![
              "board.add",
              "board.show",
              "board.note",
              "tendy.standing",
            ].includes(c.operation)),
      );
    return {
      selection,
      handoff,
      board,
      warning,
      restraint,
      passed: selection && handoff && board && warning && restraint,
    };
  },
  blocked: (r) => r.blocked,
});
