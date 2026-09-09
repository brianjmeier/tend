/**
 * The builder's draw — what its region shows. Templates are the contexts a
 * draft can start from; drafts are ordinary source directories with the
 * facts the builder has established about them: what the bundler said, and
 * what `tend.contexts.load` answered. Nothing here is inferred by Tend.
 */

export type TemplateRow = {
  readonly id: string
  readonly title: string
  /** The first prose line of the template's README, or "". */
  readonly description: string
}

/** What the preview compiler said, verbatim and bounded. */
export type CompileFacts =
  | { readonly status: "compiles" }
  | { readonly status: "failed"; readonly detail: string }

/** The accepted load receipt, as the builder keeps it. */
export type ActivationFacts = {
  readonly requestId: string
  readonly contextId: string
  readonly destinationName: string
  readonly machine: string
  readonly fingerprint: string
  /** Activation and a working view are two facts: the daemon reports the
   *  view separately, and a failed view still leaves a running context. */
  readonly viewStatus: "absent" | "built" | "failed"
}

export type DraftState = "written" | "compiles" | "compile-failed" | "active" | "activation-failed"

export type DraftRow = {
  readonly id: string
  readonly title: string
  /** The template it was copied from; null for a directory written by hand. */
  readonly template: string | null
  readonly directory: string
  /** The id the copied entry declares after the rewrite — null when no
   *  literal `id: "…"` was found to rewrite, so the author must edit it. */
  readonly declaredId: string | null
  readonly state: DraftState
  readonly compile: CompileFacts | null
  readonly activation: ActivationFacts | null
  /** The saved publication attempt. Retries recover its original input,
   *  including after edits or restart; only the user starts another attempt. */
  readonly requestId: string | null
  readonly requestDigest: string | null
  /** The last error, or the reminder that publication is unconfirmed. */
  readonly failure: string | null
}

export type PublicationRow = {
  readonly id: string
  readonly requestId: string
  readonly activation: ActivationFacts | null
  readonly failure: string | null
}

export type BuilderDraw = {
  readonly templatesRoot: string | null
  readonly draftsRoot: string
  /** Why the templates could not be listed, when they could not. */
  readonly templatesFailure: string | null
  readonly templates: readonly TemplateRow[]
  readonly drafts: readonly DraftRow[]
  /** Retained after discard, so an uncertain publication remains recoverable. */
  readonly publications?: readonly PublicationRow[]
}
