import {
  isRecord,
  JobId,
  SettingId,
  tendJobListed,
  tendJobOf,
  type Decoder,
  type Json,
  type ListedJob,
} from "../../../../packages/protocol/src/index";
import type { Answer } from "../link/index";

export type JobOf = (id: SettingId) => ListedJob | null;

export const settingsRead = (name: string) =>
  name === "tendies.settings" || name === "settings.listOn";

export type RowsRead = "none" | "words" | "records" | "runs";

export const rowsReadOf = (asked: Json): RowsRead => {
  if (!isRecord(asked) || asked.kept !== true) return "none";
  if (asked.jobs !== true) return "words";
  return asked.runs === true ? "runs" : "records";
};

const jobWord = (job: Json): Json => {
  if (!isRecord(job) || typeof job.id !== "string") return job;
  const id = JobId.parse(job.id);
  return (id.kind === "id" ? tendJobOf(id.id) : null) ?? "gardens";
};

const criticalWhy = (critical: Json): Json =>
  isRecord(critical) && typeof critical.why === "string"
    ? critical.why
    : critical;

const rowFor = (read: RowsRead, row: Json): Json => {
  if (!isRecord(row) || read === "runs") return row;
  const said: { readonly [key: string]: Json } = {
    ...row,
    critical: criticalWhy(row.critical ?? null),
  };
  if (read === "records") return said;
  const { job, ...rest } = said;
  return read === "none" ? rest : { ...rest, job: jobWord(job ?? null) };
};

export const rowsFor = (read: RowsRead, answer: Answer): Answer => {
  if (
    read === "runs" ||
    answer.kind !== "answered" ||
    !isRecord(answer.value) ||
    answer.value.kind !== "read" ||
    !Array.isArray(answer.value.answer)
  )
    return answer;
  return {
    kind: "answered",
    value: {
      ...answer.value,
      answer: answer.value.answer.map((row) => rowFor(read, row)),
    },
  };
};

const wordListed = (word: string): ListedJob | null => {
  const id = JobId.parse(word);
  if (id.kind !== "id") return null;
  return tendJobListed(tendJobOf(id.id) ?? "gardens");
};

const criticalRead = (row: Json): Json =>
  isRecord(row) && typeof row.critical === "string"
    ? { ...row, critical: { why: row.critical, runs: "never" } }
    : row;

export const peerRows = (
  name: string,
  rows: Decoder<unknown>,
  jobOf: JobOf,
): Decoder<unknown> => {
  if (!settingsRead(name)) return rows;
  return {
    decode(sent, where, refuse) {
      const value = Array.isArray(sent) ? sent.map(criticalRead) : sent;
      if (!Array.isArray(value)) return rows.decode(value, where, refuse);
      if (value.every((row) => isRecord(row) && typeof row.job === "string"))
        return rows.decode(
          value.map((row) => {
            const job = wordListed(row.job);
            return job === null ? row : { ...row, job };
          }),
          where,
          refuse,
        );
      if (!value.every((row) => isRecord(row) && !Object.hasOwn(row, "job")))
        return rows.decode(value, where, refuse);
      const restored = value.map((row) => {
        if (!isRecord(row.setting) || typeof row.setting.id !== "string")
          return row;
        const id = SettingId.parse(row.setting.id);
        const job = id.kind === "id" ? jobOf(id.id) : null;
        return job === null ? row : { ...row, job };
      });
      return rows.decode(restored, where, refuse);
    },
  };
};
