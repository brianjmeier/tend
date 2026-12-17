import { flag, refusesNothing, text, type Control, type Critical, type Decoder, type SettingDeclaration, type SettingRead, type Tend } from "tend"

export type Rulings = {
  readonly followUpsOnceApproved: boolean
  readonly landNeedsApproval: boolean
  readonly stackedStayDrafts: boolean
  readonly adrLabel: string
  readonly readFirst: boolean
  readonly reviewBotOutvotes: boolean
  readonly protectedReviewers: readonly string[]
  readonly dismissalListsFindings: boolean
  readonly reviewBot: string | null
}

export const DEFAULT_RULINGS: Rulings = {
  followUpsOnceApproved: true,
  landNeedsApproval: true,
  stackedStayDrafts: true,
  adrLabel: "adr",
  readFirst: false,
  reviewBotOutvotes: true,
  protectedReviewers: [],
  dismissalListsFindings: false,
  reviewBot: null,
}

type Declared = Exclude<keyof Rulings, "reviewBot">

const DECLARED: readonly Declared[] = ["followUpsOnceApproved", "landNeedsApproval", "stackedStayDrafts", "adrLabel", "readFirst", "reviewBotOutvotes", "protectedReviewers", "dismissalListsFindings"]

const LABELS: { readonly [K in Declared]: string } = {
  followUpsOnceApproved: "Once someone other than the author approves, what people left on it becomes follow-ups: words in an approval, review comments, comments and threads",
  landNeedsApproval: "A pull request lands only with an approval at its head",
  stackedStayDrafts: "A pull request stacked on another stays a draft until its base is the default branch",
  adrLabel: "The label that marks an ADR, which lands only with the person's consent",
  readFirst: "Comments and threads wait for a reader's verdict before the Fixer is told of them",
  reviewBotOutvotes: "The review bot's approval counts toward the two approvals of the head that outvote a change request made on an older head",
  protectedReviewers: "Reviewers whose change requests Tend never dismisses, as GitHub logins separated by commas: each stays until that reviewer clears it",
  dismissalListsFindings: "When Tend dismisses an outvoted change request, its message lists that reviewer's findings, each with what Tend's reply on it says fixed it, and the commits pushed since, and Tend asks the reviewer to review again before it lands",
}

const LANDING = "it decides which pull requests may land without you"

const DISMISSING = "it decides which change requests Tend dismisses without you"

const CRITICAL: { readonly [K in Declared]: Critical } = {
  followUpsOnceApproved: { why: "it turns reading first off for a pull request once anyone approves it" },
  landNeedsApproval: { why: LANDING },
  stackedStayDrafts: { why: LANDING },
  adrLabel: { why: LANDING },
  readFirst: { why: "it decides whether others' comments reach the Fixer before a reader weighs them" },
  reviewBotOutvotes: { why: DISMISSING },
  protectedReviewers: { why: DISMISSING },
  dismissalListsFindings: { why: DISMISSING },
}

const idOf = (field: Declared): string => `pr.${field}`

const written = (value: boolean | string | readonly string[]): boolean | string => (typeof value === "boolean" || typeof value === "string" ? value : value.join(", "))

const controlOf = (value: boolean | string): Control => (typeof value === "boolean" ? { kind: "toggle" } : { kind: "text", trims: true })

export const SETTINGS: readonly SettingDeclaration[] = DECLARED.map((field) => ({
  id: idOf(field),
  label: LABELS[field],
  default: written(DEFAULT_RULINGS[field]),
  control: controlOf(written(DEFAULT_RULINGS[field])),
  refuses: refusesNothing,
  critical: CRITICAL[field],
}))

export const BOT_ASK = "pr.botAsk"

const NAMED = /(?<![\p{L}\p{N}._-])@([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\[bot\])?)/giu

export const namedIn = (ask: string): readonly string[] => [...ask.matchAll(NAMED)].map((one) => one[1] ?? "")

export const botOf = (ask: string): string | null => {
  const named = namedIn(ask)
  return named.length === 1 ? (named[0] ?? null) : null
}

const reviewBotOf = (tend: Pick<Tend, "setting">): string | null => {
  const ask = tend.setting(BOT_ASK, text)
  return ask.kind === "value" ? botOf(ask.value.trim()) : null
}

export const loginsIn = (said: string): readonly string[] => said.split(/[\s,]+/).map((one) => one.replace(/^@/, "")).filter((one) => one !== "")

export type RulingsRead = { readonly kind: "rulings"; readonly rulings: Rulings } | Extract<SettingRead<never>, { readonly kind: "refused" }>

export const rulingsOf = (tend: Pick<Tend, "setting">): RulingsRead => {
  const read = <K extends Declared>(field: K, as: Decoder<Rulings[K]>): SettingRead<Rulings[K]> => tend.setting(idOf(field), as)
  const followUpsOnceApproved = read("followUpsOnceApproved", flag)
  const landNeedsApproval = read("landNeedsApproval", flag)
  const stackedStayDrafts = read("stackedStayDrafts", flag)
  const adrLabel = read("adrLabel", text)
  const readFirst = read("readFirst", flag)
  const reviewBotOutvotes = read("reviewBotOutvotes", flag)
  const protectedReviewers = tend.setting(idOf("protectedReviewers"), text)
  const dismissalListsFindings = read("dismissalListsFindings", flag)
  if (followUpsOnceApproved.kind === "refused") return followUpsOnceApproved
  if (landNeedsApproval.kind === "refused") return landNeedsApproval
  if (stackedStayDrafts.kind === "refused") return stackedStayDrafts
  if (adrLabel.kind === "refused") return adrLabel
  if (readFirst.kind === "refused") return readFirst
  if (reviewBotOutvotes.kind === "refused") return reviewBotOutvotes
  if (protectedReviewers.kind === "refused") return protectedReviewers
  if (dismissalListsFindings.kind === "refused") return dismissalListsFindings
  return {
    kind: "rulings",
    rulings: {
      followUpsOnceApproved: followUpsOnceApproved.value,
      landNeedsApproval: landNeedsApproval.value,
      stackedStayDrafts: stackedStayDrafts.value,
      adrLabel: adrLabel.value,
      readFirst: readFirst.value,
      reviewBotOutvotes: reviewBotOutvotes.value,
      protectedReviewers: loginsIn(protectedReviewers.value),
      dismissalListsFindings: dismissalListsFindings.value,
      reviewBot: reviewBotOf(tend),
    },
  }
}
