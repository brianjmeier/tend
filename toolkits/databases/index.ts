import { defineToolkit, done, doneAll, getTendy, placeWordsOf, refusal, refused, refusesNothing, text, ToolkitId, thrownWords as wordsOf, treeBelow, whole, words, type Answer, type Ending, type Decoder, type Json, type Offered, type Outcome, type Refuses, type RosterEntry, type RowTone, type Tend, type TendyId } from "tend"

import { linesFor, NO_RECIPE, recipeDecoder, recipeRefuses, seedMissingWords, seedNeedsRefusal, withBlock, withoutBlock, type Recipe } from "./checkout"
import { aheadOf, asJson, asked, failedLetter, freeBlock, hasRoom, heldOf, heldWords, isWaiting, leasesOf, missingWords, needsWords, readyLetter, sameBuild, type Asking, type Built, type EnvWrite, type Held, type Lease, type Leases, type Mend } from "./lease"
import { ASK_AFTER_MS, askedOfThePerson, gardenerLetter, holderLetter, keptWords, personQuestion, releasedWords, sparedFor, stepFor, type Step } from "./room"
import { activity, BLOCKS, bringUp, inspect, LINKED, NEEDS, prepare, projectOf, reblock, remove, seed, stopKeeping, takeDown, throughLink, type Connect, type Driver, type Needs, type Up } from "./supabase"

const LEASES = "leases"

const DATABASES = "Databases"

const CLI = "databases.cli"
const MOST = "databases.maxRunning"
const IDLE = "databases.idleLimit"
const CHECKOUT = "databases.checkout"
const AUTOMATIONS = "automations"
const MINUTE = 60_000
const PORT_TRIES = 3

export const BUILD_LOOK_MS = 5_000
export const IDLE_LOOK_MS = MINUTE

const SETTLED: Outcome = { kind: "settled" }

const NOT_A_TENDY = "a database is built for a Tendy, from the worktree it works in: the person and a toolkit's own hand hold none"

const CLOSED = "the call ended before the lease was kept"

const AUTOMATIONS_OFF = "automations are off in this garden, so nothing would build a database: the person turns them on in the garden's settings"

type Changed<T> = { readonly kind: "written"; readonly value: T } | { readonly kind: "closed" }

type Read<T> = { readonly kind: "read"; readonly value: T } | { readonly kind: "refused"; readonly answer: Answer }

const leasesIn = async (tend: Tend): Promise<Leases> => leasesOf(await tend.store.get(LEASES))

const change = async <T>(tend: Tend, step: (leases: Leases) => readonly [Leases, T]): Promise<Changed<T>> => {
  const seen: T[] = []
  const written = await tend.store.update(LEASES, (kept) => {
    const [next, value] = step(leasesOf(kept))
    seen.splice(0, seen.length, value)
    return asJson(next)
  })
  return written.kind === "written" ? { kind: "written", value: seen[0] as T } : { kind: "closed" }
}

const withLease = (leases: Leases, tendy: string, lease: Lease | null): Leases => {
  const { [tendy]: _gone, ...others } = leases
  return lease === null ? others : { ...others, [tendy]: lease }
}

const read = <T>(tend: Tend, id: string, as: Decoder<T>): Read<T> => {
  const setting = tend.setting(id, as)
  return setting.kind === "value" ? { kind: "read", value: setting.value } : { kind: "refused", answer: { kind: "refused", refusal: setting.refusal } }
}

const settingOf = <T>(tend: Tend, id: string, as: Decoder<T>): T => {
  const setting = read(tend, id, as)
  if (setting.kind === "refused") throw new Error(setting.answer.kind === "refused" ? setting.answer.refusal.why : `${id} could not be read`)
  return setting.value
}

const driverOf = (tend: Tend): Driver => ({ world: tend.world, cli: settingOf(tend, CLI, text).trim(), signal: tend.signal })

const NO_ENV: EnvWrite = { kind: "none" }

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const isThere = async (tend: Tend, path: string): Promise<boolean> => (await tend.world.files.kind(path)).kind !== "missing"

const envLinesOf = (recipe: Recipe, connect: Connect): readonly (readonly [string, string])[] =>
  recipe.envFile === "" ? [] : linesFor(recipe.env, connect).map((line) => [line.name, line.value] as const)

const envWritten = async (tend: Tend, worktree: string, recipe: Recipe, connect: Connect): Promise<EnvWrite> => {
  if (recipe.envFile === "") return NO_ENV
  const path = `${worktree}/${recipe.envFile}`
  try {
    if (await throughLink(tend.world, worktree, recipe.envFile)) return { kind: "unwritten", path, why: `it ${LINKED}` }
    const before = (await isThere(tend, path)) ? decoder.decode(await tend.world.files.read(path)) : ""
    await tend.world.files.writeAtomic(path, encoder.encode(withBlock(before, linesFor(recipe.env, connect))))
    return { kind: "written", path }
  } catch (error) {
    return { kind: "unwritten", path, why: wordsOf(error) }
  }
}

const blockCleared = async (tend: Tend, path: string | null): Promise<string | null> => {
  if (path === null) return null
  try {
    if ((await tend.world.files.kind(path)).kind !== "file") return null
    const before = decoder.decode(await tend.world.files.read(path))
    const after = withoutBlock(before)
    if (after === before) return null
    if (after === "") await tend.world.files.remove(path)
    if (after !== "") await tend.world.files.writeAtomic(path, encoder.encode(after))
    return null
  } catch (error) {
    return `${path} could not be written to take the toolkit's lines out: ${wordsOf(error)}`
  }
}

const heldAnswer = async (tend: Tend, tendy: string | null): Promise<Answer> => {
  const leases = await leasesIn(tend)
  const held: Held = heldOf(tendy === null ? null : (leases[tendy] ?? null), leases, settingOf(tend, MOST, whole), tend.world.clock.now())
  return done("lease", held as unknown as Json)
}

const entryOf = (tend: Tend, tendy: string): RosterEntry | null => tend.roster().entries.find((entry) => entry.id === tendy) ?? null

const nameIn = (tend: Tend, tendy: string): string => entryOf(tend, tendy)?.name ?? tendy

const callerTendy = (tend: Tend): TendyId | null => (tend.caller.kind === "tendy" ? tend.caller.who.tendy : null)

const lease = async (tend: Tend, needs: Needs): Promise<Answer> => {
  const tendy = callerTendy(tend)
  if (tendy === null) return refused("denied", NOT_A_TENDY)
  const automations = read(tend, AUTOMATIONS, words(["off", "on"]))
  if (automations.kind === "refused") return automations.answer
  if (automations.value === "off") return refused("invalid", AUTOMATIONS_OFF)
  const entry = getTendy(tend.roster(), tendy)
  const worktree = entry?.worktree ?? null
  if (worktree === null) return refused("invalid", `${entry?.name ?? tendy} works in no worktree on this machine, and a database is built from the supabase folder of the worktree a Tendy works in`)
  if (tend.folder.kind === "refused") return refused("denied", tend.folder.why)
  const recipe = read(tend, CHECKOUT, recipeDecoder)
  if (recipe.kind === "refused") return recipe.answer
  const short = seedNeedsRefusal(recipe.value, needs)
  if (short !== null) return refused("invalid", short)
  const seeding = recipe.value.seed.length > 0 && recipe.value.seedRequires !== ""
  if (seeding && !(await isThere(tend, `${worktree}/${recipe.value.seedRequires}`))) return refused("invalid", seedMissingWords(recipe.value, worktree))
  const inspected = await inspect(tend.world, worktree)
  if (inspected.kind === "refused") return refused("invalid", inspected.why)
  const ask = { tendy, needs, wanted: inspected.digest, workdir: `${tend.folder.path}/${tendy}`, at: tend.world.clock.now() }
  const changed = await change(tend, (leases) => {
    const next = asked(leases[tendy] ?? null, ask)
    return [withLease(leases, tendy, next), next]
  })
  return changed.kind === "written" ? heldAnswer(tend, tendy) : refused("gone", CLOSED)
}

const RELEASED_FOR_THE_PERSON = "databases.releaseFor is the person's Release press on a database's row, or the Gardener's answer for a Tendy in its garden; a Tendy gives its own back with databases.release"

type Asker = { readonly kind: "person" } | { readonly kind: "tendy"; readonly tendy: TendyId } | { readonly kind: "none" }

const PERSON: Asker = { kind: "person" }

const NO_ASKER: Asker = { kind: "none" }

const DATABASES_TOOLKIT = ToolkitId.spelled("databases")

const askerOf = (tend: Tend): Asker => {
  if (tend.caller.kind === "tendy") return { kind: "tendy", tendy: tend.caller.who.tendy }
  if (tend.caller.kind !== "person") return NO_ASKER
  const made = tend.madeBy
  if (made.kind === "caller") return PERSON
  if (made.kind === "offered") return made.toolkit === DATABASES_TOOLKIT ? PERSON : NO_ASKER
  if (made.kind !== "pressed") return NO_ASKER
  const drawnBy = made.pressed.drawnBy
  if (drawnBy.kind === "tendy") return { kind: "tendy", tendy: drawnBy.tendy }
  return drawnBy.kind === "toolkit" && drawnBy.toolkit === DATABASES_TOOLKIT ? PERSON : NO_ASKER
}

const releaseFor = async (tend: Tend, tendy: string): Promise<Answer> => {
  const entry = tend.roster().entries.find((one) => one.id === tendy) ?? null
  const asker = askerOf(tend)
  if (asker.kind === "none" || (asker.kind === "tendy" && entry?.parent !== asker.tendy)) return refused("denied", RELEASED_FOR_THE_PERSON)
  if (entry === null) return refused("invalid", `${tendy} is no Tendy on the roster, so no database was released`)
  return leaving(tend, entry.id)
}

const USING_BY_ITSELF = "databases.using is said by the Tendy that holds the database, by the Gardener of the garden it grows in, or by the person's Keep"

const using = async (tend: Tend, tendy: string): Promise<Answer> => {
  const entry = tend.roster().entries.find((one) => one.id === tendy) ?? null
  const asker = askerOf(tend)
  if (entry === null || asker.kind === "none" || (asker.kind === "tendy" && asker.tendy !== tendy && entry.parent !== asker.tendy)) return refused("denied", USING_BY_ITSELF)
  const now = tend.world.clock.now()
  const idle = settingOf(tend, IDLE, whole)
  const changed = await change(tend, (leases) => {
    const own = leases[tendy] ?? null
    if (own === null || own.state.kind !== "ready") return [leases, null]
    const spared = sparedFor(own.askedTimes, idle)
    return [withLease(leases, tendy, { ...own, asking: null, sparedUntil: now + spared }), spared]
  })
  if (changed.kind !== "written") return refused("gone", CLOSED)
  if (changed.value === null) return refused("invalid", `${entry.name} holds no running database, so there is nothing to keep using`)
  return doneAll({ tendy, sparedFor: changed.value })
}

const release = async (tend: Tend): Promise<Answer> => {
  const tendy = callerTendy(tend)
  return tendy === null ? heldAnswer(tend, null) : leaving(tend, tendy)
}

const leaving = async (tend: Tend, tendy: TendyId): Promise<Answer> => {
  const changed = await change(tend, (leases) => {
    const own = leases[tendy] ?? null
    return [own === null ? leases : withLease(leases, tendy, { ...own, state: { kind: "leaving" } }), null]
  })
  return changed.kind === "written" ? heldAnswer(tend, tendy) : refused("gone", CLOSED)
}

const ownLease = async (tend: Tend): Promise<Lease | null> => {
  const tendy = callerTendy(tend)
  return tendy === null ? null : ((await leasesIn(tend))[tendy] ?? null)
}

const toBuild = async (tend: Tend): Promise<Lease | null> => {
  const leases = await leasesIn(tend)
  const me = callerTendy(tend)
  const own = me === null ? null : (leases[me] ?? null)
  if (own !== null && (own.state.kind === "asked" || own.state.kind === "leaving")) return own
  const living = new Set<string>(tend.roster().entries.map((entry) => entry.id))
  return Object.values(leases).find((one) => one.state.kind === "leaving" && !living.has(one.tendy)) ?? null
}

const toWatch = async (tend: Tend): Promise<Lease | null> => {
  const own = await ownLease(tend)
  return own !== null && own.state.kind === "ready" ? own : null
}

const failedOutcome = (why: string): Outcome => ({ kind: "failed", refusal: refusal("unreachable", why) })

const removed = async (tend: Tend, own: Lease): Promise<Outcome> => {
  const whose = own.tendy === callerTendy(tend) ? "your database" : `the database ${own.tendy} left behind`
  try {
    await remove(driverOf(tend), own.workdir, projectOf(own.tendy))
  } catch (error) {
    return failedOutcome(`${whose} could not be removed, and it is tried again on the next look: ${wordsOf(error)}`)
  }
  const dropped = await change(tend, (leases) => {
    const now = leases[own.tendy] ?? null
    if (now === null || now.state.kind === "leaving") return [withLease(leases, own.tendy, null), true]
    return [withLease(leases, own.tendy, { ...now, built: null, block: null }), false]
  })
  const cleared = dropped.kind === "written" && dropped.value ? await blockCleared(tend, own.envFile) : null
  return cleared === null ? SETTLED : failedOutcome(cleared)
}

type Claimed = { readonly lease: Lease; readonly block: number; readonly built: Built }

const claim = (tendy: string, most: number, at: number) => (leases: Leases): readonly [Leases, Claimed | null] => {
  const now = leases[tendy] ?? null
  if (now === null || now.state.kind !== "asked") return [leases, null]
  if (!now.state.building && !hasRoom(leases, now, most, at)) return [withLease(leases, tendy, { ...now, state: { ...now.state, lookedAt: at } }), null]
  const block = now.block ?? freeBlock(leases, tendy, [])
  if (block === null) return [leases, null]
  const built: Built = now.built !== null && sameBuild(now.built, now) ? now.built : { digest: now.wanted, needs: now.needs, seeded: null }
  const next: Lease = { ...now, block, built, state: { ...now.state, building: true } }
  return [withLease(leases, tendy, next), { lease: next, block, built }]
}

const moveBlock = (tendy: string, tried: readonly number[]) => (leases: Leases): readonly [Leases, number | null] => {
  const now = leases[tendy] ?? null
  const block = freeBlock(leases, tendy, tried)
  if (now === null || block === null) return [leases, null]
  return [withLease(leases, tendy, { ...now, block }), block]
}

const upWithin = async (tend: Tend, driver: Driver, held: Lease, block: number, tried: readonly number[]): Promise<Up> => {
  const project = projectOf(held.tendy)
  const up = await bringUp(driver, held.workdir, project, held.needs)
  if (up.kind !== "port-taken") return up
  if (tried.length + 1 >= PORT_TRIES) return { kind: "failed", why: `its ports were taken in ${PORT_TRIES} blocks in a row: ${up.why}` }
  await takeDown(driver, held.workdir, project)
  const moved = await change(tend, moveBlock(held.tendy, [...tried, block]))
  if (moved.kind !== "written" || moved.value === null) return { kind: "failed", why: `its ports were taken and no other block is free: ${up.why}` }
  await reblock(driver.world, held.workdir, project, moved.value)
  return upWithin(tend, driver, held, moved.value, [...tried, block])
}

const startedUp = async (tend: Tend, driver: Driver, claimed: Claimed): Promise<Up> => {
  const held = claimed.lease
  const worktree = entryOf(tend, held.tendy)?.worktree ?? null
  if (worktree === null) return { kind: "failed", why: "the worktree it is built from is no longer known on this machine" }
  try {
    await prepare(driver.world, worktree, held.workdir, projectOf(held.tendy), claimed.block)
    return await upWithin(tend, driver, held, claimed.block, [])
  } catch (error) {
    return { kind: "failed", why: wordsOf(error) }
  }
}

type Settled =
  | { readonly kind: "ready"; readonly letter: string }
  | { readonly kind: "failed"; readonly why: string; readonly cleared: string | null; readonly mend: Mend }
  | { readonly kind: "changed" }
  | { readonly kind: "leaving" }
  | { readonly kind: "gone"; readonly cleared: string | null }

type CheckedOut = { readonly up: Up; readonly env: EnvWrite; readonly built: Built }

const writtenPath = (env: EnvWrite): string | null => (env.kind === "written" ? env.path : null)

type Place = { readonly cli: string; readonly machine: string }

type Failure = { readonly why: string; readonly mend: Mend }

const YOURS: Mend = { kind: "yours" }

const failureOf = (up: Exclude<Up, { readonly kind: "up" }>, place: Place): Failure =>
  up.kind === "missing" ? { why: missingWords(up.missing, place.cli, place.machine), mend: { kind: "the person's", machine: place.machine } } : { why: up.why, mend: YOURS }

const nothingStarted = (up: Up): boolean => up.kind === "missing" && up.missing !== "room"

const settle = (tendy: string, checked: CheckedOut, now: number, downWhy: string | null, place: Place) => (leases: Leases): readonly [Leases, Settled] => {
  const { up, built } = checked
  const held = leases[tendy] ?? null
  const left = downWhy === null ? null : built
  if (held === null) return [leases, { kind: "gone", cleared: writtenPath(checked.env) }]
  if (held.state.kind === "leaving") return [withLease(leases, tendy, { ...held, built: up.kind === "up" ? built : left }), { kind: "leaving" }]
  if (held.state.kind !== "asked" || !sameBuild(built, held)) {
    const since = held.state.kind === "asked" ? held.state.since : now
    return [withLease(leases, tendy, { ...held, built: left, state: { kind: "asked", building: false, since, lookedAt: now, toldStuck: false } }), { kind: "changed" }]
  }
  if (up.kind === "up") return [withLease(leases, tendy, { ...held, built, usedAt: now, touchedAt: now, asking: null, state: { kind: "ready", connect: up.connect, counted: null } }), { kind: "ready", letter: readyLetter(up.connect, checked.env, built.seeded) }]
  const failure = failureOf(up, place)
  const why = downWhy === null ? failure.why : `${failure.why}; and what was started could not be taken down: ${downWhy}`
  return [withLease(leases, tendy, { ...held, built: left, block: null, envFile: null, state: { kind: "failed", why } }), { kind: "failed", why, cleared: held.envFile, mend: failure.mend }]
}

const tookDown = async (driver: Driver, held: Lease): Promise<string | null> => {
  try {
    await takeDown(driver, held.workdir, projectOf(held.tendy))
    return null
  } catch (error) {
    return wordsOf(error)
  }
}

const stillWanted = async (tend: Tend, claimed: Claimed): Promise<boolean> => {
  const now = (await leasesIn(tend))[claimed.lease.tendy] ?? null
  return now !== null && now.state.kind === "asked" && sameBuild(claimed.built, now)
}

const tell = async (tend: Tend, letter: string): Promise<Outcome> => {
  const me = callerTendy(tend)
  if (me === null) return SETTLED
  const told = await tend.mail(me, letter)
  return told.kind === "refused" ? { kind: "failed", refusal: told.refusal } : SETTLED
}

const takenAsItIs = (own: Lease, recipe: Recipe): boolean => own.built === null || (sameBuild(own.built, own) && (recipe.seed.length === 0 || own.built.seeded !== null))

const takenDownFirst = async (tend: Tend, driver: Driver, own: Lease, recipe: Recipe): Promise<Outcome | null> => {
  if (takenAsItIs(own, recipe)) return null
  const left = await tookDown(driver, own)
  if (left !== null) return failedOutcome(`your old database could not be taken down before the new one is built, and it is tried again on the next look: ${left}`)
  await change(tend, (leases) => {
    const now = leases[own.tendy] ?? null
    return [now === null ? leases : withLease(leases, own.tendy, { ...now, built: null }), null]
  })
  return null
}

const withEnvFile = (tendy: string, path: string) => (leases: Leases): readonly [Leases, null] => {
  const now = leases[tendy] ?? null
  return [now === null ? leases : withLease(leases, tendy, { ...now, envFile: path }), null]
}

const checkedOut = async (tend: Tend, driver: Driver, claimed: Claimed, recipe: Recipe, connect: Connect): Promise<CheckedOut> => {
  const built = claimed.built
  const up: Up = { kind: "up", connect }
  const worktree = entryOf(tend, claimed.lease.tendy)?.worktree ?? null
  if (worktree === null) return { up: { kind: "failed", why: "the worktree it is built from is no longer known on this machine" }, env: NO_ENV, built }
  const env = await envWritten(tend, worktree, recipe, connect)
  if (env.kind === "written") await change(tend, withEnvFile(claimed.lease.tendy, env.path))
  if (recipe.seed.length === 0 || built.seeded !== null) return { up, env, built }
  const seeded = await seed(driver, worktree, recipe.seed, envLinesOf(recipe, connect))
  if (seeded.kind === "failed") return { up: { kind: "failed", why: seeded.why }, env, built }
  return { up, env, built: { ...built, seeded: recipe.seed } }
}

const failedTold = async (tend: Tend, why: string, path: string | null, mend: Mend): Promise<Outcome> => tell(tend, failedLetter(why, await blockCleared(tend, path), mend))

const build = async (tend: Tend, own: Lease): Promise<Outcome> => {
  const driver = driverOf(tend)
  const recipe = settingOf(tend, CHECKOUT, recipeDecoder)
  const first = await takenDownFirst(tend, driver, own, recipe)
  if (first !== null) return first
  const claimed = await change(tend, claim(own.tendy, settingOf(tend, MOST, whole), tend.world.clock.now()))
  if (claimed.kind !== "written" || claimed.value === null) return SETTLED
  const up = await startedUp(tend, driver, claimed.value)
  const wanted = up.kind === "up" && (await stillWanted(tend, claimed.value))
  const checked: CheckedOut = wanted && up.kind === "up" ? await checkedOut(tend, driver, claimed.value, recipe, up.connect) : { up, env: NO_ENV, built: claimed.value.built }
  const stays = checked.up.kind === "up" && (await stillWanted(tend, claimed.value))
  const downWhy = stays || nothingStarted(checked.up) ? null : await tookDown(driver, claimed.value.lease)
  const after = await change(tend, settle(own.tendy, checked, tend.world.clock.now(), downWhy, { cli: driver.cli, machine: placeWordsOf(tend.machine) }))
  if (after.kind !== "written") return SETTLED
  if (after.value.kind === "gone") {
    await tend.world.files.remove(own.workdir)
    await blockCleared(tend, after.value.cleared)
  }
  if (after.value.kind === "ready") return tell(tend, after.value.letter)
  if (after.value.kind === "failed") return failedTold(tend, after.value.why, after.value.cleared, after.value.mend)
  return SETTLED
}

const work = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const own = (await leasesIn(tend))[seen.tendy] ?? null
  if (own === null) return SETTLED
  if (own.state.kind === "leaving") return removed(tend, own)
  if (own.state.kind === "asked" && own.tendy === callerTendy(tend)) return build(tend, own)
  return SETTLED
}

const sameReady = (held: Lease | null, seen: Lease): held is Lease => held !== null && held.state.kind === "ready" && held.built !== null && seen.built !== null && held.built.digest === seen.built.digest && held.block === seen.block

const watch = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  if (seen.state.kind !== "ready") return SETTLED
  const driver = driverOf(tend)
  const counted = seen.state.counted
  const atRest = entryOf(tend, seen.tendy)?.state.kind === "idle"
  const read = await activity(driver, projectOf(seen.tendy), seen.state.connect)
  const now = tend.world.clock.now()
  const touched = typeof read !== "string" && (read.connections > 0 || (counted !== null && read.transactions !== counted))
  const used = typeof read === "string" || touched || !atRest
  const nowCounted = typeof read === "string" ? counted : read.transactions
  const usedAt = used ? now : seen.usedAt
  const touchedAt = touched ? now : seen.touchedAt
  if (!seen.kept && now - usedAt >= settingOf(tend, IDLE, whole)) {
    await stopKeeping(driver, seen.workdir)
    await change(tend, (leases) => {
      const held = leases[seen.tendy] ?? null
      return [sameReady(held, seen) ? withLease(leases, seen.tendy, { ...held, state: { kind: "stopped", unusedFor: now - usedAt } }) : leases, null]
    })
    return SETTLED
  }
  await change(tend, (leases) => {
    const held = leases[seen.tendy] ?? null
    if (!sameReady(held, seen) || held.state.kind !== "ready") return [leases, null]
    return [withLease(leases, seen.tendy, { ...held, usedAt: Math.max(held.usedAt, usedAt), touchedAt: Math.max(held.touchedAt, touchedAt), state: { ...held.state, counted: nowCounted } }), null]
  })
  return SETTLED
}

const toFree = async (tend: Tend): Promise<Lease | null> => {
  const own = await ownLease(tend)
  const now = tend.world.clock.now()
  if (own === null || !isWaiting(own) || now - own.state.since < ASK_AFTER_MS) return null
  const leases = await leasesIn(tend)
  return aheadOf(leases, own, now) === 0 && !hasRoom(leases, own, settingOf(tend, MOST, whole), now) ? own : null
}

const gardenerIn = (tend: Tend, tendy: string): string | null => entryOf(tend, tendy)?.parent ?? null

type Decided = { readonly step: Step; readonly leases: Leases; readonly waiter: Lease }

const withHolder = (leases: Leases, holder: Lease, change: Partial<Lease>): Leases => withLease(leases, holder.tendy, { ...holder, ...change })

const decided = (tendy: string, now: number, idle: number, gardenerOf: (tendy: string) => string | null) => (leases: Leases): readonly [Leases, Decided | null] => {
  const waiter = leases[tendy] ?? null
  if (waiter === null || !isWaiting(waiter)) return [leases, null]
  const step = stepFor(leases, waiter, now, gardenerOf)
  const seen = { step, leases, waiter }
  if (step.kind === "wait") return [leases, seen]
  if (step.kind === "stuck") {
    const asking: Asking = { who: "person", for: tendy, at: now }
    const held = Object.values(leases).filter((one) => one.tendy !== tendy && one.state.kind === "ready")
    const asked = held.reduce((all, holder) => withHolder(all, holder, { asking }), leases)
    return [withLease(asked, tendy, { ...waiter, state: { ...waiter.state, toldStuck: true } }), seen]
  }
  if (step.kind === "spare") return [withHolder(leases, step.holder, { asking: null, sparedUntil: now + sparedFor(step.holder.askedTimes, idle) }), seen]
  if (step.kind === "ask-gardener") return [withHolder(leases, step.holder, { asking: { who: "gardener", for: tendy, at: now } }), seen]
  const asked = withHolder(leases, step.holder, { asking: { who: "holder", for: tendy, at: now }, askedTimes: step.holder.askedTimes + 1 })
  return [withLease(asked, tendy, { ...waiter, state: { ...waiter.state, toldStuck: false } }), seen]
}

const mailed = async (tend: Tend, to: string, letter: string): Promise<Outcome> => {
  const told = await tend.mail(to as TendyId, letter)
  return told.kind === "refused" ? { kind: "failed", refusal: told.refusal } : SETTLED
}

const askForRoom = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const now = tend.world.clock.now()
  const idle = settingOf(tend, IDLE, whole)
  const changed = await change(tend, decided(seen.tendy, now, idle, (tendy) => gardenerIn(tend, tendy)))
  if (changed.kind !== "written" || changed.value === null) return SETTLED
  const { step, leases, waiter } = changed.value
  const named = (tendy: string): string => nameIn(tend, tendy)
  if (step.kind === "ask-gardener") return mailed(tend, step.gardener, gardenerLetter(named, waiter, step.holder, now))
  if (step.kind !== "ask-holder") return SETTLED
  return mailed(tend, step.holder.tendy, holderLetter(named, waiter, step.holder, gardenerIn(tend, step.holder.tendy), now, sparedFor(step.holder.askedTimes + 1, idle)))
}

const offeredFor = async (tend: Tend): Promise<readonly Offered[]> => {
  const own = await ownLease(tend)
  if (own === null) return []
  const leases = await leasesIn(tend)
  const idle = settingOf(tend, IDLE, whole)
  const named = (tendy: string): string => nameIn(tend, tendy)
  return askedOfThePerson(leases, own).map((holder) => ({
    question: personQuestion(named, own, holder),
    yes: { label: "Release", consequence: releasedWords(named, own, holder), call: { tool: "databases.releaseFor", input: { tendy: holder.tendy } } },
    no: { label: "Keep", consequence: keptWords(named, holder, sparedFor(holder.askedTimes, idle)), call: { tool: "databases.using", input: { tendy: holder.tendy } } },
  }))
}

const sameOffers = (one: readonly Offered[], other: readonly Offered[]): boolean => JSON.stringify(one) === JSON.stringify(other)

const toOffer = async (tend: Tend): Promise<readonly Offered[] | null> => {
  const choices = await offeredFor(tend)
  return sameOffers(choices, tend.offered()) ? null : choices
}

const offerRoom = async (tend: Tend, choices: readonly Offered[]): Promise<Outcome> => {
  const offered = await tend.offer(choices)
  return offered.kind === "refused" ? { kind: "failed", refusal: offered.refusal } : SETTLED
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const own = (await leasesIn(tend))[tendy] ?? null
  if (own === null) return
  await change(tend, (leases) => [withLease(leases, tendy, { ...own, state: { kind: "leaving" } }), null])
  await remove(driverOf(tend), own.workdir, projectOf(tendy))
  await change(tend, (leases) => [withLease(leases, tendy, null), null])
  const cleared = await blockCleared(tend, own.envFile)
  if (cleared !== null) throw new Error(cleared)
}

const toneOf = (held: Held): RowTone => {
  if (held.kind === "ready") return "ok"
  if (held.kind === "building" && held.waits !== null) return "waits"
  return held.kind === "failed" ? "warn" : "plain"
}

const addressOf = (held: Held): string | null => {
  if (held.kind !== "ready") return null
  try {
    return new URL(held.connect.dbUrl).host
  } catch {
    return null
  }
}

const notOwnWords = (tend: Tend, asker: Asker, tendy: string, kept: boolean): string => {
  const who = asker.kind === "tendy" ? nameIn(tend, asker.tendy) : "A toolkit's own hand"
  const name = nameIn(tend, tendy)
  const left = kept ? "it was not kept: the person keeps any database with Keep" : "it is kept as it was: the person stops keeping any database with Stop keeping"
  return `${who} keeps only its own database, and ${name}'s is not its own, so ${left} on its row in Databases.`
}

const keep = async (tend: Tend, tendy: string, kept: boolean): Promise<Answer> => {
  const asker = askerOf(tend)
  if (asker.kind === "none" || (asker.kind === "tendy" && asker.tendy !== tendy)) return refused("denied", notOwnWords(tend, asker, tendy, kept))
  const seen = heldInTree(tend)
  const changed = await change(tend, (leases) => {
    const own = leases[tendy] ?? null
    return own === null || !seen(tendy) ? [leases, false] : [withLease(leases, tendy, { ...own, kept }), true]
  })
  if (changed.kind !== "written") return refused("gone", CLOSED)
  if (changed.value) return doneAll({ tendy, kept })
  const name = nameIn(tend, tendy)
  return refused("invalid", `${name} holds no database you can see, so ${kept ? "none was kept" : "there is none to stop keeping"}`)
}

const KEPT_WORDS = "kept, so it is not stopped when unused"

const keepPress = (tendy: string, kept: boolean): Json =>
  kept ? { label: "Stop keeping", tool: "databases.keep", input: { tendy, kept: false }, open: [], glyph: "off" } : { label: "Keep", tool: "databases.keep", input: { tendy, kept: true }, open: [], glyph: "on" }

const releaseAsked = (name: string): Json => ({ question: `Release ${name}'s database?`, says: `It is stopped and removed with all its data, and nothing of it is left. ${name} is not told; it asks for a new one when it needs one.` })

const isHome = (tend: Tend): boolean => getTendy(tend.roster(), tend.caller.garden)?.parent === null

const heldInTree = (tend: Tend): ((tendy: string) => boolean) => {
  const roster = tend.roster()
  const garden = tend.caller.garden
  if (isHome(tend)) return () => true
  const tree = new Set<string>([garden, ...treeBelow(roster, garden).map((entry) => entry.id)])
  return (tendy) => tree.has(tendy)
}

const published = async (tend: Tend): Promise<Json> => {
  const leases = await leasesIn(tend)
  const most = settingOf(tend, MOST, whole)
  const inTree = heldInTree(tend)
  const items = Object.values(leases)
    .filter((one) => inTree(one.tendy))
    .sort((left, right) => left.tendy.localeCompare(right.tendy))
    .map((one) => {
      const held = heldOf(one, leases, most, tend.world.clock.now())
      const name = nameIn(tend, one.tendy)
      return {
        id: one.tendy,
        title: name,
        end: one.kept ? `${needsWords(one.needs)}; ${KEPT_WORDS}` : needsWords(one.needs),
        word: heldWords(held),
        tone: toneOf(held),
        address: addressOf(held),
        opens: one.tendy,
        asks: releaseAsked(name),
        press: { label: "Release", tool: "databases.releaseFor", input: { tendy: one.tendy }, open: [], glyph: "trash" },
        also: held.kind === "ready" || held.kind === "stopped" ? keepPress(one.tendy, one.kept) : null,
        group: DATABASES,
        tags: [],
        progress: null,
      }
    })
  if (items.length === 0 && !isHome(tend)) return { from: DATABASES, kind: "not here" }
  return { from: DATABASES, groups: [{ name: DATABASES, waits: false }], items }
}

const cliRefuses: Refuses = (value) => (typeof value === "string" && value.trim() !== "" ? null : "the Supabase program is a name found on the PATH, such as supabase, or a path to it; it cannot be empty")


export default defineToolkit({
  id: "databases",
  name: DATABASES,
  settings: [
    { id: CLI, label: "The Supabase program that builds each database", default: "supabase", control: { kind: "text", trims: true }, refuses: cliRefuses, critical: { why: "it names the program run to build each database" } },
    { id: MOST, label: "The most databases running or being built at once on this machine", default: 8, control: { kind: "count", least: 1, most: BLOCKS }, refuses: refusesNothing, critical: null },
    { id: IDLE, label: "Stop a database, keeping its data, once it and its Tendy sit unused this long", default: 7_200_000, control: { kind: "duration", least: MINUTE }, refuses: refusesNothing, critical: null },
    { id: CHECKOUT, label: "How a checkout is pointed at its database and seeded: the env file and its lines, and the seed command with what it needs", default: NO_RECIPE, control: { kind: "json" }, refuses: recipeRefuses, critical: { why: "it names the command run to seed each database" } },
  ],
  secrets: [],
  tools: {
    lease: {
      says: "Asks Tend for a database of your own, built from the supabase/config.toml of your worktree on the machine you run on: db is the database alone, auth adds the API and sign-in, full adds realtime. It answers at once with the lease as it stands, builds the database in the background and mails you when it is ready. Where your worktree holds a supabase/config.toml, this is the only way you get a database: never start, stop or reconfigure a database stack any other way, and never connect to one you did not lease, the repository's shared one included, since other Tendies and the person work on them. You hold one database: run suites against it one at a time, and for a clean one between them give it back with databases.release and ask again, which builds it fresh and seeds it again. If it fails because the machine lacks something, ask the person with messages.ask, and never install or start that thing yourself. Asking again after your migrations, seeds or functions changed builds it again; asking again for a stopped one starts it with its data kept. Where your worktree holds no supabase/config.toml, Tend builds no database and you never add one: follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.",
      input: { needs: { type: "string", enum: NEEDS } },
      onlyReads: false,
      call: (tend, input) => lease(tend, input.needs),
    },
    held: {
      says: "Your database as it stands: none, being built (and whether it waits for room), ready with what connects to it, stopped after sitting unused, or failed with why.",
      input: {},
      onlyReads: true,
      call: (tend) => heldAnswer(tend, callerTendy(tend)),
    },
    release: {
      says: "Gives your database back: it is stopped and removed with its data, and nothing of it is left.",
      input: {},
      onlyReads: false,
      call: release,
    },
    keep: {
      says: "Keeps your own database from the idle stop, naming yourself as the tendy: with kept true it is not stopped however long it sits unused, and with kept false it is stopped again once it sits unused for the idle limit. It is also the person's Keep and Stop keeping on any database's row.",
      input: { tendy: "string", kept: "boolean" },
      onlyReads: false,
      call: (tend, input) => keep(tend, input.tendy, input.kept),
    },
    using: {
      says: "Says a database is still in use when you are asked whether it can be given back, naming the Tendy that holds it: yourself, or a Tendy in your garden when you are its Gardener. It is not asked again for a while, longer each time it is asked. Say it only when the work still needs that database; when the work is done, give it back instead.",
      input: { tendy: "string" },
      onlyReads: false,
      call: (tend, input) => using(tend, input.tendy),
    },
    releaseFor: {
      says: "Gives back the database of the Tendy it names, as that Tendy's own release would, and tells it nothing: the person's Release press on a database's row, and the Gardener's answer when it is asked whether a Tendy in its garden still needs its database. Refused to anyone else.",
      input: { tendy: "string" },
      onlyReads: false,
      call: (tend, input) => releaseFor(tend, input.tendy),
    },
  },
  listens: [
    { id: "build", every: BUILD_LOOK_MS, when: toBuild, then: work },
    { id: "take-back", every: IDLE_LOOK_MS, when: toWatch, then: watch },
    { id: "ask-for-room", every: IDLE_LOOK_MS, when: toFree, then: askForRoom },
    { id: "offer-room", every: IDLE_LOOK_MS, when: toOffer, then: offerRoom },
  ],
  publishes: {
    leases: { shape: "list", every: MINUTE, params: [], read: published },
  },
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended,
})
