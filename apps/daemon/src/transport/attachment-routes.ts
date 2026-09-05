import { readBoundedBody } from "../../../../packages/protocol/src/bounded-body"
import { REQUEST_BODY_BOUND } from "../../../../packages/protocol/src/request-limits"
import { ATTACHMENT_ROUTE_PREFIX } from "../../../../packages/protocol/src/attachment-wire"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { createTerminalAttachments } from "../sessions/terminal-attachments"

export const createAttachmentRoutes = (options: Parameters<typeof createTerminalAttachments>[0]) => {
  const attachments = createTerminalAttachments(options)
  return {
    stop: attachments.stop,
    answer: async (request: Request, pathname: string, owner?: string): Promise<Response> => {
      if (owner === undefined) return new Response(null, { status: 403 })
      if (request.method !== "POST") return new Response(null, { status: 405 })
      const operation = pathname.slice(ATTACHMENT_ROUTE_PREFIX.length)
      if (!["open", "write", "resize", "close"].includes(operation)) return new Response(null, { status: 404 })
      const read = await readBoundedBody(request, REQUEST_BODY_BOUND)
      if (read.kind !== "read") return new Response(null, { status: read.kind === "too-large" ? 413 : 400 })
      try {
        const body: unknown = JSON.parse(new TextDecoder().decode(read.bytes))
        if (!isRecord(body) || typeof body.id !== "string") throw new Error("An attachment lease is required.")
        const allowed = operation === "open" ? ["id", "sessionId", "rows", "cols"]
          : operation === "write" ? ["id", "bytes"] : operation === "resize" ? ["id", "rows", "cols"] : ["id"]
        if (Object.keys(body).some(key => !allowed.includes(key))) throw new Error("The attachment request has unknown fields.")
        if (operation === "open") {
          if (typeof body.sessionId !== "string" || typeof body.rows !== "number" || typeof body.cols !== "number") {
            throw new Error("A session and terminal size are required.")
          }
          const stream = await attachments.open(owner, { id: body.id, sessionId: body.sessionId, rows: body.rows, cols: body.cols }, request.signal)
          return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } })
        }
        if (operation === "write") attachments.write(owner, body.id, body.bytes)
        else if (operation === "resize") attachments.resize(owner, body.id, body.rows, body.cols)
        else await attachments.close(owner, body.id)
        return new Response(null, { status: 204 })
      } catch (error) {
        return Response.json({ error: { message: error instanceof Error ? error.message : "The terminal attachment failed." } }, { status: 400 })
      }
    },
  }
}
