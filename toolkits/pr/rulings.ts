import {
  flag,
  refusesNothing,
  text,
  whole,
  type Control,
  type Critical,
  type Decoder,
  type Refuses,
  type SettingDeclaration,
  type SettingRead,
  type Tend,
} from "tend";

import { untilOf } from "./until";

export type Rulings = {
  readonly followUpsOnceApproved: boolean;
  readonly landNeedsApproval: boolean;
  readonly stackedStayDrafts: boolean;
  readonly adrLabel: string;
  readonly approvalChecks: readonly string[];
  readonly readFirst: boolean;
  readonly reviewBotOutvotes: boolean;
  readonly protectedReviewers: readonly string[];
  readonly dismissalListsFindings: boolean;
  readonly holdMarker: string;
  readonly holdHours: number;
  readonly hazardPaths: readonly string[];
  readonly reviewerClearsAddOnly: boolean;
  readonly nothingWithoutYou: string;
  readonly reviewBot: string | null;
};

export const DEFAULT_RULINGS: Rulings = {
  followUpsOnceApproved: true,
  landNeedsApproval: true,
  stackedStayDrafts: true,
  adrLabel: "adr",
  approvalChecks: [],
  readFirst: false,
  reviewBotOutvotes: true,
  protectedReviewers: [],
  dismissalListsFindings: false,
  holdMarker: "",
  holdHours: 24,
  hazardPaths: [
    "**/migrations/**",
    "**/db/migrate/**",
    "**/alembic/versions/**",
    "**/*.tf",
    "**/*.tfvars",
    "**/Pulumi*.yaml",
    "**/k8s/**",
    "**/helm/**",
  ],
  reviewerClearsAddOnly: true,
  nothingWithoutYou: "never",
  reviewBot: null,
};

type Ruled = Exclude<keyof Rulings, "reviewBot">;

type ReadAlone = {
  readonly mostFiles: null;
  readonly peopleAfterBot: boolean;
};

type Declared = Ruled | keyof ReadAlone;

const DEFAULTS: {
  readonly [K in Declared]: K extends keyof ReadAlone
    ? ReadAlone[K]
    : K extends Ruled
      ? Rulings[K]
      : never;
} = { ...DEFAULT_RULINGS, mostFiles: null, peopleAfterBot: false };

const DECLARED: readonly Declared[] = [
  "followUpsOnceApproved",
  "landNeedsApproval",
  "stackedStayDrafts",
  "adrLabel",
  "approvalChecks",
  "readFirst",
  "reviewBotOutvotes",
  "protectedReviewers",
  "dismissalListsFindings",
  "holdMarker",
  "holdHours",
  "hazardPaths",
  "reviewerClearsAddOnly",
  "nothingWithoutYou",
  "mostFiles",
  "peopleAfterBot",
];

const LABELS: { readonly [K in Declared]: string } = {
  followUpsOnceApproved:
    "Once someone other than the author approves, what people left on it becomes follow-ups: words in an approval, review comments, comments and threads",
  landNeedsApproval: "A pull request lands only with an approval at its head",
  stackedStayDrafts:
    "A pull request stacked on another stays a draft until its base is the default branch",
  adrLabel:
    "The label that marks an ADR, which lands only with the person's consent and which Tend leaves to them to review. Empty marks none",
  approvalChecks:
    "Checks that stay red until enough people approved. Write each job's own name, exactly as Tend shows it on the red check. A comma ends a name. This counts only for changes Tend itself works on. Once every other check passed, a named check no longer keeps such a change a draft. Its review and its question to you do not wait for that check either. Tend then waits for people, and tells nobody to fix the check. Tend lands no change while a check GitHub requires is red, named here or not. Empty names none",
  readFirst:
    "Comments and threads wait for a reader's verdict before the Fixer is told of them",
  reviewBotOutvotes:
    "The review bot's approval counts toward the two approvals of the head that outvote a change request made on an older head",
  protectedReviewers:
    "Reviewers whose change requests Tend never dismisses, as GitHub logins separated by commas: each stays until that reviewer clears it",
  dismissalListsFindings:
    "When Tend dismisses an outvoted change request, its message lists that reviewer's findings, each with what Tend's reply on it says fixed it, and the commits pushed since, and Tend asks the reviewer to review again before it lands",
  holdMarker:
    "The marker a reviewer writes in a pull request comment, as <!-- marker head=commit -->, to make Tend wait for their review before it lands that commit. Empty turns holds off",
  holdHours:
    "The most hours Tend waits on a reviewer's hold, counted from when its comment was last written",
  hazardPaths:
    "Files whose change needs your yes before it lands, as paths separated by commas, where ** is any folders and * any name: by default migrations and infrastructure",
  reviewerClearsAddOnly:
    "The garden's own Reviewer may clear a new migration that only adds without you, once the change says why it is safe",
  nothingWithoutYou:
    "Whether every change waits for your yes before it lands: never, always, or until a time, as in until 2026-12-28T09:00:00Z",
  mostFiles:
    "The most files a pull request may change, up to 299 since GitHub counts no more: a branch that changes more is not opened until it is split. Empty turns the limit off",
  peopleAfterBot:
    "People are asked to review only once the review bot reviewed the head and nothing it found is owed, or once it left Tend's asks there unanswered",
};

const BY_AGENTS: readonly Declared[] = [
  "dismissalListsFindings",
  "holdMarker",
  "holdHours",
];

const FOLLOWS =
  "Below Home, a garden's own Tendy, and Build and land there, follow the garden above";

const LANDING = `it decides which pull requests may land without you. ${FOLLOWS}`;

const DISMISSING =
  "it decides which change requests Tend dismisses without you";

const CRITICAL: { readonly [K in Declared]: Critical } = {
  followUpsOnceApproved: {
    why: "it turns reading first off for a pull request once anyone approves it",
    runs: "never",
  },
  landNeedsApproval: { why: LANDING, runs: "never" },
  stackedStayDrafts: { why: LANDING, runs: "never" },
  adrLabel: { why: LANDING, runs: "never" },
  approvalChecks: {
    why: `it decides which red checks no longer keep a change a draft. ${FOLLOWS}`,
    runs: "never",
  },
  readFirst: {
    why: "it decides whether others' comments reach the Fixer before a reader weighs them",
    runs: "never",
  },
  reviewBotOutvotes: { why: DISMISSING, runs: "never" },
  protectedReviewers: { why: DISMISSING, runs: "never" },
  dismissalListsFindings: { why: DISMISSING, runs: "never" },
  holdMarker: { why: LANDING, runs: "never" },
  holdHours: { why: LANDING, runs: "never" },
  hazardPaths: { why: LANDING, runs: "never" },
  reviewerClearsAddOnly: { why: LANDING, runs: "never" },
  nothingWithoutYou: { why: LANDING, runs: "never" },
  mostFiles: {
    why: "it decides which pull requests may be opened without splitting",
    runs: "never",
  },
  peopleAfterBot: null,
};

const idOf = (field: Declared): string => `pr.${field}`;

export const ADR_LABEL = idOf("adrLabel");

const written = (
  value: boolean | string | number | readonly string[] | null,
): boolean | string | number =>
  value === null ? "" : typeof value === "object" ? value.join(", ") : value;

const HOLD_HOURS_MOST = 168;

const controlOf = (value: boolean | string | number): Control => {
  if (typeof value === "boolean") return { kind: "toggle" };
  return typeof value === "number"
    ? { kind: "count", least: 1, most: HOLD_HOURS_MOST }
    : { kind: "text", trims: true };
};

const LOGIN = /^[a-z\d][a-z\d_-]{0,38}(?:\[bot\])?$/i;

const refusesLogins = (value: unknown): string | null => {
  const wrong =
    typeof value === "string"
      ? loginsIn(value).find((one) => !LOGIN.test(one))
      : undefined;
  return wrong === undefined
    ? null
    : `"${wrong}" cannot be a GitHub login: one is letters, digits and hyphens, at most 39`;
};

export const COMPARE_LISTS_MOST = 300;

const COUNT = /^[1-9]\d*$/;

const mostFilesIn = (said: string): number | null | "wrong" => {
  const trimmed = said.trim();
  if (trimmed === "") return null;
  return COUNT.test(trimmed) && Number(trimmed) < COMPARE_LISTS_MOST
    ? Number(trimmed)
    : "wrong";
};

const NOT_A_COUNT = `is not a number of files from 1 to ${COMPARE_LISTS_MOST - 1}, the most GitHub counts`;

const refusesMostFiles = (value: unknown): string | null =>
  typeof value === "string" && mostFilesIn(value) === "wrong"
    ? `"${value.trim()}" ${NOT_A_COUNT}: write one, or leave it empty`
    : null;

const mostFiles: Decoder<number | null> = {
  decode: (value, where, refuse) => {
    const most = mostFilesIn(text.decode(value, where, refuse));
    return most === "wrong" ? refuse(`${where} ${NOT_A_COUNT}`) : most;
  },
};

export const mostFilesOf = (
  tend: Pick<Tend, "setting">,
): SettingRead<number | null> => tend.setting(idOf("mostFiles"), mostFiles);

const refusesWithoutYou = (value: unknown): string | null =>
  typeof value === "string" &&
  value !== "never" &&
  value !== "always" &&
  untilOf(value) === null
    ? `"${value}" is not never, always or a time in UTC like until 2026-12-28T09:00:00Z`
    : null;

/** Whether the person asked that nothing lands without them now. A time that passed ends it by itself. */
export const everyChangeAsks = (
  rulings: Pick<Rulings, "nothingWithoutYou">,
  now: number,
): boolean => {
  const said = rulings.nothingWithoutYou.trim();
  if (said === "always") return true;
  const until = untilOf(said);
  return until !== null && now < until;
};

/** A lead can check this before a branch exists, even when only part of PR support is loaded. */
export const approvalWarning = (
  tend: Pick<Tend, "setting" | "world">,
): string => {
  const id = idOf("nothingWithoutYou");
  let read: SettingRead<string>;
  try {
    read = tend.setting(id, text);
  } catch {
    return `Could not read ${id}. Check that the pr toolkit is loaded before promising a merge.`;
  }
  if (read.kind === "refused") return read.refusal.why;
  return everyChangeAsks(
    { nothingWithoutYou: read.value },
    tend.world.clock.now(),
  )
    ? `In this garden every change needs the person's yes before it leaves draft (${id} is ${read.value}).`
    : "";
};

const refusesOf = (field: Declared): Refuses => {
  if (field === "protectedReviewers") return refusesLogins;
  if (field === "nothingWithoutYou") return refusesWithoutYou;
  return field === "mostFiles" ? refusesMostFiles : refusesNothing;
};

export const SETTINGS: readonly SettingDeclaration[] = DECLARED.map(
  (field) => ({
    shownOn: BY_AGENTS.includes(field) ? "agent" : "page",
    job: "pullRequests",
    id: idOf(field),
    label: LABELS[field],
    default: written(DEFAULTS[field]),
    control: controlOf(written(DEFAULTS[field])),
    refuses: refusesOf(field),
    critical: CRITICAL[field],
  }),
);

export const BOT_ASK = "pr.botAsk";

const NAMED =
  /(?<![\p{L}\p{N}._-])@([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\[bot\])?)/giu;

export const namedIn = (ask: string): readonly string[] =>
  [...ask.matchAll(NAMED)].map((one) => one[1] ?? "");

export const botOf = (ask: string): string | null => {
  const named = namedIn(ask);
  return named.length === 1 ? (named[0] ?? null) : null;
};

const reviewBotOf = (tend: Pick<Tend, "setting">): string | null => {
  const ask = tend.setting(BOT_ASK, text);
  return ask.kind === "value" ? botOf(ask.value.trim()) : null;
};

export const loginsIn = (said: string): readonly string[] =>
  said
    .split(/[\s,]+/)
    .map((one) => one.replace(/^@/, ""))
    .filter((one) => one !== "");

const listIn = (said: string): readonly string[] =>
  said
    .split(",")
    .map((one) => one.trim())
    .filter((one) => one !== "");

export const adrLabelOf = (tend: Pick<Tend, "setting">): SettingRead<string> =>
  tend.setting(ADR_LABEL, text);

export const peopleAfterBotOf = (
  tend: Pick<Tend, "setting">,
): SettingRead<boolean> => tend.setting(idOf("peopleAfterBot"), flag);

export type RulingsRead =
  | { readonly kind: "rulings"; readonly rulings: Rulings }
  | Extract<SettingRead<never>, { readonly kind: "refused" }>;

export const rulingsOf = (tend: Pick<Tend, "setting">): RulingsRead => {
  const read = <K extends Ruled>(
    field: K,
    as: Decoder<Rulings[K]>,
  ): SettingRead<Rulings[K]> => tend.setting(idOf(field), as);
  const followUpsOnceApproved = read("followUpsOnceApproved", flag);
  const landNeedsApproval = read("landNeedsApproval", flag);
  const stackedStayDrafts = read("stackedStayDrafts", flag);
  const adrLabel = adrLabelOf(tend);
  const approvalChecks = tend.setting(idOf("approvalChecks"), text);
  const readFirst = read("readFirst", flag);
  const reviewBotOutvotes = read("reviewBotOutvotes", flag);
  const protectedReviewers = tend.setting(idOf("protectedReviewers"), text);
  const dismissalListsFindings = read("dismissalListsFindings", flag);
  const holdMarker = read("holdMarker", text);
  const holdHours = read("holdHours", whole);
  const hazardPaths = tend.setting(idOf("hazardPaths"), text);
  const reviewerClearsAddOnly = read("reviewerClearsAddOnly", flag);
  const nothingWithoutYou = read("nothingWithoutYou", text);
  if (followUpsOnceApproved.kind === "refused") return followUpsOnceApproved;
  if (landNeedsApproval.kind === "refused") return landNeedsApproval;
  if (stackedStayDrafts.kind === "refused") return stackedStayDrafts;
  if (adrLabel.kind === "refused") return adrLabel;
  if (approvalChecks.kind === "refused") return approvalChecks;
  if (readFirst.kind === "refused") return readFirst;
  if (reviewBotOutvotes.kind === "refused") return reviewBotOutvotes;
  if (protectedReviewers.kind === "refused") return protectedReviewers;
  if (dismissalListsFindings.kind === "refused") return dismissalListsFindings;
  if (holdMarker.kind === "refused") return holdMarker;
  if (holdHours.kind === "refused") return holdHours;
  if (hazardPaths.kind === "refused") return hazardPaths;
  if (reviewerClearsAddOnly.kind === "refused") return reviewerClearsAddOnly;
  if (nothingWithoutYou.kind === "refused") return nothingWithoutYou;
  return {
    kind: "rulings",
    rulings: {
      followUpsOnceApproved: followUpsOnceApproved.value,
      landNeedsApproval: landNeedsApproval.value,
      stackedStayDrafts: stackedStayDrafts.value,
      adrLabel: adrLabel.value,
      approvalChecks: listIn(approvalChecks.value),
      readFirst: readFirst.value,
      reviewBotOutvotes: reviewBotOutvotes.value,
      protectedReviewers: loginsIn(protectedReviewers.value),
      dismissalListsFindings: dismissalListsFindings.value,
      holdMarker: holdMarker.value.trim(),
      holdHours: holdHours.value,
      hazardPaths: listIn(hazardPaths.value),
      reviewerClearsAddOnly: reviewerClearsAddOnly.value,
      nothingWithoutYou: nothingWithoutYou.value,
      reviewBot: reviewBotOf(tend),
    },
  };
};
