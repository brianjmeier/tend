import { writeFileSync } from "node:fs";
import type { TrialRecord } from "./grade";
import { readPicture } from "./models";
import { pictureOf } from "./picture";
import { visualPlan } from "./diff-grade";
import type { VisualDiff } from "./visual-diffs";

export function questionsOf({ choices, checks }: VisualDiff) {
  return [
    ...choices.map(
      (label, index) => String.fromCharCode(65 + index) + ". " + label,
    ),
    ...checks.map(([question], index) => index + 1 + ". " + question),
  ].join("\n");
}

export async function evaluatePicture(
  record: TrialRecord,
  dir: string,
  model: string,
  file?: string,
): Promise<TrialRecord> {
  const diff = record.scenario.diff;
  if (!diff) return record;
  const { drawing } = visualPlan(record, diff);
  if (!drawing) return record;
  const jpeg = await pictureOf(drawing);
  if (file) writeFileSync(file, Buffer.from(jpeg, "base64"));
  const reader = await readPicture(
    model,
    dir,
    questionsOf(diff),
    jpeg,
    diff.checks.length,
    diff.choices.length,
  );
  return { ...record, imageAnswer: reader.answer, readerModels: reader.models };
}
