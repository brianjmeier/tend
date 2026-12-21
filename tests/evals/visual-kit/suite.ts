import { resolve } from "node:path";
import agent from "../../../roles/agent";
import { defineSuite } from "../runner/suite";
import { requireEvidence, same } from "../runner/files";
import { gradeVisual } from "./v2";
import { activeScenarios, type EvalScenario } from "./scenarios";
import { gradeTrial, type TrialRecord } from "./grade";
import { readerQuestion } from "./walkthrough-grade";
import { askReader } from "./models";
import { evaluatePicture } from "./visual-reader";
import { visualPlan } from "./diff-grade";

export const visual = defineSuite<EvalScenario, TrialRecord>({
  name: "visual-kit",
  version: 1,
  role: agent,
  scenarios: activeScenarios,
  group: (s) => (s.id.startsWith("walkthrough-") ? "walkthrough" : s.bucket),
  arms: ({ compare, candidate, config }) =>
    compare
      ? [
          { name: "current", omitSkill: "visual-kit", reference: true },
          { name: "candidate" },
        ]
      : [
          {
            name: candidate ? "candidate" : "current",
            omitSkill: config && config !== "full" ? "visual-kit" : undefined,
            onlyTool: config === "baseline" ? "board.note" : undefined,
          },
        ],
  launch: (s, arm) => ({
    brief: s.context,
    prompts: s.prompts,
    server: resolve(import.meta.dir, "mcp-server.ts"),
    config: arm.onlyTool ? "baseline" : "full",
  }),
  probes: (s) =>
    s.diff
      ? ["before", "after", "unaffected", "connection"]
      : s.probe
        ? ["transfer"]
        : [],
  async capture(s, { author, inventory, dir, image, settings }) {
    const skillsRead = author.turns.flatMap((t) => t.opened);
    const record: TrialRecord = {
      ...(author.state as TrialRecord),
      trace: author.trace,
      scenario: s,
      chatReply: author.turns.at(-1)!.text,
      openedSkill: skillsRead.includes("visual-kit"),
      skillsRead,
      toolCount: inventory.tools.length,
      launch: author.launch,
      visualKit: inventory.skills.some((k) => k.name === "visual-kit"),
      authorModels: author.turns.flatMap((t) => t.models),
    };
    if (s.diff) return evaluatePicture(record, dir, settings.reader, image);
    const question = s.probe && readerQuestion(record, s.probe);
    if (!s.probe || !question)
      return {
        ...record,
        absence: s.probe ? "No readable note" : "No reader requested",
      };
    const reader = await askReader(
      settings.reader,
      dir,
      question,
      s.probe.choices.length,
    );
    return { ...record, readerReply: reader.text, readerModels: reader.models };
  },
  validate(s, r, _, image) {
    if (s.diff) {
      const { claims } = visualPlan(r, s.diff);
      if (claims.length)
        requireEvidence(
          r.review?.verdicts.length === claims.length &&
            r.review.models.length &&
            r.review.verdicts.every(
              (v) => typeof v.supported === "boolean" && v.reason,
            ),
          "missing annotation verdicts",
        );
      if (image)
        for (const reader of [
          { answer: r.imageAnswer, models: r.readerModels },
          r.secondReader,
        ])
          requireEvidence(
            reader?.models?.length &&
              reader.answer?.choices.length === s.diff.checks.length &&
              typeof reader.answer.sameInput === "boolean" &&
              typeof reader.answer.distinctRules === "boolean",
            "missing blind answer",
          );
    }
    if (!image && !r.readerReply)
      requireEvidence(r.absence, "missing absence reason");
    requireEvidence(same(s, r.scenario), "visual scenario");
    requireEvidence(
      image === !!(s.diff && visualPlan(r, s.diff).drawing) &&
        image === !!r.imageAnswer,
      "drawing",
    );
    requireEvidence(
      !!(s.probe && readerQuestion(r, s.probe)) ===
        (r.readerReply !== undefined),
      "reader",
    );
  },
  grade: (_, r, v) => (v === "v2" ? gradeVisual(r) : gradeTrial(r)),
  blocked: (r) => [...(r.blocked ?? [])],
});
