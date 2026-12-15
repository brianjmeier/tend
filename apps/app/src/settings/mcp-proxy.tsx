import { useState, type KeyboardEvent } from "react"

import type { Call, Refused, Waits } from "../../../../packages/client/src/index"
import { isRecord, MCP_PROXY_REDIRECT_URL, mcpProxyServersIn, mcpProxyServersRead, SettingId, valueAt, type Answer, type Json, type ListedSetting, type McpProxyClientTarget, type McpProxySecret, type McpProxyServer, type McpProxyServerRow, type McpProxySignInStarted, type McpProxyToolListed } from "../../../../packages/protocol/src/index"
import type { ToolsRead } from "../../../../packages/view/src/item-fields"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import { Press, pressClass } from "../kit/primitives"
import { Status } from "../kit/status"
import type { Notice } from "../kit/refusal"
import { noticeOf, outcomeOf } from "../outcome"
import type { DeclaredState } from "./use-declared"
import { offersOf, type RowAt } from "./row-at"
import { FieldSaid, ItemEntry, NO_EXTRA, NOTHING_FIXED, toolsRead, type Fixed, type ItemExtra } from "./item-entry"
import { Opener, useFocusBack } from "./focus-back"
import { Note } from "./note"
import { MARK } from "./row"
import { RecordLine, Records, RemovePress } from "../kit/records"
import { useMcpProxyRows } from "./use-mcp-proxy-rows"
import { OutsideLink } from "../transcript/outside-link"

export const MCP_PROXY_SERVERS = SettingId.spelled("mcpProxy.servers")

export const LANDED_LABEL = "Address the sign-in page landed on"

export const SECRET_LABEL = "Client secret"

const NO_SECRET_TYPED = "Paste the secret the client's app was given."

type Called<A> = Promise<A | Refused | Waits>

export type McpProxyCalls = {
  readonly machine: string
  readonly list: () => Called<readonly McpProxyServerRow[]>
  readonly tools: (server: string) => Called<readonly McpProxyToolListed[]>
  readonly begin: (server: string) => Called<McpProxySignInStarted>
  readonly complete: (key: string, landing: string) => Called<Answer>
  readonly signOut: (server: string) => Called<Answer>
  readonly keep: (server: string, secret: string, expected: McpProxyClientTarget) => Called<Answer>
}

export type McpProxyPlace = { readonly kind: "none" } | { readonly kind: "here"; readonly calls: McpProxyCalls }

export const mcpProxyCalls = (call: Call, machine: string): McpProxyCalls => ({
  machine,
  list: () => call("mcpProxy.list", { machine }),
  tools: (server) => call("mcpProxy.tools", { machine, server }),
  begin: (server) => call("mcpProxy.signIn.begin", { machine, server }),
  complete: (key, landing) => call("mcpProxy.signIn.complete", { machine, key, landing }),
  signOut: (server) => call("mcpProxy.signOut", { machine, server }),
  keep: (server, secret, expected) => call("mcpProxy.client.keep", { machine, server, secret, expected }),
})

const UNSAVED: ToolsRead = { kind: "unsaved" }

type SignIn = { readonly server: string; readonly started: McpProxySignInStarted }

type Opened = { readonly kind: "closed" } | { readonly kind: "adding" } | { readonly kind: "editing"; readonly server: string }

const CLOSED: Opened = { kind: "closed" }

const NAMED: readonly Fixed[] = [{ path: ["name"], why: "Its sign-in is kept by this name: to rename it, remove it and add it again." }]


const nameOf = (server: Json): string => (isRecord(server) && typeof server.name === "string" ? server.name : "")

const asList = (value: Json): readonly Json[] => (Array.isArray(value) ? value : [])

const ownServers = (listed: ListedSetting): readonly Json[] => asList(mcpProxyServersRead(listed.setting.value))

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
        <OutsideLink href={started.url} className={cx(pressClass("quiet"), "no-underline")}>
          <Icon name="external" size={14} />
          Open the sign-in page
        </OutsideLink>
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

const brings = (server: Json): boolean => valueAt(server, ["signIn", "kind"]) === "brought"

const SECRET_FIELD = cx(FIELD, "w-[250px] max-w-full font-mono text-fact")

type Keys = ((event: KeyboardEvent<HTMLInputElement>) => void) | null

function SecretInput({ value, onChange, keys, drawn }: { readonly value: string; readonly onChange: (value: string) => void; readonly keys: Keys; readonly drawn: string }) {
  return <input type="password" aria-label={SECRET_LABEL} autoComplete="new-password" value={value} className={drawn} onChange={(event) => onChange(event.currentTarget.value)} onKeyDown={keys ?? undefined} />
}

function SecretField({ value, said, onChange }: { readonly value: string; readonly said: string | null; readonly onChange: (value: string) => void }) {
  return (
    <div data-field="secret" className="flex flex-wrap items-center gap-2 text-meta text-muted">
      <span className="w-[88px] break-words">{SECRET_LABEL}</span>
      <SecretInput value={value} onChange={onChange} keys={null} drawn={cx(FIELD, "flex-1")} />
      {said === null ? null : <FieldSaid words={said} />}
    </div>
  )
}

type ShownSecret = Exclude<McpProxySecret, { readonly kind: "unasked" }>

const secretWords = (secret: ShownSecret): string => {
  if (secret.kind === "missing") return "no client secret kept"
  if (secret.sentTo === null) return "client secret kept"
  return `client secret kept, sent only to ${secret.sentTo}`
}

function SecretLine({ secret, onKeep }: { readonly secret: ShownSecret; readonly onKeep: (secret: string) => Promise<string | null> }) {
  const kept = secret.kind === "kept"
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [said, setSaid] = useState<string | null>(null)
  const close = (): void => {
    setOpen(false)
    setDraft("")
    setSaid(null)
  }
  const typed = (value: string): void => {
    setSaid(null)
    setDraft(value)
  }
  const keep = async (): Promise<void> => {
    if (draft.trim() === "") return setSaid(NO_SECRET_TYPED)
    const why = await onKeep(draft)
    if (why === null) return close()
    setSaid(why)
  }
  return (
    <div data-mcp-proxy-secret={kept ? "kept" : "missing"} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cx(MARK, "break-words")}>{secretWords(secret)}</span>
        {open ? null : (
          <Press kind="ghost" icon={kept ? "pencil" : "plus"} onClick={() => setOpen(true)}>
            {kept ? "Replace the client secret" : "Keep the client secret"}
          </Press>
        )}
      </div>
      {open ? (
        <div data-field="secret" className="flex flex-wrap items-center gap-2">
          <SecretInput value={draft} onChange={typed} keys={onEnter(() => void keep(), close)} drawn={SECRET_FIELD} />
          <Press kind="primary" icon="check" onClick={() => void keep()}>
            Keep the secret
          </Press>
          <Press kind="ghost" icon="x" onClick={close}>
            Cancel
          </Press>
          {said === null ? null : <FieldSaid words={said} />}
        </div>
      ) : null}
    </div>
  )
}

function ServerEnds({ row, onSignIn, onSignOut, onEdit, onRemove }: { readonly row: McpProxyServerRow; readonly onSignIn: () => void; readonly onSignOut: () => void; readonly onEdit: () => void; readonly onRemove: () => void }) {
  return (
    <>
      <Press kind="ghost" icon="external" onClick={onSignIn}>
        {row.signedIn ? "Sign in again" : "Sign in"}
      </Press>
      {row.signedIn ? (
        <Press kind="ghost" icon="undo" onClick={onSignOut}>
          Sign out
        </Press>
      ) : null}
      <Opener name={`server:${row.name}`}>
        <Press kind="ghost" icon="pencil" onClick={onEdit}>
          Edit
        </Press>
      </Opener>
      <RemovePress name={row.name} onRemove={onRemove} />
    </>
  )
}

const emptyWords: Readonly<Record<"read" | "reading" | "refused", string | null>> = { read: "No server is added yet.", reading: "Reading the servers.", refused: null }

export function McpProxyRows({ listed, state, calls, at }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly calls: McpProxyCalls; readonly at: RowAt }) {
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const [opened, setOpened] = useState<Opened>(CLOSED)
  const { root, backTo } = useFocusBack()
  const [secret, setSecret] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const open = (next: Opened) => {
    setSecret("")
    setNotice(null)
    setOpened(next)
  }
  const close = (): void => {
    backTo(opened.kind === "editing" ? `server:${opened.server}` : "add")
    setOpened(CLOSED)
    setSecret("")
  }
  const [busy, setBusy] = useState<string | null>(null)
  const setting = listed.setting
  const control = setting.control
  const own = ownServers(listed)
  const { rows, read } = useMcpProxyRows(calls, setting.value)
  const offers = { ...offersOf(at), toolsOf: async (server: string) => (own.some((one) => nameOf(one) === server) ? toolsRead(await calls.tools(server)) : UNSAVED) }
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
  const saved = async (next: readonly Json[]): Promise<Notice | null> => {
    const told = await state.save(setting, mcpProxyServersRead(next))
    if (told === null) close()
    return told
  }
  const keep = async (server: McpProxyServer, secret: string): Promise<string | null> => {
    const { name, url, signIn } = server
    const why = noticeOf(await calls.keep(name, secret.trim(), { url, signIn }))
    await read()
    return why
  }
  const withSecret: ItemExtra = {
    after: ["signIn", "callback"],
    drawn: (item, tried) => (brings(item) ? <SecretField value={secret} said={tried && secret.trim() === "" ? NO_SECRET_TYPED : null} onChange={setSecret} /> : null),
    refusal: (item) => (brings(item) && secret.trim() === "" ? NO_SECRET_TYPED : null),
  }
  const entry = (name: string | null) => {
    if (control.kind !== "list") return null
    const start = name === null ? control.starts : own.find((one) => nameOf(one) === name)
    if (!isRecord(start)) return null
    const hasClient = brings(start)
    const draft = hasClient ? start : { ...start, signIn: { kind: "registers", clientId: "", callback: MCP_PROXY_REDIRECT_URL } }
    const save = async (server: Json) => {
      const next = name === null ? [...own, server] : own.map((one) => nameOf(one) === name ? server : one)
      if (hasClient || !brings(server)) return saved(next)
      const result = await state.saveResult(setting, mcpProxyServersRead(next))
      if (result.kind === "cancelled") return null
      if (result.kind === "notice") return result.notice
      close()
      const [target] = mcpProxyServersIn([server])
      if (target) failed(await keep(target, secret))
      return null
    }
    return <ItemEntry label={name ?? "New MCP server"} fields={control.fields} fixed={name === null ? NOTHING_FIXED : NAMED} start={draft} extra={hasClient ? NO_EXTRA : withSecret} offers={offers} onSave={save} onCancel={close} />
  }
  return (
    <div ref={root} data-setting={setting.id} data-mcp-proxy-servers={calls.machine}>
      <Records
        name={setting.label}
        mark={null}
        head={
          opened.kind === "adding" ? null : (
            <Opener name="add">
              <Press kind="quiet" icon="plus" onClick={() => open({ kind: "adding" })}>
                Add a server
              </Press>
            </Opener>
          )
        }
        rows={(rows.kind === "read" ? rows.rows : []).map((row) => (
          <RecordLine
            key={row.name}
            marks={{ "data-mcp-proxy-server": row.name, "data-mcp-proxy-signed-in": row.signedIn ? "yes" : "no" }}
            busy={busy === row.name}
            title={<span className="font-mono">{row.name}</span>}
            from={null}
            facts={row.signedIn ? <Status tone="fine" words="signed in" /> : <Status tone="needs" words="signed out" />}
            ends={<ServerEnds row={row} onSignIn={() => void begin(row.name)} onSignOut={() => void signOut(row.name)} onEdit={() => open({ kind: "editing", server: row.name })} onRemove={() => void remove(row.name)} />}
            under={
              <>
                <span className={cx(MARK, "break-words")}>{row.url}</span>
                {row.pinned.length === 0 ? null : <span className={cx(MARK, "break-words")}>{`pinned ${row.pinned.join(", ")}`}</span>}
                {row.signIn.kind === "brought" ? <span className={cx(MARK, "break-words")}>{`client ${row.signIn.clientId}, lands on ${row.signIn.callback}`}</span> : null}
                {row.secret.kind === "unasked" ? null : <SecretLine key={JSON.stringify([calls.machine, row.url, row.signIn])} secret={row.secret} onKeep={(typed) => keep(row, typed)} />}
                {signIn?.server === row.name ? <Landing server={row.name} started={signIn.started} onLanded={(landing) => void complete(landing)} onCancel={() => setSignIn(null)} /> : null}
                {opened.kind === "editing" && opened.server === row.name ? entry(row.name) : null}
              </>
            }
          />
        ))}
        empty={emptyWords[rows.kind]}
      />
      {rows.kind === "refused" ? (
        <p role="alert" className="m-0 py-1 row-inset-3 text-meta text-red">
          {rows.why}
        </p>
      ) : null}
      <Note notice={notice ?? state.notes.get(setting.id) ?? null} />
      {opened.kind === "adding" ? entry(null) : null}
    </div>
  )
}
