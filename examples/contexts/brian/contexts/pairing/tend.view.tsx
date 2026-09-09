/**
 * The local pairing preview's view (docs/pairing-on-workers.md): the region
 * is this file's — this context's sessions in the kit's own `Row`, each
 * opening its desk (the stage key IS the session id), with a Pair press in
 * the row's verb slot, the roots the draw labels, and the agent's reveal
 * cue as a chip on the row it belongs to — and the desk is the shared one
 * in `lib/pairing-desk.tsx`, handed the draw's static roots (every session
 * stands on the same ones here; a Worker stands on its own).
 */

import { Chip, EmptyState, Icon, Press, Row, cx, type ContextPresenter, type DeskProps, type RegionProps } from "tend/kit"

import { PairingDesk, cueChip, lspTitle, titleOf, usePhone } from "./lib/pairing-desk"
import { EMPTY_PAIRING_DRAW, revealWords, type PairingCard, type PairingDraw, type PairingFiles } from "./types"

export {
  decodeCompleteAnswer,
  decodeListAnswer,
  decodeReadAnswer,
  decodeSaveAnswer,
  fileBlockOf,
  type PairingAttachment,
  type PairingIntent,
} from "./lib/pairing-desk"

type Props = RegionProps<PairingDraw, PairingCard>

/* ————— the region: sessions to pair with ————— */

export default function PairingRegion({ draw, sessions, stage }: Props) {
  const region = draw ?? EMPTY_PAIRING_DRAW
  const phone = usePhone()
  if (sessions.length === 0) return <EmptyState icon="file">No sessions to pair with</EmptyState>
  return (
    <div className="flex flex-col px-2 pb-2 pt-1" data-pairing-region="">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-meta text-muted">
        <Icon name="file" size={13} className="text-faint" />
        <span className="min-w-0 truncate">{region.roots.length === 0 ? "No roots configured" : `Roots: ${region.roots.map((root) => root.label).join(" · ")}`}</span>
        <Chip tone={region.lsp.kind === "on" ? "green" : "neutral"} mono={false} title={lspTitle(region.lsp)}>
          {region.lsp.kind === "on" ? "LSP on" : "LSP off"}
        </Chip>
      </div>
      {sessions.map((session) => {
        const cue = region.reveal[session.id]
        const staged = stage.key === session.id
        const state = session.alive ? ("working" as const) : ("resting" as const)
        /* The kit's own `Row` — the one list grammar in Tend (rows.tsx): the
           row itself opens (press, Enter or Space), Pair rides in its verb
           slot, the cue is a chip and the agent's note wears the hand. The
           phone's four tracks are the kit's too, so the name keeps its share
           and the cue follows on a quiet line of its own. */
        return (
          <div key={session.id} data-pairing-row={session.id} aria-current={staged ? "true" : undefined} className={cx("rounded-press", staged && "bg-selected")}>
            <Row
              name={titleOf(session)}
              state={state}
              word={session.alive ? "running" : "resting"}
              age=""
              chips={[session.machine, ...(cue === undefined ? [] : [cueChip(cue)])]}
              {...(cue?.note === undefined ? {} : { hand: cue.note })}
              verbs={
                <Press size={phone ? "touch" : "sm"} kind={staged ? "quiet" : "primary"} icon="file" title="Files, board and chat for this session" onClick={() => stage.open(session.id)}>
                  Pair
                </Press>
              }
              onOpen={() => stage.open(session.id)}
              onOpenBeside={() => stage.open(session.id, "beside")}
              {...(stage.sessionMenu === undefined ? {} : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) })}
              menuOpen={stage.menuFor === session.id}
            />
            {cue === undefined ? null : (
              /* The phone drops the chips track (the kit's row, h7), and the
                 agent's cue is not a thing to lose: it stands under the row
                 in the desk's own sentence. */
              <div className="hidden items-center gap-[6px] px-3 pb-2 text-meta text-accent-text phone:flex" data-pairing-row-cue={session.id}>
                <Icon name="pointer" size={12} className="flex-none" />
                <span className="min-w-0 truncate">
                  {cue.by === "agent" ? "The agent" : "The context"} points at {revealWords(cue)}
                </span>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ————— what the shell may print about this context on its own ————— */

/** The desk key IS the session id, so a desk tab left to itself prints that
 *  id. One navigation row per session, targeting its desk, titled with the
 *  session's own name — the desk tab's label, the sidebar's rows and ⌘K. */
export const present: ContextPresenter<PairingDraw | null> = ({ sessions }) => ({
  navigation: {
    label: "Pairing",
    rows: sessions.map((session) => ({
      id: session.id,
      title: session.displayName.length > 0 ? session.displayName : session.id,
      state: session.alive ? ("working" as const) : ("resting" as const),
      target: { desk: session.id },
    })),
  },
})

/* ————— the desk: the shared one over the static roots ————— */

/** Every session here stands on the draw's static roots: the first is its
 *  own, the rest its tree may switch to; the draw's LSP word is the first
 *  root's. */
export function Desk(props: DeskProps<PairingDraw, PairingCard>) {
  const region = props.draw ?? EMPTY_PAIRING_DRAW
  const first = region.roots[0]
  const entry: PairingFiles | undefined = first === undefined ? undefined : { root: first.name, label: first.label, lsp: region.lsp }
  const files = entry === undefined ? {} : Object.fromEntries(props.sessions.map((session) => [session.id, entry]))
  return <PairingDesk {...props} files={files} reveal={region.reveal} roots={region.roots} />
}
