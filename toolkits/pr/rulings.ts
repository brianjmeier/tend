import { flag, refusesNothing, text, type Control, type Decoder, type SettingDeclaration, type SettingRead, type Tend } from "tend"

export type Rulings = {
  readonly followUpsOnceApproved: boolean
  readonly landNeedsApproval: boolean
  readonly stackedStayDrafts: boolean
  readonly adrLabel: string
  readonly readFirst: boolean
}

export const DEFAULT_RULINGS: Rulings = { followUpsOnceApproved: true, landNeedsApproval: true, stackedStayDrafts: true, adrLabel: "adr", readFirst: false }

const LABELS: { readonly [K in keyof Rulings]: string } = {
  followUpsOnceApproved: "Once someone other than the author approves, review comments, comments and threads become follow-ups",
  landNeedsApproval: "A pull request lands only with an approval at its head",
  stackedStayDrafts: "A pull request stacked on another stays a draft until its base is the default branch",
  adrLabel: "The label that marks an ADR, which only a person lands",
  readFirst: "Review comments, comments and threads wait to be read before they are owed: needs a change or an answer makes them owed, nothing moves them aside",
}

const idOf = (field: keyof Rulings): string => `pr.${field}`

const controlOf = (value: boolean | string): Control => (typeof value === "boolean" ? { kind: "toggle" } : { kind: "text" })

export const SETTINGS: readonly SettingDeclaration[] = (Object.keys(DEFAULT_RULINGS) as (keyof Rulings)[]).map((field) => ({
  id: idOf(field),
  label: LABELS[field],
  default: DEFAULT_RULINGS[field],
  control: controlOf(DEFAULT_RULINGS[field]),
  refuses: refusesNothing,
}))

export type RulingsRead = { readonly kind: "rulings"; readonly rulings: Rulings } | Extract<SettingRead<never>, { readonly kind: "refused" }>

export const rulingsOf = (tend: Pick<Tend, "setting">): RulingsRead => {
  const read = <K extends keyof Rulings>(field: K, as: Decoder<Rulings[K]>): SettingRead<Rulings[K]> => tend.setting(idOf(field), as)
  const followUpsOnceApproved = read("followUpsOnceApproved", flag)
  const landNeedsApproval = read("landNeedsApproval", flag)
  const stackedStayDrafts = read("stackedStayDrafts", flag)
  const adrLabel = read("adrLabel", text)
  const readFirst = read("readFirst", flag)
  if (followUpsOnceApproved.kind === "refused") return followUpsOnceApproved
  if (landNeedsApproval.kind === "refused") return landNeedsApproval
  if (stackedStayDrafts.kind === "refused") return stackedStayDrafts
  if (adrLabel.kind === "refused") return adrLabel
  if (readFirst.kind === "refused") return readFirst
  return {
    kind: "rulings",
    rulings: { followUpsOnceApproved: followUpsOnceApproved.value, landNeedsApproval: landNeedsApproval.value, stackedStayDrafts: stackedStayDrafts.value, adrLabel: adrLabel.value, readFirst: readFirst.value },
  }
}
