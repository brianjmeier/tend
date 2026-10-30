
import { useEffect, useState } from "react"

import { Banner, cx, EmptyState, Icon, IconButton, SecretField, StateDot, Wait } from "../../../kit/src/index"
import type { AgentPolicyHost, AgentPolicyListing } from "../../../protocol/src/agents-wire"
import type { CredentialHost, CredentialListing, CredentialStatus } from "../../../protocol/src/credentials-wire"
import type { TendClientPort } from "../../../protocol/src/client"
import { shortMachine } from "../sessions/names"
import { AccountSettings } from "./AccountSettings"

const NOTHING_LISTED: CredentialListing = { hosts: [], unreachable: [] }
const NO_AGENTS: AgentPolicyListing = { hosts: [], unreachable: [] }
export const READING_WORDS = "Reading the credentials…"

const refusalOf = (error: unknown, fallback: string): string => (error instanceof Error ? error.message : fallback)

const programLabelsOf = (hosts: readonly AgentPolicyHost[]): ReadonlyMap<string, string> =>
  new Map(hosts.flatMap((host) => host.stations.flatMap((station) => station.programs.map((program) => [program.id, program.label] as const))))

const stateWordOf = (row: CredentialStatus): string => (row.entered ? "entered" : "not entered")

export const remoteHostSentence = (machine: string): string =>
  `Entered on ${shortMachine(machine)} itself; only whether each is entered reaches here.`

export function CredentialSettings({
  client,
  phone,
  signInPollMs,
}: {
  readonly client: Pick<TendClientPort, "listCredentials" | "enterCredential" | "agents">
  readonly phone?: boolean
  readonly signInPollMs?: number
}) {
  const [listing, setListing] = useState<CredentialListing>(NOTHING_LISTED)
  const [agents, setAgents] = useState<AgentPolicyListing>(NO_AGENTS)
  const [agentsFailure, setAgentsFailure] = useState<string | null>(null)
  const [hasAnswered, setHasAnswered] = useState(false)
  const [readFailure, setReadFailure] = useState<string | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [entering, setEntering] = useState(false)
  const [enterFailure, setEnterFailure] = useState<string | null>(null)

  const read = () =>
    client.listCredentials().then(
      (answer) => {
        setListing(answer)
        setReadFailure(null)
        setHasAnswered(true)
      },
      (error: unknown) => setReadFailure(refusalOf(error, "Tend could not read the credentials.")),
    )

  const readAgents = () =>
    client.agents.policy().then(
      (answer) => {
        setAgents(answer)
        setAgentsFailure(null)
      },
      (error: unknown) => setAgentsFailure(refusalOf(error, "Tend could not read the agent sign-ins.")),
    )

  useEffect(() => {
    void read()
    void readAgents()
  }, [client])

  const toggle = (name: string) => {
    setEnterFailure(null)
    setOpened((held) => (held === name ? null : name))
  }

  const enter = async (name: string, value: string): Promise<boolean> => {
    setEntering(true)
    setEnterFailure(null)
    try {
      await client.enterCredential(name, value)
      setOpened(null)
      await read()
      return true
    } catch (error) {
      setEnterFailure(refusalOf(error, "Tend could not enter the credential."))
      return false
    } finally {
      setEntering(false)
    }
  }

  const isReading = !hasAnswered && readFailure === null
  const line = phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui"
  const row = cx("flex items-center gap-3 border-b border-line text-ink", line)
  const note = cx("m-0 py-1 text-meta text-muted", phone ? "px-4" : "pl-[22px]")
  const labels = programLabelsOf(agents.hosts)
  const labelOf = (program: string): string => labels.get(program) ?? program
  const credentialsOf = (machine: string) => listing.hosts.find((host) => host.machine === machine)
  const accountsOf = (machine: string) => agents.hosts.find((host) => host.machine === machine)?.accounts ?? []
  const machines = [...new Set([...listing.hosts, ...agents.hosts].map((host) => host.machine))]
    .filter((machine) => (credentialsOf(machine)?.credentials.length ?? 0) > 0 || accountsOf(machine).length > 0)
  const unreachable = [...listing.unreachable, ...agents.unreachable].filter(
    (entry, index, all) => !machines.includes(entry.machineId) && all.findIndex((other) => other.machineId === entry.machineId) === index,
  )
  const isEmpty = machines.length === 0 && unreachable.length === 0

  const credentialRow = (host: CredentialHost, credential: CredentialStatus) => {
    const isOpen = host.local && opened === credential.name
    return (
      <div key={credential.name} className={phone ? "pl-4" : "pl-[22px]"} data-credential-row={credential.name} data-credential-state={stateWordOf(credential)}>
        <div className={row}>
          <StateDot state={credential.entered ? "settled" : "needs"} size={6} />
          <span className="min-w-0 flex-1 truncate font-mono">{credential.name}</span>
          <span className="truncate font-mono text-fact text-muted">{credential.stations.map((station) => station.id).join(", ")}</span>
          <span className="font-mono text-fact text-muted">{stateWordOf(credential)}</span>
          {host.local ? (
            <IconButton
              name="pencil"
              label={`${credential.entered ? "Replace" : "Enter"} ${credential.name}`}
              size={13}
              box={24}
              tone="faint"
              active={isOpen}
              onClick={() => toggle(credential.name)}
            />
          ) : null}
        </div>
        {isOpen ? (
          <div className={cx("grid gap-2", phone ? "px-4 py-2" : "py-2")}>
            <SecretField label={`${credential.name} value`} busy={entering} autoFocus onSend={(words) => enter(credential.name, words)} />
            {enterFailure === null ? null : <Banner tone="lost">{enterFailure}</Banner>}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className={phone ? "" : "px-[10px] py-1"} data-credentials="">
      {readFailure === null ? null : <Banner tone="lost" onRetry={() => void read()}>{readFailure}</Banner>}
      {agentsFailure === null ? null : <Banner tone="lost" onRetry={() => void readAgents()}>{agentsFailure}</Banner>}
      {isReading ? (
        <div className={cx("flex items-center text-muted", line)} data-credentials-reading="">
          <Wait busy size="sm">{READING_WORDS}</Wait>
        </div>
      ) : null}
      {hasAnswered && isEmpty ? <EmptyState icon="leaf">No station declares a credential</EmptyState> : null}
      {machines.map((machine) => {
        const host = credentialsOf(machine)
        const credentials = host?.credentials ?? []
        return (
          <section key={machine} aria-label={machine} data-credential-host={machine}>
            <div className={row}>
              <Icon name="bolt" size={14} className="text-faint" />
              <span className="min-w-0 flex-1 truncate font-mono font-medium">{machine}</span>
              {credentials.length === 0 ? null : (
                <span className="font-mono text-fact text-muted">
                  {credentials.length} {credentials.length === 1 ? "credential" : "credentials"}
                </span>
              )}
            </div>
            {host === undefined || host.local || credentials.length === 0 ? null : <p className={note}>{remoteHostSentence(machine)}</p>}
            {host === undefined ? null : credentials.map((credential) => credentialRow(host, credential))}
            {agents.hosts.some((agentHost) => agentHost.machine === machine) ? (
              <AccountSettings
                machine={machine}
                accounts={accountsOf(machine)}
                programLabel={labelOf}
                agents={client.agents}
                onChanged={() => void readAgents()}
                {...(phone === undefined ? {} : { phone })}
                {...(signInPollMs === undefined ? {} : { pollMs: signInPollMs })}
              />
            ) : null}
          </section>
        )
      })}
      {unreachable.map((entry) => (
        <section key={entry.machineId} aria-label={entry.machineId} data-credential-host={entry.machineId} data-credential-unreachable="">
          <div className={row}>
            <StateDot state="gone" size={6} />
            <span className="min-w-0 flex-1 truncate font-mono font-medium">{entry.machineId}</span>
            <span className="font-mono text-fact text-muted" title={entry.detail}>waiting</span>
          </div>
          <p className={note}>Its settings appear when it answers.</p>
        </section>
      ))}
    </div>
  )
}
