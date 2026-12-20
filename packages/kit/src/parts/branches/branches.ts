import { z } from "zod/v4";

import { holdsNamed, lines, part, words } from "../../part";
import { Branch } from "../branch/branch";
import { SIGNED } from "./branches.signature";

export const BRANCH_MODES = ["options", "versions"] as const;

export type BranchMode = (typeof BRANCH_MODES)[number];

export const BRANCHES_MAX = 8;

export const Branches = part({
  name: "Branches",
  description:
    'Forked discussion options ("options") or linear design iterations ("versions") across 2 to 8 Branches, with a Compare toggle to inspect two branches side by side.',
  props: z
    .object({
      name: words,
      mode: z.enum(BRANCH_MODES),
      children: holdsNamed(Branch.name),
    })
    .superRefine((props, context) => {
      if (props.children.length < 2)
        context.addIssue({
          code: "custom",
          message: `Branches holds at least 2 Branch children, and this one holds ${props.children.length}`,
        });
      if (props.children.length > BRANCHES_MAX)
        context.addIssue({
          code: "custom",
          message: `Branches holds at most ${BRANCHES_MAX} Branch children, and this one holds ${props.children.length}`,
        });
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [proposal])',
      'proposal = Branches("Sync retry strategy", "options", [optA, optB])',
      'optA = Branch("Option A · Bounded queue", "Coalesces bursts in memory.", ["recommended", "good"], [Text("Drops stale intermediate writes and keeps latest state."), Press("Use Option A", "check", @Do("Use Option A (bounded coalescing queue) for sync retries."))])',
      'optB = Branch("Option B · Disk WAL", "Zero data loss across crashes.", "trade-off", [Text("Persists every event to disk before sending."), Press("Use Option B", "check", @Do("Use Option B (disk WAL) for sync retries."))])',
    ),
    narrow: true,
  },
});
