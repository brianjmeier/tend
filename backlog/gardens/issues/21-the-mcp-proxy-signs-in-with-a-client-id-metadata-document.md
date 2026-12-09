ID: GDN-21
Status: needs-triage
Type: feature
Created: 2026-12-09
Project: gardens
Spec: [Gardens](../README.md)

# The MCP proxy signs in with a client ID metadata document where a server takes one

**Why**: On 9 Dec Brian asked for a check of whether other agent apps have an MCP proxy like Tend's, then said "files tickets for all 3" about what the check found. Codex, Factory, ToolHive and Claude Code all try a client ID metadata document (CIMD) before they register a client. The MCP authorization spec of 25 Nov 2025 prefers CIMD and keeps dynamic registration only for compatibility. Tend's proxy has two ways to sign in. It registers itself, or it uses a client the person brings (`clientMetadataOf`, `apps/daemon/src/mcp-proxy/index.ts:222`). A server that only takes CIMD therefore makes the person register an app by hand before Tend can sign in.

**What**:
- A server that offers CIMD (`client_id_metadata_document_supported` in its metadata) is signed in with Tend's document. One that does not is signed in by registration, as today. A brought client is used whenever the person set one.
- The document is served over HTTPS at a path that is not the root, which is what `clientMetadataUrl` in `@modelcontextprotocol/client` 2.2.0 asks for. It names Tend and the proxy's loopback callback, `http://127.0.0.1:7253/tend/mcp-proxy/signed-in`.
- A server that refuses every way Tend has says which ways it tried, in words.

**What stays the person's**: where the document lives. Tend's own site, or a document each person hosts.

**How it is proved**: The proxy's invented server is run in three versions. One offers CIMD and checks the document it fetches. One offers only registration. One refuses both. The first signs in by CIMD, the second by registration, and the third is refused with words that name both.

**Ref**: AFTER-197 (a server may bring its own client), GDN-12. The MCP spec's authorization page (2025-11-25) and Client Best Practices page; ToolHive's remote auth (CIMD, then registration, then a brought client) is the same order.
