import type { Read } from "../serve/index";
import {
  decodeWith,
  modelOptions,
  isProgramDefault,
  modelIdentity,
  providerId,
  matchEvidence,
  listingOf,
  servedBy,
  type Answer,
} from "../../../../packages/protocol/src/index";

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
  const { providers, catalog } = read.value;
  return {
    machine,
    programs: catalog.entries.map((entry) => {
      const connections = providers.connections.filter(
        (c) => c.account.program === entry.name,
      );
      return {
        program: entry.name,
        name: entry.shown,
        on: entry.on,
        accounts: connections.map((c) => c.account.credential),
        models: connections.flatMap((connection) => {
          const provider = providerId(machine, connection);
          return connection.offers
            .filter((m) => !isProgramDefault(m))
            .map((m) => ({
              id: modelIdentity(entry.name, m, providers.matches, provider),
              name: m.name,
              servedBy: servedBy(m.id),
              efforts: m.efforts,
              provider: listingOf(provider, m),
              offer: m.id,
              evidence: matchEvidence(m),
            }));
        }),
      };
    }),
  };
}
