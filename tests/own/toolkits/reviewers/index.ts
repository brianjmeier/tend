import { decodeWith, defineToolkit, doneAll, done, fill, flag, isRecord, json, list, nullable, outcomeOf, refused, REPOSITORY, struct, succeeded, text, valueOf, whole, getTendy, type Answer, type Decoder, type Ending, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { briefOf, changedLetter, CLOSED_ENDS, HEAD_MOVED, noRepositoryWords, NOT_A_TENDY, NOT_OPEN, NOTHING_HANDED, reviewBody, UNKEPT } from "./words"

export { briefOf, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, NOT_OPEN, NOTHING_HANDED, reviewBody, VERDICT_LINE } from "./words"

export const LOOK_MS = 5 * 60_000

export const AUTO_REVIEW = "reviewers.autoReview"

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const post = {
  says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.",
  input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" },
  onlyReads: false,
  call: null,
} as const

type Repository = { readonly owner: string; readonly repo: string }

type Pull = Repository & { readonly number: number; readonly link: string }

type Kept = Pull & { readonly head: string; readonly reviewer: string; readonly shown: string | null }

const kept = struct<Kept>({ owner: text, repo: text, number: whole, link: text, head: text, reviewer: text, shown: nullable(text) })

type Fields<T> = { readonly [K in keyof T]-?: Decoder<T[K]> }

const shape = <T>(fields: Fields<T>): Decoder<T> => ({
  decode: (value, where, refuse) => {
    if (!isRecord(value)) return refuse(`${where} must be an object`)
    return Object.fromEntries(Object.entries(fields).map(([name, decoder]) => [name, (decoder as Decoder<unknown>).decode(value[name], `${where}.${name}`, refuse)])) as T
  },
})

type Author = { readonly login: string; readonly bot: boolean }

type Facts = { readonly number: number; readonly url: string; readonly head: string; readonly state: string; readonly author: Author; readonly tend: string | null }

const facts = shape<Facts>({ number: whole, url: text, head: text, state: text, author: shape<Author>({ login: text, bot: flag }), tend: nullable(text) })

type Listed = { readonly kind: "read"; readonly facts: Facts } | { readonly kind: "failed"; readonly number: number }

const SETTLED: Outcome = { kind: "settled" }

const GITHUB_REPOSITORY = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i

const PASSED = ["PATH", "HOME"]

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const prefixOf = (head: TendyId, repository: Repository): string => `${head}/${repository.owner}/${repository.repo}#`.toLowerCase()

const keyOf = (head: TendyId, pull: Repository & { readonly number: number }): string => `${prefixOf(head, pull)}${pull.number}`

const alive = (tend: Tend, tendy: string): boolean => getTendy(tend.roster(), tendy as TendyId) !== null

const keptIn = (raw: Json | null): Kept | null => {
  const read = decodeWith(kept, raw)
  return read.kind === "decoded" ? read.value : null
}

const repositoryIn = (address: string): Repository | null => {
  const found = GITHUB_REPOSITORY.exec(address.trim())
  return found === null ? null : { owner: found[1]!, repo: found[2]! }
}

const originOf = async (tend: Tend, folder: string): Promise<Repository | null> => {
  const env = PASSED.flatMap((name) => {
    const value = tend.world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })
  const output = await tend.world.processes.run({ program: "git", args: ["-C", folder, "remote", "get-url", "origin"], cwd: folder, env, stdin: new Uint8Array() }, tend.signal)
  return succeeded(output) ? repositoryIn(new TextDecoder().decode(output.stdout)) : null
}

type Chosen = { readonly kind: "none" } | { readonly kind: "repository"; readonly repository: Repository } | { readonly kind: "unnamed"; readonly chosen: string }

const chosenOf = async (tend: Tend): Promise<Chosen> => {
  const read = tend.setting(REPOSITORY, text)
  const chosen = read.kind === "value" ? read.value.trim() : ""
  if (chosen === "") return { kind: "none" }
  const repository = repositoryIn(chosen) ?? (await originOf(tend, chosen))
  return repository === null ? { kind: "unnamed", chosen } : { kind: "repository", repository }
}

const isBot = (author: Author): boolean => author.bot || author.login.toLowerCase().endsWith("[bot]")

const byOthers = (one: Facts): boolean => one.tend !== null && !isBot(one.author) && one.author.login.toLowerCase() !== one.tend.toLowerCase()

const listedOf = (item: Json): Listed | null => {
  if (!isRecord(item)) return null
  if (item["item"] === "failed") return typeof item["number"] === "number" ? { kind: "failed", number: item["number"] } : null
  const read = decodeWith(facts, item["facts"] ?? null)
  return read.kind === "decoded" ? { kind: "read", facts: read.value } : null
}

const pullOf = (repository: Repository, one: Facts): Pull => ({ owner: repository.owner, repo: repository.repo, number: one.number, link: one.url })

const startKey = (pull: Pull, head: string): string => `reviewer of ${pull.link} at ${head}`

const started = async (tend: Tend, key: string, pull: Pull, head: string): Promise<Answer> => {
  const answer = await tend.startHandedOnce(startKey(pull, head), "reviewer", briefOf(pull.link), ["reviewer"])
  const reviewer = valueOf(answer, "started", text)
  if (reviewer.kind !== "value") return answer
  const written = await tend.store.put(key, { ...pull, head, reviewer: reviewer.value, shown: null })
  return written.kind === "written" ? answer : refused("unreachable", UNKEPT)
}

const told = async (tend: Tend, key: string, was: Kept, head: string): Promise<Answer> => {
  const mailed = await tend.mail(was.reviewer as TendyId, changedLetter)
  if (mailed.kind === "refused") return mailed
  const written = await tend.store.put(key, { ...was, head })
  return written.kind === "written" ? mailed : refused("unreachable", UNKEPT)
}

const reviewed = async (tend: Tend, me: TendyId, repository: Repository, one: Facts): Promise<Answer> => {
  const pull = pullOf(repository, one)
  const key = keyOf(me, pull)
  const was = keptIn(await tend.store.get(key))
  if (was !== null && was.head === one.head) return done("already", was.reviewer)
  if (was !== null && alive(tend, was.reviewer)) return told(tend, key, was, one.head)
  return started(tend, key, pull, one.head)
}

const closed = async (tend: Tend, key: string, was: Kept): Promise<Answer> => {
  const ended = alive(tend, was.reviewer) ? await tend.end(was.reviewer as TendyId, CLOSED_ENDS) : done("ended", was.reviewer)
  if (ended.kind === "refused") return ended
  await tend.store.remove(key)
  return ended
}

const forgotten = async (tend: Tend, key: string): Promise<Answer> => {
  await tend.store.remove(key)
  return done("forgotten", key)
}

const inOrder = async <T>(all: readonly T[], each: (one: T) => Promise<Answer>): Promise<readonly Answer[]> => {
  const answers: Answer[] = []
  for (const one of all) answers.push(await each(one))
  return answers
}

const firstRefused = (answers: readonly Answer[]): Outcome => {
  const failed = answers.find((one) => one.kind === "refused")
  return failed === undefined ? SETTLED : outcomeOf(failed)
}

const looking = async (tend: Tend): Promise<Chosen | null> => {
  if (whoOf(tend) === null) return null
  const chosen = await chosenOf(tend)
  return chosen.kind === "none" ? null : chosen
}

const lookThen = async (tend: Tend, chosen: Chosen): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null || chosen.kind === "none") return SETTLED
  if (chosen.kind === "unnamed") return outcomeOf(refused("invalid", noRepositoryWords(chosen.chosen)))
  const repository = chosen.repository
  const read = valueOf(await tend.call("github.pulls", repository), "items", list(json))
  if (read.kind !== "value") return outcomeOf(read)
  const items = read.value.map(listedOf).filter((one): one is Listed => one !== null)
  const open = new Set(items.map((one) => keyOf(me, { ...repository, number: one.kind === "read" ? one.facts.number : one.number })))
  const others = items.flatMap((one) => (one.kind === "read" && one.facts.state === "open" && byOthers(one.facts) ? [one.facts] : []))
  const reviewing = await inOrder(others, (one) => reviewed(tend, me, repository, one))
  const prefix = prefixOf(me, repository)
  const gone = (await tend.store.keys()).filter((key) => key.startsWith(prefix) && !open.has(key))
  const kept = await Promise.all(gone.map(async (key) => [key, keptIn(await tend.store.get(key))] as const))
  const ending = await inOrder(kept, ([key, was]) => (was === null ? forgotten(tend, key) : closed(tend, key, was)))
  return firstRefused([...reviewing, ...ending])
}

type Handed = { readonly key: string; readonly kept: Kept }

const handedTo = async (tend: Tend, owner: Tend): Promise<Handed | Answer> => {
  const me = whoOf(tend)
  const head = whoOf(owner)
  if (me === null || head === null) return refused("denied", NOT_A_TENDY)
  const keys = (await owner.store.keys()).filter((key) => key.startsWith(`${head}/`.toLowerCase()))
  const all = await Promise.all(keys.map(async (key) => ({ key, kept: keptIn(await owner.store.get(key)) })))
  const mine = all.find((one) => one.kept?.reviewer === me)
  return mine === undefined || mine.kept === null ? refused("gone", NOTHING_HANDED) : { key: mine.key, kept: mine.kept }
}

const isHanded = (found: Handed | Answer): found is Handed => "kept" in found

const refOf = (pull: Pull) => ({ owner: pull.owner, repo: pull.repo, number: pull.number })

const viewed = async (tend: Tend, pull: Pull): Promise<{ readonly kind: "facts"; readonly facts: Facts; readonly whole: Json } | Answer> => {
  const read = valueOf(await tend.call("pr.view", refOf(pull)), "facts", json)
  if (read.kind !== "value") return read
  const decoded = decodeWith(facts, read.value)
  return decoded.kind === "decoded" ? { kind: "facts", facts: decoded.value, whole: read.value } : refused("unreachable", `the pull request ${pull.link} could not be read: ${decoded.why}`)
}

const workOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  const view = await viewed(tend, found.kept)
  if (view.kind !== "facts") return view
  const diff = await tend.call("pr.diff", { ...refOf(found.kept), page: 1 })
  if (diff.kind !== "done") return diff
  const shown = await owner.store.put(found.key, { ...found.kept, shown: view.facts.head })
  if (shown.kind !== "written") return refused("unreachable", UNKEPT)
  return doneAll({ pullRequest: found.kept.link, head: view.facts.head, facts: view.whole, diff: diff.done })
}

const postOf = async (tend: Tend, input: { readonly verdict: "approve" | "ask for changes"; readonly words: string }, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  if (found.kept.shown === null) return refused("invalid", HEAD_MOVED)
  const view = await viewed(tend, found.kept)
  if (view.kind !== "facts") return view
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN)
  if (view.facts.head !== found.kept.shown) return refused("invalid", HEAD_MOVED)
  const posted = await owner.call("pr.review", { ...refOf(found.kept), commit: view.facts.head, verdict: "comment", body: reviewBody(input.verdict, input.words) })
  return posted.kind === "done" ? done("posted", input.verdict) : posted
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const spent = (await tend.store.keys()).filter((key) => key.startsWith(`${tendy}/`.toLowerCase()))
  await Promise.all(spent.map((key) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  settings: [],
  secrets: [],
  tools: {},
  listens: [{ id: "look", every: LOOK_MS, when: looking, then: lookThen }],
  publishes: {},
  base: false,
  supervises: null,
  parts: {
    reviewer: {
      tools: {},
      fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
      listens: [],
      skills: [],
      owes: "review.post",
    },
  },
  components: {},
  ended,
})
