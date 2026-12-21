import { decodeWith, flag, list, struct, text, union, type Tend } from "tend";
export type Linked =
  | {
      readonly kind: "answers";
      readonly name: string;
      readonly machine: string;
      readonly yours: boolean;
      readonly held: readonly string[];
    }
  | {
      readonly kind: "silent";
      readonly name: string;
      readonly machine: string;
      readonly yours: boolean;
      readonly why: string;
    };

const linkedShape = struct<{ readonly machines: readonly Linked[] }>({
  machines: list(
    union<Linked>({
      answers: { name: text, machine: text, yours: flag, held: list(text) },
      silent: { name: text, machine: text, yours: flag, why: text },
    }),
  ),
});

export const linkedPeers = async (
  tend: Tend,
): Promise<
  { kind: "read"; peers: readonly Linked[] } | { kind: "unread"; why: string }
> => {
  const answered = await tend.call("garden.machines", {});
  const listed =
    answered.kind === "done"
      ? decodeWith(linkedShape, answered.done)
      : {
          kind: "refused" as const,
          why:
            answered.kind === "refused"
              ? answered.refusal.why
              : `it answered ${answered.kind}`,
        };
  if (listed.kind !== "decoded")
    return {
      kind: "unread",
      why: `the linked machines cannot be listed: ${listed.why}`,
    };
  return {
    kind: "read",
    peers: listed.value.machines.filter((row) => !row.yours),
  };
};
