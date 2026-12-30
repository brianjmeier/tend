import { z } from "zod/v4";

import { bothWidths, holdsNamed, part, words } from "../../part";
import { diagramOf } from "../diagram/diagram";
import { Edge } from "../edge/edge";
import { Entity } from "../entity/entity";
import { Node } from "../node/node";
import { Pin } from "../pin/pin";
import { SIGNED } from "./migration.signature";

export const MIGRATION_RISKS = ["adds", "changes", "removes"] as const;

export type MigrationRisk = (typeof MIGRATION_RISKS)[number];

export const Migration = part({
  name: "Migration",
  description:
    'A database migration as a diff of its ERD: a name; risk, what it does to what is already there ("adds", "changes" or "removes"); undrawn, a list naming each statement the drawing leaves out, or []; and the drawing, an Entity for each table or enum, a Node for a view or a function, an Edge for each relation and a Pin for what happens to rows or access. Mark what differs on the Entity, on its fields and on the Edge.',
  props: z
    .object({
      name: words,
      risk: z.enum(MIGRATION_RISKS),
      undrawn: z.array(words),
      children: holdsNamed(Entity.name, Node, Edge, Pin),
    })
    .superRefine((props, context) => {
      if (props.children.length === 0 && props.undrawn.length > 0) return;
      const checked = diagramOf(props.children, "erd", "a schema");
      if (checked.kind === "wrong")
        checked.reasons.forEach((message) =>
          context.addIssue({ code: "custom", message }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "plots",
    'plots = Migration("0412_plot_keepers.sql", "removes", ["DO block"], [plot, keeper, tends, rows])',
    'plot = Entity("plot", "plots", [["keeper_id", "uuid", "FK", "added"], ["size", "int → bigint", "", "changed"], ["owner_name", "", "", "removed"], ["other columns", "unchanged", ""]], "", "changed")',
    'keeper = Entity("keeper", "keepers", [["id", "uuid", "PK"], ["name", "text", ""]], "", "added")',
    'tends = Edge("plot", "keeper", "keeper_id", "solid", "", "added")',
    'rows = Pin("plot", "!", "Every row is rewritten.", "warn")',
  ),
});
