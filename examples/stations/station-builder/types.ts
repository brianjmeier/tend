
export type TemplateRow = {
  readonly id: string
  readonly title: string
  readonly description: string
}

export type CompileFacts =
  | { readonly status: "compiles" }
  | { readonly status: "failed"; readonly detail: string }

export type ActivationFacts = {
  readonly requestId: string
  readonly stationId: string
  readonly destinationName: string
  readonly machine: string
  readonly fingerprint: string
  readonly viewStatus: "absent" | "built" | "failed"
}

export type DraftState = "written" | "compiles" | "compile-failed" | "active" | "activation-failed"

export type DraftRow = {
  readonly id: string
  readonly title: string
  readonly template: string | null
  readonly directory: string
  readonly declaredId: string | null
  readonly state: DraftState
  readonly compile: CompileFacts | null
  readonly activation: ActivationFacts | null
  readonly requestId: string | null
  readonly requestDigest: string | null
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
  readonly templatesFailure: string | null
  readonly templates: readonly TemplateRow[]
  readonly drafts: readonly DraftRow[]
  readonly publications?: readonly PublicationRow[]
}
