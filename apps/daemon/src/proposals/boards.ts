import {
  regionOf,
  regionWords,
  shownRegions,
  type Answer,
  type BoardChanged,
  type Proposal,
  type Region,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { Boards } from "../boards/index";
import type { Doc } from "../state/index";
import { decidedBy, type Choice, type Source } from "./index";

type Garden = { readonly id: TendyId; readonly name: string };

export const WENT_WITH_EARLIER = (region: string): string =>
  `The change to “${region}” applies only after the proposals waiting before it, and one of those was dropped, so it went with it.`;

const answerOf = (changed: BoardChanged, proposal: string): Answer =>
  changed.kind === "changed"
    ? done("proposal", proposal)
    : refused("invalid", changed.reasons.join(" "));

const said = (
  proposal: Proposal,
  garden: string,
  name: string,
): Pick<Choice, "question" | "yes" | "no"> => {
  const edit = proposal.edit;
  if (edit.kind === "add")
    return {
      question: `Add “${name}” to ${garden}'s board?`,
      yes: { label: "Add", consequence: `“${name}” stays on the board.` },
      no: { label: "Drop", consequence: `“${name}” goes from the board.` },
    };
  return {
    question: `Remove “${name}” from ${garden}'s board?`,
    yes: { label: "Remove", consequence: `“${name}” goes from the board.` },
    no: { label: "Keep", consequence: `“${name}” stays.` },
  };
};

export const regionsProposed = (
  layouts: Pick<Boards, "kept" | "keep" | "drop">,
  gardens: () => readonly Garden[],
  doc: () => Doc,
): Source => {
  // Resume reads every Tendy's proposals in turn. Share the scan only for
  // the same document and live roster, without keeping either snapshot alive.
  type Index = ReadonlyMap<string, readonly Choice[]>;
  const indexed = new WeakMap<Doc, WeakMap<readonly Garden[], Index>>();

  return async (tendy) => {
    const now = doc();
    const live = gardens();
    const previous = indexed.get(now)?.get(live);
    if (previous) return previous.get(tendy) ?? [];

    const byTendy = new Map<string, Choice[]>();
    for (const garden of live) {
      const board = layouts.kept(garden.id);
      if (board === null || board.proposals.length === 0) continue;
      const regions: readonly Region[] = shownRegions(board);
      const named = (id: string): string => {
        const found = regions.find((one) => one.id === id);
        return found === undefined ? id : regionWords(found);
      };
      const subject = { kind: "tendy", tendy: garden.id } as const;
      const waits = (id: string): boolean =>
        layouts.kept(garden.id)?.proposals.some((one) => one.id === id) ??
        false;
      for (const proposal of board.proposals) {
        if (proposal.by.kind !== "tendy") continue;
        const name =
          proposal.edit.kind === "add"
            ? regionWords(proposal.edit.region)
            : named(regionOf(proposal.edit));
        const choices = byTendy.get(proposal.by.tendy) ?? [];
        choices.push({
          ...said(proposal, garden.name, name),
          generation: null,
          tells: true,
          settings: null,
          decide: async (yes) => {
            if (waits(proposal.id))
              return decidedBy(
                answerOf(
                  yes
                    ? await layouts.keep(subject, proposal.id)
                    : await layouts.drop(subject, proposal.id),
                  proposal.id,
                ),
              );
            return decidedBy(
              yes
                ? refused("invalid", WENT_WITH_EARLIER(name))
                : done("proposal", proposal.id),
            );
          },
        });
        byTendy.set(proposal.by.tendy, choices);
      }
    }
    indexed.set(now, new WeakMap([[live, byTendy]]));
    return byTendy.get(tendy) ?? [];
  };
};
