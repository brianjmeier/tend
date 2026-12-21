import { requireEvidence, same } from "./files";

export type Grade = { passed: boolean; unknown?: string[] };
export type Rubric = "0.0.20" | "v2";
export type Result = {
  id: string;
  suite: string;
  group: string;
  model: string;
  observed: string[];
  round: number;
  rubric: Rubric;
  opened: string[];
  blocked: string[];
  grade?: Grade;
  error?: string;
  reference?: boolean;
  original?: Grade;
};
export function scored(
  row: Result,
  original: Grade | undefined,
  next?: Grade,
  rubric: Rubric = "v2",
): Result {
  if (original)
    requireEvidence(
      same(row.grade, original),
      "original grade changed " + row.id,
    );
  return next ? { ...row, original: row.grade, rubric, grade: next } : row;
}
export function report(rows: Result[]) {
  requireEvidence(rows.length, "no trials");
  const ids = new Set<string>();
  for (const r of rows) {
    requireEvidence(!ids.has(r.id), "duplicate trial " + r.id);
    ids.add(r.id);
  }
  const groups = new Map<string, Result[]>();
  for (const r of rows) {
    const key = [
      r.suite,
      r.rubric,
      r.model,
      r.observed.join("+") || "unknown",
      r.group,
    ].join(" ");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
    console.log(
      r.error
        ? "ERROR"
        : r.grade?.unknown?.length
          ? "UNKNOWN"
          : r.grade?.passed
            ? "PASS"
            : "FAIL",
      r.id,
      r.error ?? JSON.stringify(r.grade),
      "read=" + r.opened.join(","),
      "blocked=" + r.blocked.join(","),
    );
  }
  for (const [key, group] of groups) {
    const completed = group.filter((r) => r.grade && !r.grade.unknown?.length);
    console.log(
      key,
      completed.filter((r) => r.grade?.passed).length + "/" + completed.length,
      "passed,",
      group.filter((r) => r.error).length,
      "errors,",
      group.filter((r) => r.grade?.unknown?.length).length,
      "unknown,",
      group.filter((r) => r.blocked.length).length,
      "with blocked calls,",
      "skill reads",
      Object.fromEntries(
        [...new Set(group.flatMap((r) => r.opened))]
          .sort()
          .map((skill) => [
            skill,
            group.filter((r) => r.opened.includes(skill)).length,
          ]),
      ),
    );
  }
  const errors = rows.filter((r) => !r.grade);
  const misses = rows.filter(
    (r) =>
      r.grade && !r.grade.unknown?.length && !r.grade.passed && !r.reference,
  );
  if (misses.length)
    console.log("Missed at least once: " + misses.map((r) => r.id).join(", "));
  console.log(rows.length + " trials,", errors.length + " run errors");
  return errors.length ? 2 : misses.length ? 1 : 0;
}
