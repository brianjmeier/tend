import type { ProgramCommand } from "../../../../packages/protocol/src/index";

const PROOF = "registration only, not proof a model read or followed it";

const skillName = (name: string): string =>
  name.startsWith("skill:") ? name.slice("skill:".length) : name;

const namesOf = (
  commands: readonly ProgramCommand[],
  kind: ProgramCommand["kind"],
): readonly string[] =>
  commands
    .filter((command) => command.kind === kind)
    .map((command) => skillName(command.name));

export const skillsLineOf = (
  program: string,
  commands: readonly ProgramCommand[],
): string | null => {
  if (
    commands.length === 0 ||
    commands.some((command) => command.kind === "unsaid")
  )
    return null;
  const tend = namesOf(commands, "tendSkill");
  const own = namesOf(commands, "ownSkill");
  const owned =
    own.length === 0 ? "" : `; ${program}'s own skills: ${own.join(", ")}`;
  if (tend.length > 0)
    return `Guidance this process registered from Tend: ${tend.join(", ")}${owned} — ${PROOF}.`;
  if (own.length > 0)
    return `No Tend-supplied guidance is registered${owned} — ${PROOF}.`;
  return "No skill guidance is registered in this process.";
};
