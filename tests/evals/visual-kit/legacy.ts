import { existsSync } from "node:fs";
import { join } from "node:path";
import { baseline } from "../baseline";
import { hash, bytes, read, requireEvidence, same } from "../runner/files";
import { scored, type Result } from "../runner/replay";
import { gradeVisual } from "./v2";
import { gradeTrial, type TrialRecord } from "./grade";
import { visualPlan } from "./diff-grade";
import { EVAL_SCENARIOS } from "./scenarios";
import { readerQuestion } from "./walkthrough-grade";

import type { Options } from "../runner/suite";
type Item = {
  f: string;
  scenario: string;
  round: number;
  variant: string;
  sha256?: string;
  image?: string;
  passed?: boolean;
  author?: string[];
};
function selection(options: Options) {
  const { compare, candidate } = options;
  const filter = options.id ?? (compare || candidate ? "walkthrough-" : "");
  const picked = EVAL_SCENARIOS.filter((s) => s.id.includes(filter)).slice(
    0,
    Number(options.limit ?? EVAL_SCENARIOS.length),
  );
  const repeat = Number(options.repeat ?? 1);
  const items: Item[] = [];
  for (let round = 1; round <= repeat; round++)
    for (const s of picked)
      for (const variant of compare
        ? ["current", "candidate"]
        : [candidate ? "candidate" : "current"]) {
        const f =
          (repeat > 1 ? "run-" + round + "." : "") +
          s.id +
          "." +
          variant +
          ".json";
        items.push({ f, scenario: s.id, round, variant });
      }
  return items;
}
export function legacyVisual(
  root: string,
  options: Options = {},
  compare = false,
): Result[] {
  const indexed = existsSync(join(root, "manifest.json"));
  const manifest = indexed ? read(root, "manifest.json") : null;
  const inventory = indexed ? read(root, "agent-inventory.json") : null;
  if (indexed)
    requireEvidence(
      hash(
        Buffer.concat([
          bytes(root, "manifest.json"),
          bytes(root, "agent-inventory.json"),
        ]),
      ) === baseline.visualIndexAndInventory &&
        inventory.sha === baseline.build &&
        inventory.sha === manifest.sha &&
        inventory.tools.length === manifest.tools &&
        manifest.detail.length === 52,
      "visual index",
    );
  const items: Item[] = indexed ? manifest.detail : selection(options);
  const guidance = new Map<string, string>();
  return items.map((item) => {
    const data = read(root, item.f, item.sha256);
    const r: TrialRecord = data.record;
    const s = r.scenario;
    const variant = item.variant ?? "current";
    const model = options.model ?? "haiku";
    requireEvidence(
      s.id === item.scenario &&
        variant === data.variant &&
        same(
          s,
          EVAL_SCENARIOS.find((t) => t.id === s.id),
        ),
      "scenario " + item.f,
    );
    if (indexed)
      requireEvidence(
        item.sha256 &&
          data.config === "full" &&
          same(item.author, r.authorModels) &&
          data.guidance ===
            inventory.skills.find(
              (k: { name: string }) => k.name === "visual-kit",
            ).body &&
          r.openedSkill === r.skillsRead?.includes("visual-kit") &&
          item.passed === data.grade.passed,
        "visual provenance " + item.f,
      );
    else
      requireEvidence(
        data.model === model &&
          data.config === (options.config ?? "full") &&
          (data.readerModel ?? model) ===
            (options.reader ?? (model.startsWith("pi:") ? "haiku" : model)),
        "configuration " + item.f,
      );
    requireEvidence(
      !guidance.has(variant) || guidance.get(variant) === data.guidance,
      "Different saved guidance",
    );
    guidance.set(variant, data.guidance);
    if (s.diff) {
      const required = !!visualPlan(r, s.diff).drawing;
      requireEvidence(
        required === !!r.imageAnswer &&
          required === existsSync(join(root, item.f + ".jpg")) &&
          (!indexed || required === !!item.image),
        "drawing " + item.f,
      );
      if (required) bytes(root, item.f + ".jpg", item.image);
    }
    if (s.probe)
      requireEvidence(
        !!readerQuestion(r, s.probe) === (r.readerReply !== undefined),
        "reader " + item.f,
      );
    const result = gradeTrial(r);
    return scored(
      {
        id: [s.id, data.model, variant, item.round ?? 1].join("/"),
        suite: "visual-kit",
        group:
          (s.id.startsWith("walkthrough-") ? "walkthrough" : s.bucket) +
          " " +
          variant,
        model: data.model,
        observed: [...(r.authorModels ?? [])],
        round: item.round ?? 1,
        rubric: "0.0.20",
        opened: [...(r.skillsRead ?? [])],
        blocked: [...(r.blocked ?? [])],
        grade: result,
        reference: options.compare && variant === "current",
      },
      data.grade,
      compare ? gradeVisual(r) : undefined,
    );
  });
}
