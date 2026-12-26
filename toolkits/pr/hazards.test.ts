import { expect, test } from "bun:test";

import { matches } from "./hazards";
import { DEFAULT_RULINGS } from "./rulings";

test("the paths Tend watches by default find migrations and infrastructure at any depth, and nothing named alike", () => {
  const spotted = (path: string): boolean =>
    DEFAULT_RULINGS.hazardPaths.some((glob) => matches(glob, path));
  expect({
    hazards: [
      "migrations/1.sql",
      "packages/db/migrations/2026/1.sql",
      "infra/main.tf",
      "Pulumi.prod.yaml",
      "deploy/k8s/web.yaml",
      "src/Shop/Migrations/20260101_Lids.cs",
      "db/migrate/20260101_add_lids.rb",
      "alembic/versions/1a2b_lids.py",
      "INFRA/MAIN.TF",
    ].filter(spotted).length,
    others: [
      "src/migrations.ts",
      "docs/helm.md",
      "src/main.tfx",
      "k8s.yaml",
    ].filter(spotted),
  }).toEqual({ hazards: 9, others: [] });
});
