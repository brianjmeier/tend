import type { Read } from "../serve/index";
import {
  decodeWith,
  modelOptions,
  modelIdentity,
  providerId,
  matchEvidence,
  type Answer,
} from "../../../../packages/protocol/src/index";

// Settings proposals use the same release IDs, account identities and catalog
// evidence that the person sees in the picker. No secrets cross this port.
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
          return connection.offers.map((m) => ({
            id: modelIdentity(entry.name, m, providers.matches, provider),
            name: m.name,
            efforts: m.efforts,
            provider,
            offer: m.id,
            evidence: matchEvidence(m),
          }));
        }),
      };
    }),
  };
}
