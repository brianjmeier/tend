import type {
  Answer,
  MachineEntry,
  MachineReach,
} from "../../../protocol/src/index";
import { done, refused } from "../answers";
import { reachWords } from "../machines";

// lacks names the calls a linked machine on an older Tend does not know, so it answers them as unknown tools.
export type Linked =
  | {
      readonly kind: "answers";
      readonly held: readonly string[];
      readonly lacks: readonly string[];
    }
  | { readonly kind: "hangs" }
  | { readonly kind: "silent"; readonly reach: MachineReach };

// home is the machine the links run from: a linked machine sees only itself and home, as a linked daemon does.
export const linkedEntries = (
  here: string,
  links: ReadonlyMap<string, Linked>,
  home: string,
): readonly MachineEntry[] => [
  {
    kind: "here",
    machine: here,
    newHome: { kind: "offered" },
    unreached: null,
  },
  ...(here === home
    ? [...links].map(([machine, linked]): MachineEntry =>
        linked.kind === "silent"
          ? {
              kind: "notConnected",
              machine,
              lastConnected: null,
              reach: linked.reach,
              redials: true,
            }
          : { kind: "connected", machine },
      )
    : [{ kind: "connected" as const, machine: home }]),
];

export const neverAnswers = (): Promise<Answer> =>
  new Promise<Answer>(() => {});

export const heldAnswer = (held: readonly string[] | string): Answer =>
  typeof held === "string" ? refused("unreachable", held) : done("held", held);

export const linkedHeld = async (
  links: ReadonlyMap<string, Linked>,
  machine: string,
  chosen: readonly string[],
): Promise<Answer> => {
  const linked = links.get(machine);
  if (linked === undefined)
    return heldAnswer(`${machine} is not a machine the person linked`);
  if (linked.kind === "hangs") return neverAnswers();
  return heldAnswer(
    linked.kind === "answers"
      ? [...linked.held, ...chosen]
      : reachWords(linked.reach),
  );
};
