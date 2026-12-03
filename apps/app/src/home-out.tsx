import { useState } from "react"

import type { Client } from "../../../packages/client/src/index"
import type { RoleId } from "../../../packages/protocol/src/index"
import type { Choice, Data } from "../../../packages/view/src/index"
import { machineWords, secretWords } from "../../../packages/view/src/machines"
import { repositoryBackOf } from "../../../packages/view/src/repository"
import { homeOutOf, type HomeOut } from "../../../packages/view/src/set-up"
import type { Every } from "./conversation/transcript"
import { SettingsPage } from "./descriptions/drawn"
import { cx, Icon } from "./kit/icons"
import { pressClass } from "./kit/primitives"
import { noticeOf } from "./outcome"
import type { Appearances } from "./settings/appearance"
import { daemonFactsOf } from "./settings/daemon-row"
import { mapRolesOf } from "./settings/fallbacks"
import { ScrollContext, type Scroll } from "./transcript/scroll"
import type { ViewerClock } from "./transcript/turn-time"
import type { OverlaySwitch } from "./overlay/switch"
import type { UpdatesPort } from "./updates/updates"
import { useMachineLinks } from "./use-machine-links"

type Pressed = { readonly kind: "ready" } | { readonly kind: "busy" } | { readonly kind: "refused"; readonly why: string }

const READY: Pressed = { kind: "ready" }

const ALWAYS = (): boolean => true

export type OutSettings = { readonly appearance: Appearances; readonly updates: UpdatesPort | null; readonly overlay: OverlaySwitch | null; readonly viewer: ViewerClock; readonly scroll: Scroll }

function OutRows({ client, data, out, now, every, onSettings, onSetUp }: {
  readonly client: Client
  readonly data: Data
  readonly out: HomeOut
  readonly now: number
  readonly every: Every
  readonly onSettings: () => void
  readonly onSetUp: () => void
}) {
  const links = useMachineLinks(client.call, every, JSON.stringify(data.machines), ALWAYS)
  const [pressed, setPressed] = useState<Pressed>(READY)
  const shown = homeOutOf(out, data, links.seen, now)
  const retry = async (machine: string): Promise<void> => {
    setPressed({ kind: "busy" })
    const why = noticeOf(await client.call("machines.press", { machine, verb: "restart" }))
    await links.read()
    setPressed(why === null ? READY : { kind: "refused", why })
  }
  return (
    <div className="flex min-h-full items-center justify-center bg-paper py-10 text-ink" data-app="" data-home-out={out.kind}>
      <section aria-labelledby="home-out-title" className="flex w-full max-w-[460px] flex-col gap-4 px-6">
        <h1 id="home-out-title" className="m-0 text-pane-title font-semibold">
          {shown.title}
        </h1>
        {shown.none === null ? null : (
          <div className="flex min-h-11 items-center gap-[10px] rounded-card border border-line bg-card px-3 py-[6px]">
            <span className="flex text-muted" aria-hidden="true">
              <Icon name="machine" size={14} />
            </span>
            <p className="m-0 min-w-0 flex-1 break-words text-ui text-ink">{shown.none}</p>
          </div>
        )}
        {shown.rows.length === 0 ? null : (
          <div className="flex flex-col overflow-hidden rounded-card border border-line bg-card">
            {shown.rows.map((row) => (
              <div key={row.machine} data-out-row={row.machine} className="flex min-h-11 items-center gap-[10px] border-b border-line px-3 py-[6px] last:border-b-0">
                <span className="flex text-muted" aria-hidden="true">
                  <Icon name="machine" size={14} />
                </span>
                <p className={cx("m-0 min-w-0 flex-1 break-words text-ui", row.stage.kind === "failed" ? "text-red" : "text-ink")}>{row.words}</p>
                {row.retry === null ? null : (
                  <button type="button" className={pressClass("quiet")} disabled={pressed.kind === "busy"} onClick={() => void retry(row.machine)}>
                    <Icon name="retry" size={14} />
                    {row.retry}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {pressed.kind === "refused" ? (
          <p role="alert" className="m-0 text-meta text-red">
            {pressed.why}
          </p>
        ) : null}
        <div className="flex flex-col items-start gap-2">
          <button type="button" className={pressClass("quiet")} onClick={onSettings}>
            <Icon name="settings" size={14} />
            {shown.settings}
          </button>
        </div>
        {shown.again === null ? null : (
          <div className="flex flex-col items-start gap-2">
            <button type="button" className={pressClass("primary")} onClick={onSetUp}>
              <Icon name="sprout" size={14} />
              {shown.again}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

function OutMachineSettings({ client, data, now, settings, onBack }: { readonly client: Client; readonly data: Data; readonly now: number; readonly settings: OutSettings; readonly onBack: () => void }) {
  const roles: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  return (
    <ScrollContext.Provider value={settings.scroll}>
      <div className="flex h-full min-h-dvh flex-col bg-paper text-ink" data-app="" data-home-out="settings">
        <div className="px-5 pt-4">
          <button type="button" className={pressClass("ghost")} onClick={onBack}>
            <Icon name="chevron_l" size={14} />
            Back
          </button>
        </div>
        <SettingsPage
          title="Settings"
          first="machine"
          onShown={() => undefined}
          call={client.call}
          here={data.machines.find((one) => one.kind === "here")?.machine ?? null}
          home={null}
          gardens={[]}
          appearance={settings.appearance}
          heard={null}
          secrets={secretWords(data)}
          machines={data.machines.map((one) => ({ value: one.machine, label: machineWords(one.machine) }))}
          daemons={new Map(data.machines.map((one) => [one.machine, daemonFactsOf(data, one.machine)]))}
          roles={roles}
          mapRoles={mapRolesOf(data.roles)}
          now={now}
          viewer={settings.viewer}
          onHealth={null}
          onKit={null}
          updates={settings.updates}
          overlay={settings.overlay}
          repositoryBack={(garden) => repositoryBackOf(data, garden)}
          reviewers={null}
        />
      </div>
    </ScrollContext.Provider>
  )
}

type Shows = "rows" | "settings"

export function HomeOutScreen({ client, data, out, now, every, settings, onSetUp }: {
  readonly client: Client
  readonly data: Data
  readonly out: HomeOut
  readonly now: number
  readonly every: Every
  readonly settings: OutSettings
  readonly onSetUp: () => void
}) {
  const [shows, setShows] = useState<Shows>("rows")
  if (shows === "settings") return <OutMachineSettings client={client} data={data} now={now} settings={settings} onBack={() => setShows("rows")} />
  return <OutRows client={client} data={data} out={out} now={now} every={every} onSettings={() => setShows("settings")} onSetUp={onSetUp} />
}
