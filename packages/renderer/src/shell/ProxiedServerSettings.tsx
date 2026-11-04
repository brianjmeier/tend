import { useState } from "react"

import { cx, IconButton, Link, Press, refusalOf, SecretField, StateDot } from "../../../kit/src/index"
import type { ProxiedServerRow, ProxiedSignInStarted } from "../../../protocol/src/proxied-servers"
import type { TendAgentsPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"

type SignIn = { readonly server: string; readonly started: ProxiedSignInStarted }

/** One machine's proxied MCP servers: whether each is signed in, and the
 *  press that signs it in through the browser. */
export function ProxiedServerSettings({
  machine,
  servers,
  agents,
  phone,
  onChanged,
}: {
  readonly machine: string
  readonly servers: readonly ProxiedServerRow[]
  readonly agents: Pick<TendAgentsPort, "configure" | "beginProxiedSignIn" | "completeProxiedSignIn" | "signOutProxied">
  readonly phone?: boolean
  readonly onChanged: () => void
}) {
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const run = async (key: string, verb: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setBusy(key)
    setFailure(null)
    try {
      await verb()
      return true
    } catch (error) {
      setFailure(refusalOf(error, fallback))
      return false
    } finally {
      setBusy(null)
    }
  }

  const begin = (server: string) => run(`sign-in:${server}`, async () => {
    const started = await agents.beginProxiedSignIn(machine, server)
    setSignIn({ server, started })
    openExternalHref(started.url)
  }, `Tend could not start signing in to ${server}.`)

  const complete = async (landing: string): Promise<boolean> => {
    if (signIn === null) return false
    const done = await run(`sign-in:${signIn.server}`, () => agents.completeProxiedSignIn(machine, signIn.started.key, landing), `Tend could not finish signing in to ${signIn.server}.`)
    if (done) {
      setSignIn(null)
      onChanged()
    }
    return done
  }

  const signOut = (server: string) => void run(`sign-out:${server}`, () => agents.signOutProxied(machine, server), `Tend could not sign out of ${server}.`).then((done) => { if (done) onChanged() })

  const remove = (server: string) => void run(`remove:${server}`, () => agents.configure({ machine, proxied: { [server]: null } }), `Tend could not remove ${server}.`).then((done) => { if (done) onChanged() })

  const row = cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")
  const inset = phone ? "pl-4" : "pl-[22px]"
  const pressSize = phone ? "touch" : "sm"

  if (servers.length === 0) return null
  return (
    <div data-proxied-servers={machine}>
      <div className={cx(row, inset, "text-muted")}>Proxied MCP servers</div>
      {failure === null ? null : <p className={cx("m-0 py-1 text-meta text-red", inset)}>{failure}</p>}
      {servers.map((server) => (
        <div key={server.name} className={inset} data-proxied-server={server.name} data-proxied-signed-in={server.signedIn ? "yes" : "no"}>
          <div className={row}>
            <StateDot state={server.signedIn ? "settled" : "needs"} size={6} />
            <span className="font-mono">{server.name}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-fact text-muted" title={server.url}>{server.url}</span>
            <span className="font-mono text-fact text-muted">{server.signedIn ? "signed in" : "signed out"}</span>
            <Press kind="ghost" size={pressSize} icon="external" busy={busy === `sign-in:${server.name}`} onClick={() => void begin(server.name)}>
              {server.signedIn ? "Sign in again" : "Sign in"}
            </Press>
            {server.signedIn ? (
              <Press kind="ghost" size={pressSize} busy={busy === `sign-out:${server.name}`} onClick={() => signOut(server.name)}>Sign out</Press>
            ) : null}
            <IconButton name="trash" label={`Remove ${server.name}`} size={13} box={24} tone="faint" busy={busy === `remove:${server.name}`} onClick={() => remove(server.name)} />
          </div>
          {signIn?.server === server.name ? (
            <div className={cx("grid gap-2 py-2", phone && "px-4")} data-proxied-sign-in="">
              <Link href={signIn.started.url} variant="accent" onOpen={openExternalHref}>Open the sign-in page</Link>
              <SecretField label="Address the sign-in page landed on" busy={busy !== null} autoFocus onSend={complete} />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
