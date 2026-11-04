/** The operation a station grants for its session to reach the MCP servers
 *  Tend proxies: on `@tool` it reaches every proxied tool and lists
 *  proxied.search and proxied.describe; on a `<server>.<tool>` name it
 *  reaches that tool alone, listed in the session's tools. */
export const PROXIED_CALL = "proxied.call"

export const PROXIED_TOOLS_GRANT = Object.freeze({ operations: Object.freeze([PROXIED_CALL]), resources: Object.freeze(["@tool"]) })
