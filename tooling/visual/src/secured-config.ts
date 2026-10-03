
type Loaded = { mermaidAPI: { getConfig(): unknown } }

export const securedConfig = async (loaded: Promise<Loaded>, keys: readonly string[]): Promise<Record<string, unknown>> => {
  const mermaid = await loaded
  const config = mermaid.mermaidAPI.getConfig() as Record<string, unknown>
  return Object.fromEntries(keys.map((key) => [key, config[key]]))
}
