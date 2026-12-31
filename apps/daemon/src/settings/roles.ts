import type { Read } from "../serve/index";
import {
  decodeWith,
  modelOptions,
  type Answer,
} from "../../../../packages/protocol/src/index";

import { offeredProviders } from "../models/choice";

export function offeredPrograms(machine: string, reply: Read<Answer>) {
  if (reply.kind !== "read")
    return {
      machine,
      unanswered:
        reply.kind === "refused" ? reply.why : `Waiting for ${machine}.`,
    };
  const answer = reply.answer;
  if (answer.kind !== "done")
    return {
      machine,
      unanswered:
        answer.kind === "refused"
          ? answer.refusal.why
          : "The machine has not answered yet.",
    };
  const read = decodeWith(modelOptions, answer.done.options);
  if (read.kind === "refused") return { machine, unanswered: read.why };
  const catalog = offeredProviders(read.value);
  return {
    machine,
    programs: read.value.catalog.entries.map((entry) => {
      const listed = catalog.filter((p) => p.program === entry.name);
      return {
        program: entry.name,
        name: entry.shown,
        on: entry.on,
        providers: listed
          .filter((p) => p.lockable)
          .map(({ id, name, reason, until, defaultAllowed }) => ({
            id,
            name,
            reason,
            until,
            defaultAllowed,
          })),
        models: listed.flatMap((p) =>
          p.models.map((m) => ({ ...m, provider: p.id })),
        ),
      };
    }),
  };
}
