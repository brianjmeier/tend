import { fieldsOf } from "../fields"
import { personalHome } from "../home"
import { configAt, parentsOf, remoteMcps, type McpWorld, type NativeMcps } from "../mcp"
import { HOME } from "./launch"

const isTrusted = async (world: McpWorld, primary: string, cwd: string) => {
  const trust = await configAt(world, `${primary}/trust.json`)
  const folder = await world.files.canonicalize(cwd).catch(() => cwd)
  const decision = parentsOf(folder).reverse().map((path) => trust[path]).find((value) => typeof value === "boolean")
  if (decision !== undefined) return decision
  return (await configAt(world, `${primary}/settings.json`)).defaultProjectTrust === "always"
}

export const piMcps: NativeMcps = async (world, place) => {
  const home = personalHome(HOME, world.env)
  if (home === null) return []
  const user = await configAt(world, `${home.primary}/mcp.json`)
  const personal = remoteMcps(user.mcpServers, "user")
  if (place === null) return personal
  const local = await configAt(world, `${place.cwd}/.pi/mcp.json`)
  if (!local.mcpServers || !await isTrusted(world, home.primary, place.cwd)) return personal
  const project = fieldsOf(local.mcpServers)
  return [...personal.filter(({ name }) => !Object.hasOwn(project, name)), ...remoteMcps(project, "project")]
}
