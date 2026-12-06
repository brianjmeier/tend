import { useCallback, useMemo } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { placeWordsOf, type BuildId, type From, type ListedSetting, type TendyId } from "../../../../../../packages/protocol/src/index"
import { OVERLAY_KEYS_SETTING, OVERLAY_ON_SETTING } from "../../../../../../packages/protocol/src/overlay"
import { HOME_NAME, type Choice } from "../../../../../../packages/view/src/index"
import type { SecretWords } from "../../../../../../packages/view/src/machines"
import { foldersOnMachine, FOLDERS_NOWHERE, type FolderPlace } from "../../../kit/folder-picker"
import { Icon } from "../../../kit/icons"
import { useReach } from "../../../kit/offered"
import { Press } from "../../../kit/primitives"
import { useEvery } from "../../../kit/timers"
import { recentsOf } from "../../../outcome"
import { machineSignInCalls } from "../../../reach/sign-in"
import { APPEARANCE_SETTING } from "../../../settings/appearance"
import { DaemonRow, useBuildOn, type DaemonFacts } from "../../../settings/daemon-row"
import { SecretAway } from "../../../settings/declared"
import { Group } from "../../../settings/group"
import { NO_SERVERS, toolsRead } from "../../../settings/item-entry"
import { LinkedMachineRows, MACHINES_LINKED, type LinkingPlace } from "../../../settings/linked-machines"
import type { ReadMachinePicks } from "../../../settings/machine-picks"
import { mcpProxyCalls, McpProxyRows, MCP_PROXY_SERVERS, type McpProxyPlace } from "../../../settings/mcp-proxy"
import { MoveHome, type HomeIs } from "../../../settings/move-home"
import { PHONE_SETTINGS } from "../../../settings/phone-section"
import type { RowAt } from "../../../settings/row-at"
import { MARK, ROW } from "../../../settings/row"
import type { ReviewerPlace } from "../../../settings/safety-row"
import { useDeclared, type DeclaredState, type WriteSetting } from "../../../settings/use-declared"
import { HandedFolder, yourFolderOn, YourFolderRows, YOUR_FOLDER, type YourFolderPlace } from "../../../settings/your-folder"
import type { ViewerClock } from "../../../transcript/turn-time"
import { hostsOf, programsOn } from "../../../use-set-up"
import { useMachineLinks, type MachineLinks } from "../../../use-machine-links"
import { SettingGroups, type RowOf } from "../gardensettings/gardensettings"
import { ByKind } from "../settingrow/by-kind"

const ALWAYS = (): boolean => true

const THIS_MACHINE = "This machine"

const movesHere = (home: HomeIs, here: string): boolean => home.kind === "elsewhere" || ((home.kind === "moving" || home.kind === "took") && home.to === here)

const UNHEARD: DaemonFacts = { entry: null, atWork: { continues: [], waits: [], judging: 0 }, home: { kind: "unheard" } }

const MACHINE: From = { kind: "machine" }

type AskedOn = { readonly mcpProxy: McpProxyPlace; readonly yourFolder: YourFolderPlace; readonly folders: FolderPlace }

const ASKED_NOWHERE: AskedOn = { mcpProxy: { kind: "none" }, yourFolder: { kind: "none" }, folders: FOLDERS_NOWHERE }

const MACHINES_PICK_NONE: ReadMachinePicks = async () => ({ kind: "refused", why: "a machine's own settings pick no model" })

const MACHINES_REVIEW_NONE: ReviewerPlace = { served: async () => ({ kind: "refused", why: "a machine's own settings start no reviewer" }), keep: async () => {}, startsOn: async () => ({ kind: "unheard" }) }

const KEYBOARDS_OWN: ReadonlySet<string> = new Set([OVERLAY_ON_SETTING, OVERLAY_KEYS_SETTING])

const shownApart = (one: ListedSetting): boolean => one.setting.id === APPEARANCE_SETTING || PHONE_SETTINGS.has(one.setting.id) || KEYBOARDS_OWN.has(one.setting.id)

const withoutShownApart = <T,>(listed: readonly ListedSetting[] | T): readonly ListedSetting[] | T => (Array.isArray(listed) ? listed.filter((one: ListedSetting) => !shownApart(one)) : listed)

type Owned = { readonly at: RowAt; readonly asked: AskedOn; readonly linking: LinkingPlace; readonly away: string | null }

const machineRow = (state: DeclaredState, owned: Owned): RowOf => (listed, picks) => {
  const { at, asked } = owned
  const id = listed.setting.id
  if (id === MCP_PROXY_SERVERS && asked.mcpProxy.kind === "here") return <McpProxyRows listed={listed} state={state} calls={asked.mcpProxy.calls} at={at} />
  if (id === MACHINES_LINKED && owned.linking.kind !== "none") return <LinkedMachineRows listed={listed} state={state} at={at} linking={owned.linking} />
  if (listed.setting.control.kind === "secret" && owned.away !== null) return <SecretAway listed={listed} at={at} machine={owned.away} />
  const row = <ByKind listed={listed} state={state} at={at} picks={picks} />
  return id === YOUR_FOLDER && asked.yourFolder.kind === "here" ? (
    <YourFolderRows place={asked.yourFolder} value={listed.setting.value}>
      {row}
    </YourFolderRows>
  ) : (
    row
  )
}

function MachineSettings({ call, owned }: { readonly call: Call; readonly owned: Owned }) {
  const read = useCallback(async () => withoutShownApart(await call("settings.listHere", {})), [call])
  const write = useCallback<WriteSetting>((id, value) => call("settings.writeHere", { id, path: [], value }), [call])
  const declared = useDeclared(call, write, THIS_MACHINE, read)
  const none = declared.listing.kind === "read" && declared.listing.listed.length === 0
  return (
    <>
      {none ? null : <SettingGroups settings={declared} at={owned.at} tendIs={THIS_MACHINE} row={machineRow(declared, owned)} />}
      <HandedFolder place={owned.asked.yourFolder} />
    </>
  )
}

function LinkedMachine({ call, links, ours, machine, owned, facts }: { readonly call: Call; readonly links: MachineLinks; readonly ours: BuildId | null; readonly machine: Choice<string>; readonly owned: Owned; readonly facts: DaemonFacts }) {
  const read = useCallback(async () => withoutShownApart(await call("settings.listOn", { machine: machine.value })), [call, machine.value])
  const write = useCallback<WriteSetting>((id, value) => call("settings.writeOn", { machine: machine.value, id, path: [], value }), [call, machine.value])
  const settings = useDeclared(call, write, machine.label, read)
  const signsIn = useReach().offered.signInMachines
  return (
    <div data-machine-group={machine.value} className="flex min-w-0 flex-col gap-4">
      <Group name={machine.label}>
        <DaemonRow call={call} links={links} ours={ours} machine={machine.value} name={machine.label} entry={facts.entry} atWork={facts.atWork} now={owned.at.facts.now} viewer={owned.at.facts.viewer} signIn={signsIn ? machineSignInCalls(call, machine.value) : null} />
        <MoveHome call={call} machine={machine.value} name={placeWordsOf(machine.value)} home={facts.home} />
        {settings.listing.kind === "refused" ? (
          <div aria-label={machine.label} data-machine-waiting={machine.value}>
            <div className={ROW}>
              <span className="text-faint">
                <Icon name="circle" size={8} />
              </span>
              <span className="min-w-0 flex-1 break-words font-semibold">Its settings appear when it answers.</span>
              <span className={MARK} title={settings.listing.why}>
                waiting
              </span>
            </div>
          </div>
        ) : null}
      </Group>
      {settings.listing.kind === "refused" ? null : (
        <>
          <SettingGroups settings={settings} at={owned.at} tendIs={`Settings on ${machine.label}`} row={machineRow(settings, owned)} />
          <HandedFolder place={owned.asked.yourFolder} />
        </>
      )}
    </div>
  )
}

export function MachinesSection({ call, here, machines, daemons, secrets, now, viewer, onHealth }: {
  readonly call: Call
  readonly here: string | null
  readonly machines: readonly Choice<string>[]
  readonly daemons: ReadonlyMap<string, DaemonFacts>
  readonly secrets: SecretWords
  readonly now: number
  readonly viewer: ViewerClock
  readonly onHealth: (() => void) | null
}) {
  const recents = useMemo(() => recentsOf(call), [call])
  const hosts = useCallback(() => hostsOf(call), [call])
  const programsOnMachine = useCallback((machine: string) => programsOn(call, machine), [call])
  const readCarried = useCallback((garden: TendyId) => call("tendies.carried", { tendy: garden }), [call])
  const readStarts = useCallback((garden: TendyId) => call("tendies.starts", { tendy: garden }), [call])
  const entries = [...daemons.values()].flatMap((facts) => (facts.entry === null ? [] : [facts.entry]))
  const links = useMachineLinks(call, useEvery(), JSON.stringify(entries), ALWAYS)
  const ours = useBuildOn(call, here)
  const askedOn = useMemo(() => {
    const made = new Map<string, AskedOn>()
    return (machine: string | null): AskedOn => {
      if (machine === null) return ASKED_NOWHERE
      const asked = made.get(machine) ?? { mcpProxy: { kind: "here", calls: mcpProxyCalls(call, machine) }, yourFolder: yourFolderOn(call, machine), folders: foldersOnMachine(call, machine, machine === here ? "this machine" : machine) }
      made.set(machine, asked)
      return asked
    }
  }, [call, here])
  const ownedOf = (name: string, asked: AskedOn, words: SecretWords, linking: LinkingPlace, away: string | null): Owned => ({
    at: {
      here: MACHINE,
      name,
      marks: "machine",
      nameOf: (at) => at,
      facts: { machines, roles: [], mapRoles: [], gardens: [], secrets: words, now, viewer },
      calls: {
        recents,
        hosts,
        folders: asked.folders,
        programsOn: programsOnMachine,
        toolsOf: async (server) => (asked.mcpProxy.kind === "here" ? toolsRead(await asked.mcpProxy.calls.tools(server)) : NO_SERVERS),
        readPicks: MACHINES_PICK_NONE,
        readCarried,
        readStarts,
        reviewer: MACHINES_REVIEW_NONE,
      },
    },
    asked,
    linking,
    away,
  })
  const linkedOwned = (machine: Choice<string>): Owned => ownedOf(machine.label, askedOn(machine.value), { given: `given on ${machine.label}`, notGiven: `not given on ${machine.label}` }, { kind: "away", machine: machine.label }, machine.label)
  const homeHere = (here === null ? UNHEARD : (daemons.get(here) ?? UNHEARD)).home
  return (
    <>
      {onHealth === null ? null : (
        <p className="m-0">
          <Press kind="quiet" icon="health" onClick={onHealth}>
            Health of every machine
          </Press>
        </p>
      )}
      {here === null || !movesHere(homeHere, here) ? null : (
        <Group name={HOME_NAME}>
          <MoveHome call={call} machine={here} name={placeWordsOf(here)} home={homeHere} />
        </Group>
      )}
      <MachineSettings call={call} owned={ownedOf(THIS_MACHINE, askedOn(here), secrets, { kind: "here", links: links.links, entries }, null)} />
      {machines.filter((machine) => machine.value !== here).map((machine) => (
        <LinkedMachine key={machine.value} call={call} links={links} ours={ours} machine={machine} owned={linkedOwned(machine)} facts={daemons.get(machine.value) ?? UNHEARD} />
      ))}
    </>
  )
}
