import type { Hook, LaunchPlan, LaunchRefusal } from "./index";

export const invalid = (why: string): LaunchRefusal => ({
  kind: "invalid",
  why,
});

export const missing = (why: string): LaunchRefusal => ({
  kind: "missing",
  why,
});

export const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder.replace(/\/+$/, "")}/`);

const plainFolder = (path: string): boolean =>
  path.startsWith("/") && !path.split("/").includes("..");

export const placesRefusal = (
  plan: LaunchPlan,
  hook: Hook,
): LaunchRefusal | null => {
  if (!plan.mcp.command.startsWith("/"))
    return invalid(
      `Tend's MCP server is named by absolute path, not ${plan.mcp.command}`,
    );
  if (!hook.command.startsWith("/"))
    return invalid(
      `Tend's hook is named by absolute path, not ${hook.command}`,
    );
  if (plan.folder === "/" || plan.cwd === "/") {
    const which = plan.folder === "/" ? "run" : "working";
    return invalid(
      `the ${which} folder cannot be the root (/). Ask Home to check the assigned folders.`,
    );
  }
  if (!plainFolder(plan.folder) || !plainFolder(plan.cwd))
    return invalid(
      "the run's folder and the working folder are absolute paths free of `..`",
    );
  if (inside(plan.folder, plan.cwd) || inside(plan.cwd, plan.folder)) {
    return invalid(
      "Tend can clear the run folder at launch. The run and working folders must be separate, with neither inside the other. Ask Home to check the assigned folders.",
    );
  }
  return null;
};
