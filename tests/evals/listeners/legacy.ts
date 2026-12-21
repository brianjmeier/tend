import { existsSync } from "node:fs";
import { join } from "node:path";
import { baseline } from "../baseline";
import { hash, bytes, read, requireEvidence, same } from "../runner/files";
import { scored, type Result } from "../runner/replay";
import { grade, type RecordOfTrial } from "./grade";
import type { Scenario } from "./scenarios";

import { checkStream } from "./stream";
import { gradeListener } from "./v2";
export function legacyListeners(root: string, compare = false): Result[] {
  const indexed = existsSync(join(root, "checked-trials.json"));
  const index = indexed
    ? read(root, "checked-trials.json", baseline.listenerIndex)
    : null;
  const rows: Result[] = [];
  for (const group of indexed ? ["release", "opus"] : [""]) {
    const dir = join(root, group);
    const manifest = read(dir, "manifest.json");
    const known = index?.rows.filter(
      (r: { suite: string }) => r.suite === group,
    );
    if (index) {
      const sha = group === "opus" ? baseline.opus : baseline.release;
      const files = [
        "manifest.json",
        ...manifest.trials.map((t: { file: string }) => t.file),
      ];
      requireEvidence(
        hash(Buffer.concat(files.map((name) => bytes(dir, name)))) === sha,
        "listener archive " + group,
      );
      requireEvidence(
        index.release === baseline.build &&
          index.release === manifest.build &&
          known.length === manifest.trials.length &&
          known.length === index.brief[group].trials,
        "listener index",
      );
    }
    for (const [i, item] of manifest.trials.entries()) {
      const e = read(dir, item.file);
      const s: Scenario = e.scenario;
      requireEvidence(
        same(s, item.scenario) &&
          item.round === e.round &&
          item.file === s.id + "-" + e.round + ".json",
        "unexpected trial " + item.file,
      );
      const base = {
        id: "listeners/" + group + "/" + item.file,
        suite: "listeners",
        group: s.variant,
        model: manifest.model,
        round: e.round,
        rubric: "0.0.20" as const,
      };
      if (e.error && !index) {
        rows.push({
          ...base,
          error: e.error,
          observed: [],
          opened: [],
          blocked: [],
        });
        continue;
      }
      const r: RecordOfTrial = e.record;
      checkStream(s, r);
      const original = known?.[i];
      if (original)
        requireEvidence(
          original.file === item.file &&
            original.probes === (r.transfer?.probes.length ?? 0) &&
            same(original.skills, r.opened),
          "listener receipt " + item.file,
        );
      const result = grade(s, r);
      rows.push(
        scored(
          {
            ...base,
            grade: result,
            observed: r.models,
            opened: r.opened,
            blocked: [...r.evidence.blocked, ...(r.transfer?.blocked ?? [])],
          },
          original &&
            (Object.fromEntries(
              Object.keys(result).map((k) => [k, original[k]]),
            ) as typeof result),
          compare ? gradeListener(s, r) : undefined,
        ),
      );
    }
  }
  return rows;
}
