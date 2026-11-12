
import { isIconName, isStationId, TEND_STATION_ID } from "../../protocol/src/wire-vocabulary"
import { isRequiredNode, validateInputSchema } from "./action-schema"
import type {
  CarriedTreeDeclaration,
  ActionAccess,
  ActionMailSection,
  ActionPolicy,
  ActionSection,
  ArrivalSection,
  PromptedSection,
  StationHealthSection,
  LoopSection,
  SessionLifecycleSection,
  SessionCapabilitiesSection,
  GrantReviewSection,
  CheckerSection,
  StationConfig,
  StationMailSection,
  StationAgentsFence,
  StationModels,
} from "./station-config"
import { ROUTE_CREDENTIAL_KINDS } from "./program-accounts"
import { joinMessageTags } from "./mail-tags"
import type { StationActionListing } from "./handle"
import { isMachineDeclaration, type MachineDeclaration } from "./machines"
import { expectCredentialDeclarations } from "./credentials"
import {
  CARRY_SLOT,
  isNonNullObject,
  isOneTrimmedLine,
  refuseUnknownKeys,
  speakably,
  wellFormedName,
} from "./refusals"
import { isSettingsSchema } from "./settings"
import { SHAPES } from "../../protocol/src/garden-template"
import { isStarterBoardName, STARTER_BOARD_NAMES } from "../../protocol/src/garden-starter-boards"
import { CHECKER_HOOKS } from "./permissions"
import { compactOnTarget } from "./handoff"
import { decodeAgentChoice } from "../../protocol/src/decode"
import { modelValueOf } from "./agent-model"

const CONFIG_KEYS = Object.keys({
  id: true,
  title: true,
  icon: true,
  machine: true,
  succeeds: true,
  carries: true,
  settings: true,
  machineOf: true,
  credentials: true,
  loop: true,
  actions: true,
  sessionCapabilities: true,
  grantReview: true,
  checker: true,
  arrival: true,
  prompted: true,
  stationHealth: true,
  sessionLifecycle: true,
  handoffs: true,
  mail: true,
  offers: true,
  models: true,
  agents: true,
  sources: true,
  starterBoard: true,
  childRoles: true,
} satisfies Record<keyof StationConfig, true>)
/** The fields `defineStation` admits on this Tend: a station reads it to
 *  know whether a field it would declare is heard. */
export const STATION_FIELDS: readonly string[] = CONFIG_KEYS
const LOOP_KEYS = Object.keys({ every: true, run: true } satisfies Record<keyof LoopSection<unknown, unknown>, true>)
/** The fields an action section may set on this Tend: a station reads it to
 *  know whether a field it would set is heard. */
export const ACTION_FIELDS: readonly string[] = Object.keys({
  description: true,
  input: true,
  access: true,
  title: true,
  primary: true,
  delegable: true,
  grantResource: true,
  policy: true,
  mail: true,
  confirm: true,
  effect: true,
  readOnly: true,
  run: true,
} satisfies Record<keyof ActionSection<unknown, unknown>, true>)
const ACTION_MAIL_KEYS = Object.keys({ tags: true } satisfies Record<keyof ActionMailSection, true>)
const ACTION_POLICY_KEYS = Object.keys({ callerRef: true, words: true } satisfies Record<keyof ActionPolicy, true>)
const STATION_MAIL_KEYS = Object.keys({ relations: true } satisfies Record<keyof StationMailSection, true>)
const ARRIVAL_KEYS = Object.keys({ run: true } satisfies Record<keyof ArrivalSection<unknown, unknown>, true>)
const PROMPTED_KEYS = Object.keys({ run: true } satisfies Record<keyof PromptedSection<unknown, unknown>, true>)
const STATION_HEALTH_KEYS = Object.keys({ run: true } satisfies Record<keyof StationHealthSection<unknown, unknown>, true>)
const SESSION_LIFECYCLE_KEYS = Object.keys({
  remove: true,
  restore: true,
} satisfies Record<keyof SessionLifecycleSection<unknown, unknown>, true>)
const SESSION_CAPABILITIES_KEYS = Object.keys({ forSession: true, mail: true } satisfies Record<keyof SessionCapabilitiesSection, true>)
const GRANT_REVIEW_KEYS = Object.keys({ review: true } satisfies Record<keyof GrantReviewSection<unknown, unknown>, true>)
const CHECKER_KEYS: readonly string[] = CHECKER_HOOKS satisfies readonly (keyof CheckerSection<unknown, unknown>)[]
const ACTION_ACCESSES = Object.keys({
  all: true,
  station: true,
  context: true,
  user: true,
} satisfies Record<ActionAccess, true>)

const CARRY_KEYS = Object.keys({ from: true, slot: true, requestsTo: true } satisfies Record<keyof CarriedTreeDeclaration, true>)

const expectSucceeds = (succeeds: unknown, id: string): void => {
  if (!Array.isArray(succeeds) || !succeeds.every((name) => typeof name === "string" && wellFormedName.test(name))) {
    speakably("succeeds must list station ids: letters, digits, hyphens or underscores.")
  }
  if (succeeds.includes(id)) speakably(`The station "${id}" does not succeed itself; name the removed stations it takes over.`)
}

export const LOCAL_CARRIES_REFUSAL = "carries needs an ssh machine: a local station already runs beside the trees it would carry."

const expectCarries = (carries: unknown, machine: MachineDeclaration): void => {
  if (!Array.isArray(carries)) speakably("carries must be a list of { from, slot, requestsTo }.")
  if (carries.length > 0 && machine.transport === "local") speakably(LOCAL_CARRIES_REFUSAL)
  const slots = new Set<string>()
  for (const carry of carries) {
    if (!isNonNullObject(carry)) speakably("carries must be a list of { from, slot, requestsTo }.")
    refuseUnknownKeys(carry, CARRY_KEYS, "A carry")
    if (typeof carry.from !== "string" || !isOneTrimmedLine(carry.from, 1024) || carry.from.includes("\0")) {
      speakably("A carry's from is a path on this machine: one trimmed line.")
    }
    if (typeof carry.slot !== "string" || !CARRY_SLOT.test(carry.slot)) {
      speakably(`A carry's slot is a name: a letter or digit, then letters, digits, dots, hyphens or underscores, at most 64, not ending in .ledger.json or .ledger.journal, which name a slot's ledger on the machine — got ${JSON.stringify(carry.slot)}.`)
    }
    if (!isStationId(carry.requestsTo)) {
      speakably(`A carry's requestsTo is the id of the station a file changed on the machine is asked of — got ${JSON.stringify(carry.requestsTo)}.`)
    }
    if (slots.has(carry.slot)) speakably(`The carry slot "${carry.slot}" is declared twice.`)
    slots.add(carry.slot)
  }
}

const isActionAccess = (value: unknown): value is ActionAccess =>
  ACTION_ACCESSES.some((access) => access === value)

export const parseEvery = (every: unknown): number => {
  if (typeof every === "string") {
    const match = every.match(/^([1-9][0-9]*)(s|m)$/)
    if (match !== null) {
      return Number(match[1]) * (match[2] === "s" ? 1_000 : 60_000)
    }
  }
  return speakably(
    `every must be "<n>s" or "<n>m" — got ${JSON.stringify(every)}.`,
  )
}

const expectLoopSection = (loop: unknown): void => {
  if (!isNonNullObject(loop)) {
    speakably("loop must be an object: { every, run }.")
  }
  refuseUnknownKeys(loop, LOOP_KEYS, "loop")
  parseEvery(loop.every)
  if (typeof loop.run !== "function") {
    speakably("loop needs its run(tend, ctx) closure.")
  }
}

const expectActionSection = (name: string, action: unknown): void => {
  const where = `The action "${name}"`
  if (!wellFormedName.test(name)) {
    speakably(
      `The action name "${name}" cannot ride the route namespace: letters, digits, hyphens or underscores — no dots, no spaces.`,
    )
  }
  if (!isNonNullObject(action)) {
    speakably(`${where} must be an object.`)
  }
  refuseUnknownKeys(action, ACTION_FIELDS, where)
  if (
    action.title !== undefined &&
    (typeof action.title !== "string" || !isOneTrimmedLine(action.title, 60))
  ) {
    speakably(`${where} title must be one trimmed line, at most 60 characters.`)
  }
  if (action.primary !== undefined && typeof action.primary !== "boolean") {
    speakably(`${where} primary must be a boolean.`)
  }
  if (action.primary === true && action.title === undefined) {
    speakably(`${where} is primary, so it needs a title — the verb the + speaks.`)
  }
  if (action.access !== undefined && !isActionAccess(action.access)) {
    speakably(`${where} access must be "all", "station", "context", or "user".`)
  }
  if (action.delegable !== undefined && typeof action.delegable !== "boolean") {
    speakably(`${where} delegable must be a boolean.`)
  }
  if (action.delegable === true && action.access === "all") {
    speakably(`${where} may not set delegable: true with access: "all" — it already reaches every station's agents by their own grants.`)
  }
  if (
    typeof action.description !== "string" ||
    action.description.trim().length === 0
  ) {
    speakably(`${where} needs a description — it is served verbatim as the tool's.`)
  }
  if (!isNonNullObject(action.input)) {
    speakably(`${where} needs its declared input schema.`)
  }
  try {
    validateInputSchema(action.input)
  } catch (error) {
    speakably(`${where}'s ${error instanceof Error ? error.message : String(error)}`)
  }
  if (action.grantResource !== undefined) {
    const field = action.grantResource
    const node = typeof field === "string" && Object.hasOwn(action.input, field) ? action.input[field] : undefined
    if (node !== "string" && !(isNonNullObject(node) && node.type === "string" && node.optional !== true)) {
      speakably(`${where} grantResource must name a required string input field.`)
    }
  }
  if (action.policy !== undefined) {
    const policy: unknown = action.policy
    const isWords = (value: unknown): boolean => typeof value === "string" && value.trim() !== ""
    if (!isNonNullObject(policy) || !isWords(policy.callerRef) || !isWords(policy.words)) {
      speakably(`${where} policy must be { callerRef, words }: the ref kind a calling session wears and non-empty words.`)
    }
    refuseUnknownKeys(policy, ACTION_POLICY_KEYS, `${where} policy`)
  }
  if (action.mail !== undefined) {
    if (!isNonNullObject(action.mail) || !Array.isArray(action.mail.tags)) {
      speakably(`${where} mail must be { tags: [...] }.`)
    }
    refuseUnknownKeys(action.mail, ACTION_MAIL_KEYS, `${where} mail`)
    joinMessageTags([action.mail.tags], `${where} mail`)
  }
  if (action.confirm !== undefined) {
    const field = action.confirm
    const node = typeof field === "string" && Object.hasOwn(action.input, field) ? action.input[field] : undefined
    if (node !== "boolean" && !(isNonNullObject(node) && node.type === "boolean")) {
      speakably(`${where} confirm must name a boolean input field.`)
    }
  }
  if (action.readOnly !== undefined && action.readOnly !== true) {
    speakably(`${where} readOnly is true or absent.`)
  }
  if (action.effect !== undefined && action.effect !== "outside" && action.effect !== "deletes") {
    speakably(`${where} effect is "outside" or "deletes".`)
  }
  if (typeof action.run !== "function") {
    speakably(`${where} needs its run(tend, input, ctx) closure.`)
  }
}

const expectMailSection = (mail: unknown): void => {
  if (!isNonNullObject(mail) || typeof mail.relations !== "function") {
    speakably("mail must be an object with a relations(sender, recipient, ctx) closure.")
  }
  refuseUnknownKeys(mail, STATION_MAIL_KEYS, "mail")
}

const expectActionsSection = (actions: unknown): void => {
  if (!isNonNullObject(actions)) {
    speakably("actions must be an object of named actions.")
  }
  for (const [name, action] of Object.entries(actions)) {
    expectActionSection(name, action)
  }
  const primaries = Object.entries(actions)
    .filter(([, action]) => isNonNullObject(action) && action.primary === true)
    .map(([name]) => `"${name}"`)
  if (primaries.length > 1) {
    speakably(`Only one action can be primary — got ${primaries.join(", ")}.`)
  }
}

const expectArrivalSection = (arrival: unknown): void => {
  if (!isNonNullObject(arrival) || typeof arrival.run !== "function") {
    speakably("arrival must be an object with a run(tend, session, ctx) closure.")
  }
  refuseUnknownKeys(arrival, ARRIVAL_KEYS, "arrival")
}

const expectStationHealthSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.run !== "function") {
    speakably("stationHealth must be an object with a run(tend, health, ctx) closure.")
  }
  refuseUnknownKeys(section, STATION_HEALTH_KEYS, "stationHealth")
}

const expectPromptedSection = (prompted: unknown): void => {
  if (!isNonNullObject(prompted) || typeof prompted.run !== "function") {
    speakably("prompted must be an object with a run(tend, event, ctx) closure.")
  }
  refuseUnknownKeys(prompted, PROMPTED_KEYS, "prompted")
}

const expectSessionCapabilitiesSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.forSession !== "function") {
    speakably("sessionCapabilities must be an object with a forSession(session, ctx) closure.")
  }
  refuseUnknownKeys(section, SESSION_CAPABILITIES_KEYS, "sessionCapabilities")
  if (section.mail !== undefined && typeof section.mail !== "function") {
    speakably("sessionCapabilities.mail must be a closure returning \"base\" or \"granted\".")
  }
}

const expectGrantReviewSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.review !== "function") {
    speakably("grantReview must be an object with a review(tend, call, ctx) closure.")
  }
  refuseUnknownKeys(section, GRANT_REVIEW_KEYS, "grantReview")
}

const expectCheckerSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.check !== "function") {
    speakably("checker must be an object with a check(tend, request, ctx) closure.")
  }
  if (section.gated !== undefined && typeof section.gated !== "function") speakably("checker.gated must be a gated(tend, sessions, ctx) closure.")
  refuseUnknownKeys(section, CHECKER_KEYS, "checker")
}

const expectSessionLifecycleSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.remove !== "function") {
    speakably(
      "sessionLifecycle must be an object with a remove(tend, event, ctx) closure.",
    )
  }
  refuseUnknownKeys(section, SESSION_LIFECYCLE_KEYS, "sessionLifecycle")
  if (section.restore !== undefined && typeof section.restore !== "function") {
    speakably(
      "sessionLifecycle's restore must be a restore(tend, session, ctx) closure.",
    )
  }
}

const expectHandoffs = (handoffs: unknown): void => {
  if (!Array.isArray(handoffs)) speakably("handoffs must be an array of handoff strategies: { id, handOff }.")
  const seen = new Set<string>()
  for (const strategy of handoffs) {
    if (!isNonNullObject(strategy) || typeof strategy.id !== "string" || !wellFormedName.test(strategy.id) || typeof strategy.handOff !== "function") {
      speakably("A handoff strategy is { id, handOff(input, operations) }: its id letters, digits, hyphens or underscores.")
    }
    if (strategy.id === compactOnTarget.id) speakably(`The handoff strategy id "${compactOnTarget.id}" is Tend's own; name yours another way.`)
    if (seen.has(strategy.id)) speakably(`The handoff strategy "${strategy.id}" is declared twice.`)
    seen.add(strategy.id)
  }
}

export const admitStation = (config: unknown): void => {
  if (!isNonNullObject(config)) {
    speakably("defineStation needs a configuration object.")
  }
  if (Object.hasOwn(config, "commands")) {
    speakably(
      'defineStation does not know the key "commands" anymore — station commands became actions; rename the section to "actions".',
    )
  }
  if (Object.hasOwn(config, "inbox")) {
    speakably(
      'defineStation does not know the key "inbox" anymore — Tend has no Inbox; draw what needs the person on the station\'s own board and remove the inbox section.',
    )
  }
  refuseUnknownKeys(config, CONFIG_KEYS, "defineStation")
  if (typeof config.id !== "string" || !wellFormedName.test(config.id)) {
    speakably(
      "A station id is required: letters, digits, hyphens or underscores — no dots, no spaces.",
    )
  }
  if (config.id === TEND_STATION_ID) {
    speakably(`The station id "${TEND_STATION_ID}" is Tend's own; choose another id.`)
  }
  if (typeof config.title !== "string" || !isOneTrimmedLine(config.title, 80)) {
    speakably("A station title is required: one trimmed line, at most 80 characters.")
  }
  if (config.icon !== undefined && !isIconName(config.icon)) {
    speakably(
      `icon must be one of the kit's icon names — got ${JSON.stringify(config.icon)}.`,
    )
  }
  if (!isMachineDeclaration(config.machine)) {
    speakably("machine must be written explicitly: local({...}) or ssh({...}).")
  }
  if (config.succeeds !== undefined) expectSucceeds(config.succeeds, config.id)
  if (config.carries !== undefined) expectCarries(config.carries, config.machine)
  if (config.settings !== undefined && !isSettingsSchema(config.settings)) {
    speakably("settings must be a record of setting.text/list/machine/switch declarations.")
  }
  if (config.machineOf !== undefined && typeof config.machineOf !== "function") {
    speakably("machineOf must be a function of the settings answering local({...}) or ssh({...}).")
  }
  if (config.machineOf !== undefined && config.settings === undefined) {
    speakably("machineOf needs settings to read; declare them or write machine alone.")
  }
  if (config.credentials !== undefined) expectCredentialDeclarations(config.credentials)
  if (config.loop !== undefined) expectLoopSection(config.loop)
  if (config.actions !== undefined) expectActionsSection(config.actions)
  if (config.sessionCapabilities !== undefined) expectSessionCapabilitiesSection(config.sessionCapabilities)
  if (config.grantReview !== undefined) expectGrantReviewSection(config.grantReview)
  if (config.checker !== undefined) expectCheckerSection(config.checker)
  if (config.arrival !== undefined) expectArrivalSection(config.arrival)
  if (config.prompted !== undefined) expectPromptedSection(config.prompted)
  if (config.stationHealth !== undefined) expectStationHealthSection(config.stationHealth)
  if (config.sessionLifecycle !== undefined) {
    expectSessionLifecycleSection(config.sessionLifecycle)
  }
  if (config.handoffs !== undefined) expectHandoffs(config.handoffs)
  if (config.mail !== undefined) expectMailSection(config.mail)
  if (config.offers !== undefined) expectOffers(config.offers, config.actions as StationConfig["actions"])
  if (config.models !== undefined) expectModels(config.models)
  if (config.agents !== undefined) expectAgentsFence(config.agents)
  if (config.sources !== undefined) expectBoardSources(config.sources)
  expectStarterBoard(config.starterBoard)
  expectChildRoles(config.childRoles)
}

const expectStarterBoard = (starter: unknown): void => {
  if (!isStarterBoardName(starter)) {
    speakably(`starterBoard is required: the board a Tendy in this role starts with, one of ${STARTER_BOARD_NAMES.join(", ")}.`)
  }
}

const expectChildRoles = (roles: unknown): void => {
  if (!Array.isArray(roles) || !roles.every((role) => typeof role === "string" && wellFormedName.test(role))) {
    speakably("childRoles is required: the station ids a Tendy in this role may start Tendies in, [] when it stands alone.")
  }
  const repeated = roles.find((role, index) => roles.indexOf(role) !== index)
  if (repeated !== undefined) speakably(`childRoles names "${repeated}" twice.`)
}

const BOARD_SOURCE_KEYS = ["shape", "params"]

const expectBoardSource = (name: string, source: unknown): void => {
  const where = `sources.${name}`
  if (!isNonNullObject(source)) speakably(`${where} must be an object: { shape, params }.`)
  const stranger = Object.keys(source).find((key) => !BOARD_SOURCE_KEYS.includes(key))
  if (stranger !== undefined) speakably(`${where} has "${stranger}", which a source does not take. It takes: ${BOARD_SOURCE_KEYS.join(", ")}.`)
  if (!(SHAPES as readonly unknown[]).includes(source.shape)) speakably(`${where}.shape must be one of: ${SHAPES.join(", ")}.`)
  const params = source.params
  if (!Array.isArray(params) || !params.every((param) => typeof param === "string" && wellFormedName.test(param))) {
    speakably(`${where}.params must be a list of parameter names.`)
  }
  const repeated = params.find((param, index) => params.indexOf(param) !== index)
  if (repeated !== undefined) speakably(`${where}.params names "${repeated}" twice.`)
}

const expectBoardSources = (sources: unknown): void => {
  if (!isNonNullObject(sources) || Array.isArray(sources)) speakably("sources must be an object of named sources: { <name>: { shape, params } }.")
  for (const [name, source] of Object.entries(sources)) {
    if (!wellFormedName.test(name)) speakably(`sources: "${name}" is not a name: letters, digits, hyphens or underscores.`)
    expectBoardSource(name, source)
  }
}

/** The `agents` keys this SDK admits: station code feature-detects the
 *  fence by this export before declaring it. */
export const STATION_AGENTS_KEYS = ["programs", "credentials", "providers", "seats"] as const satisfies readonly (keyof StationAgentsFence)[]

const isNamedList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every(entry => typeof entry === "string" && entry.trim() !== "") && new Set(value).size === value.length

const expectSeats = (seats: unknown): void => {
  if (!isNonNullObject(seats)) speakably('agents.seats must be an object keyed by seat: { name: { fence, ladder } }.')
  for (const [name, seat] of Object.entries(seats)) {
    if (!isNonNullObject(seat)) speakably(`agents.seats.${name} must be an object: { fence, ladder }.`)
    refuseUnknownKeys(seat, ["fence", "ladder"], `agents.seats.${name}`)
    if (typeof seat.ladder !== "string" || seat.ladder.trim() === "") speakably(`agents.seats.${name}.ladder must name a ladder.`)
    if (isNonNullObject(seat.fence) && Object.hasOwn(seat.fence, "seats")) speakably(`agents.seats.${name}.fence may not hold seats of its own.`)
    expectAgentsFence(seat.fence)
  }
}

const expectAgentsFence = (agents: unknown): void => {
  if (!isNonNullObject(agents)) speakably('agents must be an object: { programs: ["pi"], credentials?, providers? }.')
  refuseUnknownKeys(agents, STATION_AGENTS_KEYS, "agents")
  if (agents.seats !== undefined) expectSeats(agents.seats)
  const programs = agents.programs
  if (!isNamedList(programs)) speakably("agents.programs must list the programs this station runs, each named once.")
  const credentials = agents.credentials
  if (credentials !== undefined) {
    if (!isNonNullObject(credentials)) speakably('agents.credentials must be an object keyed by program: { pi: ["tag"] }.')
    for (const [program, kinds] of Object.entries(credentials)) {
      if (!programs.includes(program)) speakably(`agents.credentials names "${program}", which agents.programs does not list.`)
      if (!isNamedList(kinds) || !kinds.every(kind => (ROUTE_CREDENTIAL_KINDS as readonly string[]).includes(kind))) {
        speakably(`agents.credentials.${program} must list kinds of credential, each once: ${ROUTE_CREDENTIAL_KINDS.map(kind => `"${kind}"`).join(", ")}.`)
      }
    }
  }
  const providers = agents.providers
  if (providers !== undefined) {
    if (!isNonNullObject(providers)) speakably('agents.providers must be an object: { deny: ["litellm"] }.')
    refuseUnknownKeys(providers, ["deny"], "agents.providers")
    if (providers.deny !== undefined && !isNamedList(providers.deny)) speakably("agents.providers.deny must list model providers, each named once.")
  }
}

/** The `models` keys this SDK admits: station code feature-detects the
 *  section by this export before declaring it. */
export const STATION_MODELS_KEYS = ["maxInputPerMillion", "defaults", "prices"] as const satisfies readonly (keyof StationModels)[]

const MAX_MODEL_DEFAULTS = 8

const expectModels = (models: unknown): void => {
  if (!isNonNullObject(models)) speakably("models must be an object: { maxInputPerMillion, defaults }.")
  refuseUnknownKeys(models, STATION_MODELS_KEYS, "models")
  const cap = models.maxInputPerMillion
  if (typeof cap !== "number" || !Number.isFinite(cap) || cap < 0) {
    speakably("models.maxInputPerMillion must be a price in USD per 1M input tokens: a finite number, zero or more.")
  }
  const defaults = models.defaults
  if (!Array.isArray(defaults) || defaults.length === 0 || defaults.length > MAX_MODEL_DEFAULTS) {
    speakably(`models.defaults must list 1 to ${MAX_MODEL_DEFAULTS} agent choices within the cap, each naming a model.`)
  }
  const declared = new Set(defaults.map((choice: unknown, index: number) => {
    const where = `models.defaults[${index}]`
    const model = decodeAgentChoice(choice, where, speakably).model
    return model === undefined ? speakably(`${where} must name a model.`) : modelValueOf(model)
  }))
  if (models.prices !== undefined) expectPrices(models.prices, declared)
}

const isPrice = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= 0

const expectPrices = (prices: unknown, declared: ReadonlySet<string>): void => {
  if (!isNonNullObject(prices)) speakably("models.prices must be an object keyed by model value: { [model]: { input, output } }.")
  for (const [model, price] of Object.entries(prices)) {
    if (!declared.has(model)) speakably(`models.prices names ${JSON.stringify(model)}, which models.defaults does not declare.`)
    if (!isNonNullObject(price) || !isPrice(price.input) || !isPrice(price.output) || Object.keys(price).length !== 2) {
      speakably(`models.prices[${JSON.stringify(model)}] must be { input, output }: USD per 1M tokens, each a finite number, zero or more.`)
    }
  }
}

const expectOffers = (offers: unknown, actions: StationConfig["actions"]): void => {
  if (!isNonNullObject(offers)) speakably('offers must be an object: { stationFailure: "<action>" }.')
  refuseUnknownKeys(offers, ["stationFailure"], "offers")
  const named = offers.stationFailure
  const action = typeof named === "string" ? actions?.[named] : undefined
  if (action === undefined || action.title === undefined || action.access !== "user") {
    speakably(`offers.stationFailure must name one of this station's titled actions with access: "user" — got ${JSON.stringify(named)}.`)
  }
}

/** The titled actions as the board lists them (ledger 177): name · title ·
 *  primary · whether the schema names a required field. Untitled actions
 *  are an agent's alone and stay off the wire. Pure over the config. */
export const stationActionFacts = (
  config: Pick<StationConfig, "actions" | "offers">,
): Array<{ name: string; title: string; primary?: true; offers?: "station-failure"; takesInput: boolean }> =>
  Object.entries(config.actions ?? {}).flatMap(([name, action]) =>
    action.title === undefined
      ? []
      : [
          {
            name,
            title: action.title,
            takesInput: Object.values(action.input).some(isRequiredNode),
            ...(action.primary === true ? { primary: true as const } : {}),
            ...(config.offers?.stationFailure === name ? { offers: "station-failure" as const } : {}),
          },
        ],
  )

const isCallableAcrossStations = (action: ActionSection<unknown, unknown>): boolean =>
  action.access === "all" || action.delegable === true

const listedAccessOf = (access: ActionAccess | undefined): StationActionListing["access"] =>
  access === "all" || access === "user" ? access : "station"

/** The actions an agent of another station can be granted, as declared. */
export const stationAgentCallableActions = (
  config: Pick<StationConfig, "id" | "title" | "actions">,
): StationActionListing[] =>
  Object.entries(config.actions ?? {}).flatMap(([name, action]) =>
    isCallableAcrossStations(action)
      ? [
          {
            station: config.id,
            stationTitle: config.title,
            action: name,
            operation: `actions.${config.id}.${name}`,
            ...(action.title === undefined ? {} : { title: action.title }),
            description: action.description,
            access: listedAccessOf(action.access),
            delegable: action.delegable === true,
            ...(action.grantResource === undefined ? {} : { grantResource: action.grantResource }),
            ...(action.confirm === undefined ? {} : { confirm: action.confirm }),
            ...(action.effect === undefined ? {} : { effect: action.effect }),
            runsOn: "here" as const,
          },
        ]
      : [],
  )

/** The machine a station runs on once its settings are known: `machineOf`'s
 *  answer, proven a machine the way the literal one was, or the literal. */
export const resolveStationMachine = (
  config: Pick<StationConfig, "machine" | "machineOf">,
  settings: Readonly<Record<string, unknown>>,
): MachineDeclaration => {
  if (config.machineOf === undefined) return config.machine
  const chosen = config.machineOf(settings)
  if (!isMachineDeclaration(chosen)) {
    speakably("machineOf must answer local({...}) or ssh({...}).")
  }
  return chosen
}
