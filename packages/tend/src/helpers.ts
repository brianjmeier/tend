import type { RoleId } from "../../protocol/src/index";
import type { Role } from "./role";
import type { Base, Toolkit } from "./toolkit";
import { toolkitOf, type CallName, type ToolkitId } from "./ids";
import { baseFor, toolsOf } from "./holding";

const callsIn = (toolkits: readonly Toolkit[]): readonly CallName[] =>
  [...toolkits]
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((one) => toolsOf(one).map((held) => held.call));

const holdsBase = (role: Role, toolkit: Toolkit): boolean => {
  const base = baseFor(role, toolkit);
  return (
    base === true ||
    (base === "withProgramTools" && role.programTools === "all")
  );
};

export const holdingBase = (role: Role, toolkits: Iterable<Toolkit>): Role => ({
  ...role,
  tools: [
    ...role.tools,
    ...callsIn([...toolkits].filter((one) => holdsBase(role, one))),
  ],
});

const holdersOf = (base: Base): string =>
  base === true
    ? "every role"
    : "every role that holds its program's own tools";

export const basePicks = (
  role: Role,
  toolkits: Iterable<Toolkit>,
): readonly string[] => {
  const base = [...toolkits].filter((one) => baseFor(role, one) !== false);
  return role.tools.flatMap((call) =>
    base
      .filter((one) => one.id === toolkitOf(call))
      .map(
        (one) =>
          `${role.id} picks ${call}, and ${one.id} is a base toolkit: ${holdersOf(one.base)} holds all of it without picking it`,
      ),
  );
};

export const baseCarryWords = (role: RoleId, toolkit: Toolkit): string =>
  `${role} carries ${toolkit.id}, and ${toolkit.id} is a base toolkit: ${holdersOf(toolkit.base)} holds all of it without carrying it`;

export const startersOf = (
  toolkits: Iterable<Toolkit>,
  role: RoleId,
): readonly ToolkitId[] =>
  [...toolkits]
    .filter(
      (one) => one.supervises !== null && one.supervises.helpers.includes(role),
    )
    .map((one) => one.id)
    .sort();

export const helperStartWords = (
  role: RoleId,
  starters: readonly ToolkitId[],
): string =>
  `${role} is a helper ${starters.join(" and ")} starts for the Tendies it supervises, so a Tendy or the person never starts it`;

export const notAHelperWords = (supervisor: Toolkit, role: RoleId): string => {
  const helpers = supervisor.supervises?.helpers ?? [];
  const listed =
    helpers.length === 0
      ? "it lists no helpers"
      : `it lists ${helpers.join(", ")}`;
  return `${supervisor.id} starts only the helpers its supervises lists, and ${role} is not one: ${listed}`;
};
