import agent from "../../../roles/agent";
import { loadRole, installRole, type Inventory } from "../runner/role";
export const loadAgent = () => loadRole(agent);
export const installAgent = (
  dir: string,
  inventory: Inventory,
  brief: string,
  pi: boolean,
  visual: boolean,
) =>
  installRole(
    agent,
    dir,
    {
      ...inventory,
      skills: inventory.skills.filter((s) => visual || s.name !== "visual-kit"),
    },
    brief,
    pi,
  );
