/**
 * The gate's probe of Mermaid's configuration (BD-53): the secured keys as
 * Mermaid holds them after the last render, which is what a source's
 * directive or front matter was left with. It rides behind a lazy import
 * of its own and imports nothing — the harness hands it the loader and
 * the keys — so the entry chunk carries no name of Mermaid's API and the
 * renderer's door is not cut into a chunk of its own.
 */

type Loaded = { mermaidAPI: { getConfig(): unknown } }

export const securedConfig = async (loaded: Promise<Loaded>, keys: readonly string[]): Promise<Record<string, unknown>> => {
  const mermaid = await loaded
  const config = mermaid.mermaidAPI.getConfig() as Record<string, unknown>
  return Object.fromEntries(keys.map((key) => [key, config[key]]))
}
