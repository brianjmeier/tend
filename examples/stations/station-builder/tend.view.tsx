/**
 * The builder's region: the templates as rows, the drafts as rows wearing
 * their state words, the builder sessions as rows. A draft that failed —
 * the bundler or the activation — is a banner row with its detail and a
 * Retry (h8), never a red heading. Plain kit pieces; the hand line stays
 * empty because nothing here is an agent's own words.
 */
import { Banner, EmptyState, Plate, Press, RegionActions, Row, controlKey, useControls, type LifeState, type RegionProps } from "tend/kit"
import { SessionRows } from "@ui/session-rows"

import type { BuilderDraw, DraftRow, DraftState } from "./types"

/** The dot and the word each draft state wears. */
export const DRAFT_STATE: Readonly<Record<DraftState, { readonly life: LifeState; readonly word: string }>> = {
  written: { life: "queued", word: "written" },
  compiles: { life: "settled", word: "compiles" },
  "compile-failed": { life: "broken", word: "compile failed" },
  active: { life: "settled", word: "active" },
  "activation-failed": { life: "broken", word: "publication unconfirmed" },
}

export const viewWordOf = (status: "absent" | "built" | "failed"): string =>
  status === "built" ? "view built" : status === "failed" ? "view failed" : "no view"

const VERBS = ["preview", "activate", "discard", "startNewAttempt"] as const

export default function StationBuilderView({ draw, sessions, dispatch, stage }: RegionProps<BuilderDraw>) {
  const controls = useControls(dispatch)
  const start = controls.state("start")
  const listing = controls.state("templates")
  const templates = draw?.templates ?? []
  const drafts = draw?.drafts ?? []
  const publications = draw?.publications ?? []

  const chipsOf = (draft: DraftRow): string[] => [
    draft.id,
    ...(draft.template === null ? [] : [draft.template]),
    ...(draft.activation === null ? [] : [viewWordOf(draft.activation.viewStatus)]),
  ]

  return (
    <>
      <RegionActions>
        <Press kind="primary" size="sm" icon="plus" busy={start.busy === true} disabled={start.busy === true} onClick={() => controls.run("start", "start", {})}>
          Start builder
        </Press>
      </RegionActions>

      {start.failure === undefined ? null : (
        <Banner tone="lost" onRetry={() => controls.run("start", "start", {})}>
          {start.failure}
        </Banner>
      )}
      {draw?.templatesFailure == null ? null : (
        <Banner tone="warn" busy={listing.busy === true} onRetry={() => controls.run("templates", "listTemplates", {})}>
          {draw.templatesFailure}
        </Banner>
      )}
      {drafts.map((draft) =>
        draft.state === "compile-failed" ? (
          <Banner key={`compile:${draft.id}`} tone="warn" detail={draft.compile?.status === "failed" ? draft.compile.detail : undefined} onRetry={() => controls.run(controlKey("preview", draft.id), "preview", { id: draft.id })}>
            {`${draft.title} · ${DRAFT_STATE[draft.state].word}`}
          </Banner>
        ) : draft.state === "activation-failed" ? (
          <Banner key={`activate:${draft.id}`} tone="lost" detail={draft.failure ?? undefined} onRetry={() => controls.run(controlKey("activate", draft.id), "activate", { id: draft.id })}>
            {`${draft.title} · ${DRAFT_STATE[draft.state].word}`}
          </Banner>
        ) : null,
      )}
      {drafts.flatMap((draft) =>
        VERBS.flatMap((verb) => {
          const state = controls.state(controlKey(verb, draft.id))
          return state.failure === undefined
            ? []
            : [
                <Banner key={`${verb}:${draft.id}`} tone="lost" onRetry={() => controls.run(controlKey(verb, draft.id), verb, { id: draft.id })}>
                  {`${draft.title} · ${verb}: ${state.failure}`}
                </Banner>,
              ]
        }),
      )}

      <div className="px-2 pb-2 pt-1">
        <Plate label="Templates" count={templates.length} />
        {templates.length === 0 ? (
          <EmptyState icon="shapes">{draw?.templatesRoot == null ? "No templates root configured" : "No templates"}</EmptyState>
        ) : (
          templates.map((template) => <Row key={template.id} name={template.title} state="resting" word="template" age="" chips={[template.id]} />)
        )}

        <Plate label="Drafts" count={drafts.length} className="mt-3" />
        {drafts.length === 0 ? (
          <EmptyState icon="file">No drafts</EmptyState>
        ) : (
          drafts.map((draft) => (
            <Row
              key={draft.id}
              name={draft.title}
              state={DRAFT_STATE[draft.state].life}
              word={DRAFT_STATE[draft.state].word}
              age=""
              chips={chipsOf(draft)}
              verbs={VERBS.filter(verb => verb !== "startNewAttempt" || (draft.requestId !== null && draft.activation === null)).map((verb) => {
                const state = controls.state(controlKey(verb, draft.id))
                return (
                  <Press key={verb} kind="quiet" size="sm" busy={state.busy === true} disabled={state.busy === true} onClick={() => controls.run(controlKey(verb, draft.id), verb, { id: draft.id })}>
                    {verb === "startNewAttempt" ? "Start new attempt" : verb[0]!.toUpperCase() + verb.slice(1)}
                  </Press>
                )
              })}
            />
          ))
        )}

        {publications.length === 0 ? null : (
          <>
            <Plate label="Publication history" count={publications.length} className="mt-3" />
            <p className="px-3 text-meta text-muted">Discard removes draft files, not publication. Recover retries the saved request. Start new attempt creates another request without cancelling earlier ones; the destination may still be reserved or occupied.</p>
            {publications.map(attempt => {
              const key = controlKey("recover", attempt.requestId)
              const state = controls.state(key)
              const recover = () => controls.run(key, "activate", { id: attempt.id, requestId: attempt.requestId })
              return (
                <div key={attempt.requestId}>
                  <Row name={attempt.requestId} state={attempt.activation === null ? "broken" : "settled"} word={attempt.activation === null ? "unconfirmed" : "active"} age="" chips={[attempt.id]} verbs={attempt.activation === null ? [
                    <Press key="recover" kind="quiet" size="sm" busy={state.busy === true} disabled={state.busy === true} onClick={recover}>Recover</Press>,
                  ] : []} />
                  {state.failure === undefined ? null : <Banner tone="lost" onRetry={recover}>{state.failure}</Banner>}
                </div>
              )
            })}
          </>
        )}

        <Plate label="Sessions" count={sessions.length} className="mt-3" />
        {sessions.length === 0 ? <EmptyState icon="terminal">No builder sessions</EmptyState> : <SessionRows sessions={sessions} stage={stage} />}
      </div>
    </>
  )
}
