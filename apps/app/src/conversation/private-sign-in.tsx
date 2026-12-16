import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { ModalLayer, ModalPanel } from "../kit/modal-layer"
import type { Call } from "../../../../packages/client/src/index"
import type { McpProxyServerRow } from "../../../../packages/protocol/src/index"
import { machineWords } from "../../../../packages/view/src/machines"
import { FIELD } from "../kit/field"
import { GlyphPress } from "../kit/glyph-press"
import { cx, Icon } from "../kit/icons"
import { Loader } from "../kit/loader"
import { labelledPress, Press } from "../kit/primitives"
import { useCover } from "../kit/use-overlay-focus"
import { noticeOf } from "../outcome"
import { mcpProxyCalls, SECRET_LABEL, useMcpSignIn, type McpProxyCalls } from "../settings/mcp-proxy"
import { useMcpProxyRows } from "../settings/use-mcp-proxy-rows"

const TITLE = "Private MCP sign-in"

function Connect({ row, calls, read }: { readonly row: McpProxyServerRow; readonly calls: McpProxyCalls; readonly read: () => Promise<void> }) {
  const [secret, setSecret] = useState("")
  const [editing, setEditing] = useState(row.secret.kind === "missing")
  const [saving, setSaving] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  const signIn = useMcpSignIn(calls, setWhy, read)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const save = async () => {
    if (saving || secret.trim() === "" || row.signIn.kind !== "brought") return
    setSaving(true)
    setWhy(null)
    setSecret("")
    try {
      const failure = noticeOf(await calls.keep(row.name, secret.trim(), { url: row.url, signIn: row.signIn }))
      if (!active.current) return
      if (failure !== null) return setWhy(failure)
      setEditing(false)
      await signIn.begin(row)
      if (active.current) await read()
    } catch {
      if (active.current) setWhy("Couldn’t confirm the client secret was saved. Check this server in Settings.")
    } finally {
      if (active.current) setSaving(false)
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <p className="m-0 font-mono text-fact text-muted">{row.url}</p>
      {row.signIn.kind === "brought" && <p className="m-0 text-meta text-muted">Client ID <span className="font-mono text-ink">{row.signIn.clientId}</span></p>}
      {editing ? (
        <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void save() }}>
          <label className="flex flex-col gap-1 text-ui font-medium">{SECRET_LABEL}
            <input type="password" autoComplete="new-password" spellCheck={false} autoFocus className={cx(FIELD, "h-10! w-full!")} value={secret} disabled={saving} onChange={event => setSecret(event.currentTarget.value)} />
          </label>
          <p className="m-0 text-meta text-muted">Tend saves this secret outside the conversation. Every Tendy on this machine can use the connection.</p>
          <button type="submit" className={cx(labelledPress("primary"), "min-h-10")} disabled={saving || !secret.trim()}>
            {saving ? <Loader /> : <Icon name="key" size={14} />}{saving ? "Saving…" : "Save and sign in"}
          </button>
        </form>
      ) : (
        <>
          {signIn.landing(row.name)}
          {(signIn.flow.kind !== "waiting" || why !== null) && (
            <div className="flex flex-wrap items-center gap-2">
              {row.signedIn && <span className="text-meta text-accent-text">Signed in</span>}
              {signIn.button(row)}
              {!signIn.busy && row.secret.kind === "kept" && <Press kind="quiet" icon="key" onClick={() => { signIn.cancel(); setWhy(null); setEditing(true) }}>Replace client secret</Press>}
            </div>
          )}
        </>
      )}
      {why !== null && <p role="alert" className="m-0 text-meta text-red">{why}</p>}
    </div>
  )
}

function Panel({ calls, close }: { readonly calls: McpProxyCalls; readonly close: () => void }) {
  const cover = useCover("select, input, button", close)
  const { rows, read } = useMcpProxyRows(calls, calls.machine)
  const [name, setName] = useState<string | null>(null)
  const servers = rows.kind === "read" ? rows.rows : []
  const suggested = servers.find(one => one.secret.kind === "missing") ?? servers.find(one => !one.signedIn) ?? servers[0]
  const row = servers.find(one => one.name === name) ?? suggested
  useEffect(() => {
    if (row) setName(row.name)
  }, [row])
  return createPortal(
    <ModalLayer dismiss={close} {...cover} className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim p-4"
      onKeyDown={event => { event.stopPropagation(); cover.onKeyDown(event) }}
      onPaste={event => event.stopPropagation()} onDrop={event => { event.stopPropagation(); event.preventDefault() }}>
      <ModalPanel role="dialog" aria-label={TITLE} aria-modal="true" className="flex max-h-[90dvh] w-full max-w-[430px] flex-col gap-3 overflow-y-auto rounded-card bg-surface p-5 text-ink shadow-pop" onClick={event => event.stopPropagation()}>
        <div className="flex items-center gap-2 text-accent-text">
          <Icon name="key" size={18} />
          <h2 className="m-0 min-w-0 flex-1 text-pane-title font-semibold text-ink">{TITLE}</h2>
          <GlyphPress glyph="x" look="action" words="Close private sign-in" keys={null} current={false} disabled={false} onPress={close} />
        </div>
        <div className="text-meta text-muted">Machine · {calls.machine === "local" ? "This computer" : machineWords(calls.machine)}</div>
        {rows.kind === "reading" && <span role="status" className="flex items-center gap-2 text-ui"><Loader />Loading servers…</span>}
        {rows.kind === "refused" && <p role="alert" className="m-0 text-ui text-red">{rows.why}</p>}
        {rows.kind === "read" && !row && <p className="m-0 text-ui">Add an MCP server under Settings → Machines first.</p>}
        {row && <>
          <label className="flex flex-col gap-1 text-ui font-medium">MCP server
            <select className={cx(FIELD, "h-10! w-full!")} value={row.name} onChange={event => setName(event.currentTarget.value)}>
              {servers.map(server => <option key={server.name} value={server.name}>{server.name}</option>)}
            </select>
          </label>
          <Connect key={JSON.stringify([calls.machine, row.name, row.url, row.signIn])} row={row} calls={calls} read={read} />
        </>}
      </ModalPanel>
    </ModalLayer>, document.body,
  )
}

export function PrivateSignIn({ call, machine }: { readonly call: Call; readonly machine: string }) {
  const [open, setOpen] = useState(false)
  const calls = useMemo(() => mcpProxyCalls(call, machine), [call, machine])
  return <>
    <GlyphPress glyph="key" look="square" words={TITLE} keys={null} current={open} disabled={false} onPress={() => setOpen(true)} />
    {open && <Panel calls={calls} close={() => setOpen(false)} />}
  </>
}
