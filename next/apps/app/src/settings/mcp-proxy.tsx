import { useCallback, useEffect, useState, type KeyboardEvent } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { isRecord, SettingId, type Answer, type Json, type ListedSetting, type McpProxyServerRow, type McpProxySignInStarted } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton, Press, pressClass, StateDot } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { noticeOf, outcomeOf } from "../outcome"
import type { DeclaredState } from "./declared"
import { Note } from "./note"
import { MARK, ROW } from "./row"

export const MCP_PROXY_SERVERS = SettingId.spelled("mcpProxy.servers")

export const LANDED_LABEL = "Address the sign-in page landed on"

type Called<A> = Promise<A | Refused | Waits>

export type McpProxyCalls = {
  readonly machine: string
  readonly list: () => Called<readonly McpProxyServerRow[]>
  readonly begin: (server: string) => Called<McpProxySignInStarted>
  readonly complete: (key: string, landing: string) => Called<Answer>
  readonly signOut: (server: string) => Called<Answer>
}

export type McpProxyPlace = { readonly kind: "none" } | { readonly kind: "here"; readonly calls: McpProxyCalls }

export const mcpProxyCalls = (client: Client, machine: string): McpProxyCalls => ({
  machine,
  list: () => client.call("mcpProxy.list", { machine }),
  begin: (server) => client.call("mcpProxy.signIn.begin", { machine, server }),
  complete: (key, landing) => client.call("mcpProxy.signIn.complete", { machine, key, landing }),
  signOut: (server) => client.call("mcpProxy.signOut", { machine, server }),
})

type Rows = { readonly kind: "reading" } | { readonly kind: "read"; readonly rows: readonly McpProxyServerRow[] } | { readonly kind: "refused"; readonly why: string }

type SignIn = { readonly server: string; readonly started: McpProxySignInStarted }

const FIELD = cx("h-7 min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

const nameOf = (server: Json): string => (isRecord(server) && typeof server.name === "string" ? server.name : "")

const splitPinned = (words: string): readonly string[] => words.split(/[\s,]+/).filter((one) => one !== "")

const ownServers = (listed: ListedSetting): readonly Json[] => (Array.isArray(listed.setting.value) ? listed.setting.value : [])

const onEnter =
  (go: () => void, cancel: () => void) =>
  (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation()
    if (event.key === "Escape") {
      event.preventDefault()
      cancel()
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      go()
    }
  }

function Landing({ server, started, onLanded, onCancel }: { readonly server: string; readonly started: McpProxySignInStarted; readonly onLanded: (landing: string) => void; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState("")
  const finish = (): void => {
    const landing = draft.trim()
    if (landing === "") return
    setDraft("")
    onLanded(landing)
  }
  return (
    <div className="flex flex-col gap-2 py-2 pl-[22px]" data-mcp-proxy-sign-in={server}>
      <div>
        <a href={started.url} target="_blank" rel="noreferrer" className={cx(pressClass("quiet"), "no-underline")}>
          <Icon name="external" size={14} />
          Open the sign-in page
        </a>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          aria-label={LANDED_LABEL}
          autoComplete="off"
          autoFocus
          placeholder={LANDED_LABEL}
          value={draft}
          className={cx(FIELD, "w-[250px] max-w-full font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint")}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={onEnter(finish, onCancel)}
        />
        <Press kind="primary" icon="check" onClick={finish}>
          Finish signing in
        </Press>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

function Adding({ onAdd, onCancel }: { readonly onAdd: (server: Json) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [name, setName] = useState("")
  const [url, setUrl] = useState("")
  const [pinned, setPinned] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const add = async (): Promise<void> => {
    setNotice(null)
    setNotice(await onAdd({ name: name.trim(), url: url.trim(), pinned: [...splitPinned(pinned)] }))
  }
  const go = (): void => void add()
  return (
    <div className="flex flex-col gap-2 py-2 pl-[22px]" data-mcp-proxy-adding="">
      <div className="flex flex-wrap items-center gap-2">
        <input type="text" aria-label="Server name" placeholder="Name" autoFocus value={name} className={cx(FIELD, "w-[140px]")} onChange={(event) => setName(event.currentTarget.value)} onKeyDown={onEnter(go, onCancel)} />
        <input type="text" aria-label="Server address" placeholder="https://…" value={url} className={cx(FIELD, "w-[260px] font-mono text-fact")} onChange={(event) => setUrl(event.currentTarget.value)} onKeyDown={onEnter(go, onCancel)} />
      </div>
      <input type="text" aria-label="Pinned tools" placeholder="Pinned tools" value={pinned} className={cx(FIELD, "w-[408px] max-w-full font-mono text-fact")} onChange={(event) => setPinned(event.currentTarget.value)} onKeyDown={onEnter(go, onCancel)} />
      <Note notice={notice ?? undefined} />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={go}>
          Add server
        </Press>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

function ServerRow({ row, busy, onSignIn, onSignOut, onRemove }: { readonly row: McpProxyServerRow; readonly busy: boolean; readonly onSignIn: () => void; readonly onSignOut: () => void; readonly onRemove: () => void }) {
  return (
    <div className={cx(ROW, "pl-3")} aria-busy={busy}>
      <StateDot state={row.signedIn ? "resting" : "needs"} size={6} className="" />
      <span className="font-mono">{row.name}</span>
      <span className={cx(MARK, "flex min-w-0 flex-1 flex-col")}>
        <span className="truncate" title={row.url}>
          {row.url}
        </span>
        {row.pinned.length === 0 ? null : (
          <span className="truncate" title={row.pinned.join(", ")}>
            pinned {row.pinned.join(", ")}
          </span>
        )}
      </span>
      <span className={cx(MARK, "whitespace-nowrap")}>{row.signedIn ? "signed in" : "signed out"}</span>
      <Press kind="ghost" icon="external" onClick={onSignIn}>
        {row.signedIn ? "Sign in again" : "Sign in"}
      </Press>
      {row.signedIn ? (
        <Press kind="ghost" icon="undo" onClick={onSignOut}>
          Sign out
        </Press>
      ) : null}
      <IconButton name="trash" label={`Remove ${row.name}`} size={13} box={24} className="" onClick={onRemove} />
    </div>
  )
}

export function McpProxyRows({ listed, state, calls }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly calls: McpProxyCalls }) {
  const [rows, setRows] = useState<Rows>({ kind: "reading" })
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const setting = listed.setting
  const own = ownServers(listed)
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await calls.list())
    setRows(outcome.kind === "answer" ? { kind: "read", rows: outcome.answer } : { kind: "refused", why: outcome.why })
  }, [calls])
  useEffect(() => void read(), [read, setting.value])
  const failed = (why: string | null): boolean => {
    setNotice(why === null ? null : { words: why, tone: "error" })
    return why !== null
  }
  const begin = async (server: string): Promise<void> => {
    setBusy(server)
    const outcome = outcomeOf(await calls.begin(server))
    setBusy(null)
    if (outcome.kind !== "answer") return void failed(outcome.why)
    failed(null)
    setSignIn({ server, started: outcome.answer })
  }
  const complete = async (landing: string): Promise<void> => {
    if (signIn === null) return
    setBusy(signIn.server)
    const refused = failed(noticeOf(await calls.complete(signIn.started.key, landing)))
    setBusy(null)
    if (!refused) setSignIn(null)
    await read()
  }
  const signOut = async (server: string): Promise<void> => {
    setBusy(server)
    failed(noticeOf(await calls.signOut(server)))
    setBusy(null)
    await read()
  }
  const remove = async (server: string): Promise<void> => {
    if (signIn?.server === server) setSignIn(null)
    setNotice(await state.save(setting, own.filter((one) => nameOf(one) !== server)))
  }
  const add = async (server: Json): Promise<Notice | null> => {
    const told = await state.save(setting, [...own, server])
    if (told === null) setAdding(false)
    return told
  }
  return (
    <div data-setting={setting.id} data-mcp-proxy-servers={calls.machine}>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 truncate">{setting.label}</span>
        {adding ? null : (
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add a server
          </Press>
        )}
      </div>
      {rows.kind === "refused" ? (
        <p role="alert" className="m-0 py-1 pl-3 text-meta text-red">
          {rows.why}
        </p>
      ) : null}
      <ul aria-label={setting.label} className="m-0 list-none p-0">
        {(rows.kind === "read" ? rows.rows : []).map((row) => (
          <li key={row.name} data-mcp-proxy-server={row.name} data-mcp-proxy-signed-in={row.signedIn ? "yes" : "no"}>
            <ServerRow row={row} busy={busy === row.name} onSignIn={() => void begin(row.name)} onSignOut={() => void signOut(row.name)} onRemove={() => void remove(row.name)} />
            {signIn?.server === row.name ? <Landing server={row.name} started={signIn.started} onLanded={(landing) => void complete(landing)} onCancel={() => setSignIn(null)} /> : null}
          </li>
        ))}
      </ul>
      <Note notice={notice ?? state.notes.get(setting.id)} />
      {adding ? <Adding onAdd={add} onCancel={() => setAdding(false)} /> : null}
    </div>
  )
}
