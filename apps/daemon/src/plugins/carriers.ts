import type {
  LockLine,
  RoleId,
  ToolkitId,
} from "../../../../packages/protocol/src/index";
import type { KeptCarry } from "../../../../packages/tend/src/holding";
import { toolkitOf } from "../../../../packages/tend/src/ids";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import type { Registry } from "../registry/index";

export type Garden = {
  readonly entry: Pick<RosterEntry, "id" | "name" | "role">;
  readonly kept: readonly KeptCarry[];
};

export const carriersIn = (
  code: Pick<Registry, "role" | "roles" | "toolkit">,
  gardens: readonly Garden[],
  line: Pick<LockLine, "name" | "toolkits" | "roles">,
): readonly string[] => {
  const toolkitName = (id: ToolkitId): string => code.toolkit(id)?.name ?? id;
  const roleName = (id: RoleId): string =>
    code.roles().find((role) => role.id === id)?.name ?? id;
  const own = code.roles().flatMap((info) => {
    const role = code.role(info.id);
    if (role === null || line.roles.includes(info.id)) return [];
    const carried = line.toolkits.filter(
      (id) =>
        role.carries.includes(id) ||
        role.tools.some((call) => toolkitOf(call) === id),
    );
    return carried.map(
      (id) =>
        `The role ${info.name} carries ${toolkitName(id)} in its own tools.`,
    );
  });
  const kept = gardens.flatMap(({ entry, kept }) =>
    kept
      .filter(
        (one) => one.at === entry.id && line.toolkits.includes(one.toolkit),
      )
      .map(
        (one) =>
          `In the garden ${entry.name}, ${roleName(one.role)} carries ${toolkitName(one.toolkit)}.`,
      ),
  );
  const running = gardens
    .filter(({ entry }) => line.roles.includes(entry.role))
    .map(
      ({ entry }) =>
        `The Tendy ${entry.name} runs on the role ${roleName(entry.role)}, which ${line.name} brings.`,
    );
  return [...own, ...kept, ...running];
};
