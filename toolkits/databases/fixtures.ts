import { own, type Toolkit } from "tend";

import type { Region } from "../../packages/protocol/src/index";
import board from "../board/index";

export const DATABASES_REGION: Region = {
  id: "databases",
  title: "Databases",
  component: "bound-list",
  source: own("databases.leases"),
};

const withDatabases = (
  toolkit: Toolkit,
  names: readonly string[],
): Toolkit => ({
  ...toolkit,
  components: Object.fromEntries(
    Object.entries(toolkit.components).map(([name, component]) => [
      name,
      names.includes(name)
        ? { ...component, regions: [...component.regions, DATABASES_REGION] }
        : component,
    ]),
  ),
});

export const boardWithDatabases: Toolkit = withDatabases(board, [
  "home",
  "garden",
  "lead",
]);

export const pullRequestWithDatabases = (pr: Toolkit): Toolkit =>
  withDatabases(pr, ["pull-request"]);
