import type { TendClientPort } from "../../../packages/protocol/src/client"

export const OWNED_TAILWIND_VIEWS = ["backlog", "day", "retrospective", "tunnels", "workers", "qa-source"] as const
export type AuditViewStylePolicy = { kind: "complete-host-tailwind"; stationIds: readonly string[]; cssHref: string; cssSha256: string; nativeIsolationClaim: false }

const jsString = (value: string) => JSON.stringify(value).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")

export function splitFrameworkStylePrefix(bundle: string) {
  const lines = bundle.split("\n", 13)
  const keyHead = "  const key = Symbol.for("
  const cssHead = "    sheet.replaceSync("
  if (!lines[1]?.startsWith(keyHead) || !lines[1].endsWith(")") || !lines[4]?.startsWith(cssHead) || !lines[4].endsWith(")")) throw new Error("Owned QA style port: unknown framework style-prefix version")
  const key: unknown = JSON.parse(lines[1].slice(keyHead.length, -1))
  const css: unknown = JSON.parse(lines[4].slice(cssHead.length, -1))
  if (typeof key !== "string" || !/^tend\.view\.styles\.[0-9a-f]{64}$/.test(key) || typeof css !== "string") throw new Error("Owned QA style port: invalid framework style-prefix literals")
  const expected = ["{", `  const key = Symbol.for(${jsString(key)})`, "  if (globalThis[key] === undefined) {", "    const sheet = new globalThis.CSSStyleSheet()", `    sheet.replaceSync(${jsString(css)})`, "    globalThis.document.adoptedStyleSheets = [", "      ...globalThis.document.adoptedStyleSheets,", "      sheet,", "    ]", "    globalThis[key] = true", "  }", "}"].join("\n") + "\n"
  if (!bundle.startsWith(expected)) throw new Error("Owned QA style port: framework style-prefix bytes do not match the declared version")
  return { prefix: expected, css, key, authored: bundle.slice(expected.length) }
}

export function adaptAuditViewStyles(client: TendClientPort, policy?: AuditViewStylePolicy): TendClientPort {
  if (!policy) return client
  if (policy.kind !== "complete-host-tailwind" || policy.nativeIsolationClaim !== false || JSON.stringify([...policy.stationIds].sort()) !== JSON.stringify([...OWNED_TAILWIND_VIEWS].sort())) throw new Error("Owned QA style port: only the six declared Tailwind-only fixture IDs are accepted")
  return { ...client, fetchViewBundle: async href => {
    const bundle = await client.fetchViewBundle(href)
    const parts = href.split("/")
    if (parts.length !== 5 || parts[1] !== "v1" || parts[2] !== "views" || !policy.stationIds.includes(parts[3]!)) return bundle
    return splitFrameworkStylePrefix(bundle).authored
  } }
}
