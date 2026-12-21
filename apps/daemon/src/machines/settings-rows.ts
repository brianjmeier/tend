import {
  isRecord,
  SettingId,
  type Decoder,
  type SettingJob,
} from "../../../../packages/protocol/src/index";
import type { Answer } from "../link/index";

export type JobOf = (id: SettingId) => SettingJob | null;

export const settingsRead = (name: string) =>
  name === "tendies.settings" || name === "settings.listOn";

export const beforeJobs = (answer: Answer): Answer => {
  if (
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
      answer: answer.value.answer.map((row) => {
        if (!isRecord(row)) return row;
        const { job: _job, ...rest } = row;
        return rest;
      }),
    },
  };
};

export const peerRows = (
  name: string,
  rows: Decoder<unknown>,
  jobOf?: JobOf,
): Decoder<unknown> => {
  if (!settingsRead(name) || !jobOf) return rows;
  return {
    decode(value, where, refuse) {
      if (
        !Array.isArray(value) ||
        !value.every((row) => isRecord(row) && !Object.hasOwn(row, "job"))
      )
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
