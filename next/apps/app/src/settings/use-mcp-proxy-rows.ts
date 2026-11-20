import { useCallback, useEffect, useState } from "react"

import type { Json, McpProxyServerRow } from "../../../../packages/protocol/src/index"
import { outcomeOf } from "../outcome"
import type { McpProxyCalls } from "./mcp-proxy"

export type Rows = { readonly kind: "reading" } | { readonly kind: "read"; readonly rows: readonly McpProxyServerRow[] } | { readonly kind: "refused"; readonly why: string }

export const useMcpProxyRows = (calls: McpProxyCalls, value: Json): { readonly rows: Rows; readonly read: () => Promise<void> } => {
  const [rows, setRows] = useState<Rows>({ kind: "reading" })
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await calls.list())
    setRows(outcome.kind === "answer" ? { kind: "read", rows: outcome.answer } : { kind: "refused", why: outcome.why })
  }, [calls])
  useEffect(() => void read(), [read, value])
  return { rows, read }
}
