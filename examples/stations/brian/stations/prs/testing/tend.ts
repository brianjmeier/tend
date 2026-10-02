/**
 * A world into a running Pull requests store, through the code behind it:
 * Brian presses, workers report, time passes — and the harness answers what
 * happened out in the world and what Brian sees now. Like `board.ts`, this
 * is the one file that knows the implementation: the store, its Io, the
 * shape GitHub's answer takes.
 */

import type { PullNode } from "../facts"
import type { Io } from "../lanes"
import { currentSession, PR_BOARD, type Report, type Session } from "../memory"
import { resetProviderWall } from "../rules"
import { prItemsOf } from "../published"
import { GitHubRateLimited, makeStore } from "../store"
import { BASE_HEAD, seenRows } from "./board"
import type { LedgerRecord } from "../lib/ledger"
import { findOrCreateSession } from "../lib/find-or-create-session"
import { memoryBoard } from "./memory-board"
import { prMonitor, tickStation } from "../checks"
import { sessionOfProvided } from "../lib/lane-session"
import type { SessionAwaitAnswer, SessionAwaitInput } from "tend"
import { DEV, headOf, loginOf, myVerdictStateOf, NOW, type Happened, type HeldFor, type Memory, type Mode, type Pull, type Seen, type WorkerState, type World, type WorldPull } from "./world"

const OLDER_HEAD = "f".repeat(40)
const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

const iso = (ms: number) => new Date(ms).toISOString()

const ROLLUP = { green: "SUCCESS", failing: "FAILURE", running: "PENDING" } as const

/** GitHub's answer for one pull request, as the query shapes it. */
export const nodeOf = (pull: WorldPull, world: World, now: number): PullNode => {
  const dev = world.me ?? DEV
  const bot = world.reviewBot ?? "coderabbitai"
  const author = loginOf(pull.author ?? "reviewer-alpha", dev)
  const head = pull.head ?? headOf(pull.number)
  const committedAt = now - (pull.headAgeMinutes ?? 60) * MINUTE_MS
  const myReviewedAt = committedAt + (pull.myReviewAt === head ? MINUTE_MS : -MINUTE_MS)
  const ci = pull.ci ?? "green"
  const botReviewedAt = pull.reviewBot === "reviewedHead" ? head : pull.reviewBot === "reviewedOlderHead" ? OLDER_HEAD : null
  return {
    number: pull.number,
    title: pull.title ?? `PR ${pull.number}`,
    url: `https://github.com/${world.repository ?? "acme/repo"}/pull/${pull.number}`,
    createdAt: iso(now - (pull.waitingHours ?? 1) * HOUR_MS),
    author: { login: author },
    headRefOid: head,
    headRefName: pull.branch ?? `${author}/the-${pull.number}`,
    baseRefName: pull.base ?? "main",
    baseRefOid: BASE_HEAD,
    baseRef: { target: { oid: pull.baseHead ?? BASE_HEAD } },
    isDraft: pull.isDraft ?? false,
    isCrossRepository: pull.isCrossRepository ?? false,
    mergeable: pull.hasConflicts ? "CONFLICTING" : "MERGEABLE",
    reviewDecision: (pull.changesRequestedBy ?? []).length > 0 || (pull.changesRequestedAtOlderHeadBy ?? []).length > 0 || pull.reviewBot === "changesRequested" ? "CHANGES_REQUESTED" : pull.isApproved ? "APPROVED" : pull.isApprovalShort ? "REVIEW_REQUIRED" : null,
    autoMergeRequest: pull.isAutoMergeOn ? { enabledAt: iso(now) } : null,
    mergeQueueEntry: pull.isQueued ? { position: pull.queuePosition ?? 1 } : null,
    queueEvents: { nodes: pull.dequeuedReason === undefined ? [] : [{ __typename: "RemovedFromMergeQueueEvent", createdAt: iso(committedAt + MINUTE_MS), reason: pull.dequeuedReason }] },
    labels: { pageInfo: { hasNextPage: false }, nodes: pull.isAdr ? [{ name: "adr" }] : [] },
    reviewRequests: { nodes: (pull.requestedReviewers ?? []).map((login) => ({ requestedReviewer: { login: loginOf(login, dev) } })) },
    commits: { nodes: [{ commit: { committedDate: iso(committedAt), statusCheckRollup: ci === "unknown" ? null : { state: ROLLUP[ci] }, author: { user: { login: loginOf(pull.lastCommitBy ?? pull.author ?? "reviewer-alpha", dev) } } } }] },
    myReviews: { nodes: pull.myReviewAt === undefined ? [] : [{ commit: { oid: pull.myReviewAt }, submittedAt: iso(myReviewedAt) }] },
    myVerdicts: { nodes: pull.myVerdictAt === undefined ? [] : [{ commit: { oid: pull.myVerdictAt }, state: myVerdictStateOf(pull) }] },
    botReviews: { nodes: botReviewedAt === null ? [] : [{ commit: { oid: botReviewedAt } }] },
    latestReviews: { nodes: [
      ...changeRequestsOf(pull.changesRequestedBy, head, dev),
      ...changeRequestsOf(pull.changesRequestedAtOlderHeadBy, OLDER_HEAD, dev),
      ...(pull.reviewBot === "changesRequested" ? [{ author: { login: bot }, state: "CHANGES_REQUESTED" as const, commit: { oid: head }, submittedAt: null }] : []),
      ...(pull.myReviewAt === undefined ? [] : [{ author: { login: dev }, state: "COMMENTED" as const, commit: { oid: pull.myReviewAt }, submittedAt: iso(myReviewedAt) }]),
      ...claimReviewsOf(pull, head, dev, now),
    ] },
    comments: { nodes: [
      ...(pull.hasNudgedThisHead ? [{ author: { login: dev }, body: `@${bot} I pushed, please rereview`, createdAt: iso(committedAt + MINUTE_MS) }] : []),
      ...claimCommentsOf(pull, head, dev, now),
      ...rereviewAsksOf(pull, dev, now, myReviewedAt),
    ] },
    reviewThreads: {
      nodes: (pull.threads ?? []).map((thread) => ({
        isResolved: thread.isResolved ?? false,
        opening: { nodes: [{ author: { __typename: thread.isBot ? "Bot" : "User", login: loginOf(thread.by, dev) }, body: thread.severity === undefined ? "a finding" : `${thread.severity} Badge a finding`, pullRequestReview: { state: thread.in ?? "COMMENTED" } }] },
        latest: { nodes: [{ author: { login: loginOf(thread.lastBy ?? thread.by, dev) } }] },
      })),
    },
  }
}

/** Each reviewer's standing change request, at the head it was made on. */
const changeRequestsOf = (logins: string[] | undefined, at: string, dev: string): PullNode["latestReviews"]["nodes"] =>
  (logins ?? []).map((login) => ({ author: { login: loginOf(login, dev) }, state: "CHANGES_REQUESTED", commit: { oid: at }, submittedAt: null }))

/** The claim protocol's comments, as another agent (or we) would have left them. */
const claimCommentsOf = (pull: WorldPull, head: string, dev: string, now: number): PullNode["comments"]["nodes"] => {
  const claim = pull.reviewClaim
  if (claim === undefined) return []
  const agent = claim.agent ?? "prra"
  const at = claim.atOlderHead ? OLDER_HEAD : head
  const by = loginOf(claim.by, dev)
  const claimedAt = now - (claim.hoursAgo ?? 1) * HOUR_MS
  return [
    { author: { login: by }, body: `<!-- ${agent}:claim head=${at} -->\n🤖 Automated review by ${agent} started at head ${at.slice(0, 7)}.`, createdAt: iso(claimedAt) },
    ...(claim.isClosed ? [{ author: { login: by }, body: `<!-- ${agent}:close head=${at} -->\n🤖 ${agent}'s review is posted.`, createdAt: iso(claimedAt + MINUTE_MS) }] : []),
    ...(claim.closedBy === undefined ? [] : [{ author: { login: claim.closedBy }, body: `<!-- ${claim.closedBy}:close head=${at} -->`, createdAt: iso(claimedAt + MINUTE_MS) }]),
  ]
}

/** The claimer's review, landed at the head it claimed — a minute after the claim, or a minute before it. */
const claimReviewsOf = (pull: WorldPull, head: string, dev: string, now: number): PullNode["latestReviews"]["nodes"] => {
  const claim = pull.reviewClaim
  if (claim === undefined || (!claim.isReviewed && !claim.wasReviewedBeforeClaim)) return []
  const claimedAt = now - (claim.hoursAgo ?? 1) * HOUR_MS
  const reviewedAt = claim.wasReviewedBeforeClaim ? claimedAt - MINUTE_MS : claimedAt + MINUTE_MS
  return [{ author: { login: loginOf(claim.by, dev) }, state: "COMMENTED", commit: { oid: claim.atOlderHead ? OLDER_HEAD : head }, submittedAt: iso(reviewedAt) }]
}

/** An ask to look again, as the author types it. */
const rereviewAsksOf = (pull: WorldPull, dev: string, now: number, myReviewedAt: number): PullNode["comments"]["nodes"] => {
  const ask = pull.rereviewAsk
  if (ask === undefined) return []
  const askedAt = ask.beforeMyReview ? myReviewedAt - MINUTE_MS : ask.at ?? now - 5 * MINUTE_MS
  return [{ author: { login: loginOf(ask.by ?? pull.author ?? "reviewer-alpha", dev) }, body: ask.words ?? `@${dev} re-review`, createdAt: iso(askedAt) }]
}

/** GitHub's checks at a pull request's head, as `gh pr view --json headRefOid,statusCheckRollup` answers them. */
const checksAnswerOf = (pull: WorldPull): string => {
  const ci = pull.ci ?? "green"
  const run = (name: string, status: string, conclusion: string) => ({ __typename: "CheckRun", workflowName: "CI", name, status, conclusion, startedAt: "2026-09-11T11:00:00Z" })
  const failing = (pull.failingChecks ?? ["test"]).map((name) => run(name, "COMPLETED", "FAILURE"))
  const rollup = {
    green: [run("build", "COMPLETED", "SUCCESS"), run("test", "COMPLETED", "SUCCESS")],
    failing: [run("build", "COMPLETED", "SUCCESS"), ...failing],
    running: [run("build", "COMPLETED", "SUCCESS"), run("test", "IN_PROGRESS", "")],
    unknown: [],
  }[ci]
  return JSON.stringify({ headRefOid: pull.head ?? headOf(pull.number), statusCheckRollup: rollup })
}

/** `hold`: the reviewer holds the review for Brian; `why` its reason either way. */
export type ReviewReport = { pr: number; event?: "APPROVE" | "REQUEST_CHANGES"; head?: string; hold?: boolean; why?: string; heldFor?: HeldFor[]; simplification?: string }
/** `fixed` pushed; `ready` committed and held for Brian; `why` the reason either way. */
export type FixReportInput = { pr: number; verdict?: "fixed" | "ready" | "already-fixed" | "needs-brian" | "blocked" | "stopped"; summary?: string; questions?: string[]; head?: string; pushed?: string; why?: string; heldFor?: HeldFor[] }

const NAMESPACE_OF_ROLE = { fix: "prs-fixing", review: "prs-review" } as const
const checkoutOf = (pr: number, session: NonNullable<WorldPull["remembered"]>["session"] & object): string => {
  if (session.checkout !== undefined) return session.checkout
  if (session.role === undefined || session.role === "hand") return `/clones/hand-${pr}`
  return `/state/${NAMESPACE_OF_ROLE[session.role]}/workspaces/slot-${session.id}/checkout`
}

/** A Pull requests store standing on a world, with fake seams: no GitHub, no roster, no clones. */
export const tendOf = async (world: World) => {
  const dev = world.me ?? DEV
  resetProviderWall()
  let nowMs = Date.parse(world.now ?? NOW)
  const pulls = new Map(world.prs.map((pull) => [pull.number, { ...pull }]))
  const pull = (number: number): WorldPull => {
    const found = pulls.get(number)
    if (found === undefined) throw new Error(`Pull request #${number} is not on GitHub.`)
    return found
  }
  const roster = new Map<string, Session>()
  const happened: Happened[] = []
  const mailbox = new Map<string, { id: string; report: Report }[]>()
  let reportSequence = 0
  const files = new Map<string, string>()
  let spawns = 0
  let whileAnswering: (() => Promise<void>) | null = null
  let whileStarting: (() => Promise<void>) | null = null
  let abortHeld: Promise<void> | null = null
  let refusingUntil = 0
  let daemonRefusal: string | null = null
  let commentRefusal: string | null = null
  let headRefusal: string | null = null
  let restoreRefusal: string | null = null
  let archiveRefusal: string | null = null
  let autoMergeRefusal: string | null = null
  let autoMergeOffRefusal: string | null = null
  let closeRefusal: string | null = null
  let undraftRefusalAfterEffect: string | null = null
  let duringUndraft: (() => void) | null = null
  let ledgerRefusal: string | null = null
  const lost = new Set<string>()
  const shelved = new Set<string>()
  const ledger: LedgerRecord[] = []
  /** What we commented, said back to us on the next read — as GitHub would. */
  const said = new Map<number, { body: string; at: string }[]>()

  const memoriesText = JSON.stringify({
    version: 3,
    switches: { fixing: world.switches?.fixing ?? "off", reviewing: world.switches?.reviewing ?? "off" },
    memories: Object.fromEntries(world.prs.flatMap((candidate) => {
      const remembered = candidate.remembered ?? {}
      const session = remembered.session
      const head = candidate.head ?? headOf(candidate.number)
      const isMine = loginOf(candidate.author ?? "reviewer-alpha", dev) === dev
      if (session !== undefined) {
        const live: Session = { id: session.id, running: session.state === "running", checkout: checkoutOf(candidate.number, session), startedAt: nowMs, lastActiveAt: nowMs }
        if (session.state === "archived") shelved.add(session.id)
        else roster.set(session.id, live)
      }
      /* Written as the version 3 file the installed app left behind — one `session`, a `watch` — so every test reads it through the migration. */
      const memory = {
        session: session === undefined ? null : { id: session.id, running: session.state === "running", checkout: checkoutOf(candidate.number, session), startedAt: nowMs, lastActiveAt: nowMs },
        draft: remembered.draft === undefined ? null : { kind: "reviewed", head: remembered.draft.head ?? head, summary: "one finding", verdict: remembered.draft.event, findings: Array.from({ length: remembered.draft.findings ?? 0 }, (_, index) => `finding ${index + 1}`), land: false, why: remembered.draft.why ?? "held for your eyes", ...(remembered.draft.heldFor === undefined ? {} : { heldFor: remembered.draft.heldFor }) },
        landing: remembered.landing === undefined ? null : { ...remembered.landing, stamp: head },
        handledAt: remembered.landing === undefined ? null : head,
        handledBy: remembered.landing?.by ?? (session?.role === "review" ? "review" : null),
        instruction: remembered.instruction ?? null,
        mutedAt: remembered.muted === undefined ? null : isMine ? "*" : remembered.muted === "atHead" ? head : OLDER_HEAD,
        watch: null,
      }
      return [[String(candidate.number), memory]]
    })),
  })
  const statePath = "/state/prs.json"
  files.set(statePath, memoriesText)

  const isOnBoard = (id: string) => roster.has(id) && !lost.has(id) && !shelved.has(id)
  /* The daemon's restore: refused for a session already on the board, or one it has no archived record of. */
  const restoreFromArchive = async (session: Session) => {
    if (isOnBoard(session.id)) throw new Error(`The session "${session.id}" is already on the board.`)
    if (!shelved.has(session.id)) throw new Error(`The session "${session.id}" is not in the archive.`)
    if (archiveRefusal !== null) {
      const reason = archiveRefusal
      archiveRefusal = null
      throw new Error(reason)
    }
    const { offBoard: _, ...onBoard } = session
    shelved.delete(session.id)
    roster.set(session.id, { ...onBoard, running: false })
    happened.push({ kind: "restored", session: session.id })
  }

  const io: Io = {
    settings: { me: dev, reviewBot: world.reviewBot ?? "coderabbitai", owner: "acme", repo: "repo", workspaceRepo: "monorepo", capacity: world.capacity ?? 30, statePath, ...(world.selfReview === undefined ? {} : { selfReview: world.selfReview }) },
    now: () => nowMs,
    file: {
      read: async (path) => files.get(path) ?? null,
      write: async (path, text) => { files.set(path, text) },
    },
    github: {
      graphql: async (_query, variables) => {
        if (refusingUntil > nowMs) throw new GitHubRateLimited(refusingUntil)
        if (typeof variables.number === "number") {
          const candidate = pulls.get(variables.number)
          return { repository: { pullRequest: candidate === undefined ? null : { merged: candidate.isMerged ?? false, baseRefName: candidate.base ?? "main", headRefName: candidate.branch ?? `${loginOf(candidate.author ?? "reviewer-alpha", dev)}/the-${candidate.number}`, isCrossRepository: candidate.isCrossRepository ?? false } } }
        }
        const meanwhile = whileAnswering
        whileAnswering = null
        if (meanwhile !== null) await meanwhile()
        const closedNodes = [...pulls.values()].filter((candidate) => candidate.isClosed === true && !candidate.isMerged).map((candidate) => {
          const node = nodeOf(candidate, world, nowMs)
          return { number: node.number, title: node.title, url: node.url, isDraft: node.isDraft, author: node.author, closedAt: iso(nowMs - (candidate.closedHoursAgo ?? 1) * HOUR_MS) }
        })
        return { repository: { ...(variables.withClosed === true ? { closed: { nodes: closedNodes } } : {}), pullRequests: { pageInfo: { hasNextPage: false, endCursor: "" }, nodes: [...pulls.values()].filter((candidate) => !candidate.isMerged && !candidate.isClosed).map((candidate) => {
          const node = nodeOf(candidate, world, nowMs)
          const own = said.get(candidate.number) ?? []
          if (own.length === 0) return node
          return { ...node, comments: { nodes: [...node.comments.nodes, ...own.map((comment) => ({ author: { login: dev }, body: comment.body, createdAt: comment.at }))] } }
        }) } } }
      },
      post: async (number, review, at, verdict) => { happened.push({ kind: "posted", pr: number, head: at, event: verdict, body: review.summary }) },
      head: async (number) => {
        if (headRefusal !== null) {
          const reason = headRefusal
          headRefusal = null
          throw new Error(reason)
        }
        return { head: pull(number).head ?? headOf(number), isDraft: pull(number).isDraft ?? false, baseRef: pull(number).base ?? "main" }
      },
      autoMerge: async (number, on) => {
        if (autoMergeRefusal !== null) {
          const reason = autoMergeRefusal
          autoMergeRefusal = null
          throw new Error(reason)
        }
        if (!on && autoMergeOffRefusal !== null) {
          const reason = autoMergeOffRefusal
          autoMergeOffRefusal = null
          throw new Error(reason)
        }
        happened.push({ kind: "autoMerge", pr: number, on })
        pulls.set(number, { ...pull(number), isAutoMergeOn: on })
      },
      close: async (number) => {
        if (closeRefusal !== null) {
          const reason = closeRefusal
          closeRefusal = null
          throw new Error(reason)
        }
        happened.push({ kind: "closed", pr: number })
        pulls.set(number, { ...pull(number), isClosed: true, closedHoursAgo: 0 })
      },
      setDraft: async (number, draft) => {
        if (draft && restoreRefusal !== null) {
          const reason = restoreRefusal
          restoreRefusal = null
          throw new Error(reason)
        }
        happened.push({ kind: "setDraft", pr: number, draft })
        pulls.set(number, { ...pull(number), isDraft: draft })
        if (!draft && duringUndraft !== null) {
          const change = duringUndraft
          duringUndraft = null
          change()
        }
        if (!draft && undraftRefusalAfterEffect !== null) {
          const reason = undraftRefusalAfterEffect
          undraftRefusalAfterEffect = null
          throw new Error(reason)
        }
      },
      comment: async (number, body) => {
        if (commentRefusal !== null) throw new Error(commentRefusal)
        happened.push({ kind: "commented", pr: number, body })
        // The claim markers come back at us on the next read, as GitHub would show them; a plain comment (the bot ask) is not modeled here — the memory's stamp covers it.
        if (/^<!--\s*[a-z0-9_-]+:(claim|close|held)\s/m.test(body)) said.set(number, [...(said.get(number) ?? []), { body, at: iso(nowMs) }])
      },
    },
    roster: async () => [...roster.values()],
    workers: {
      findOrCreate: async (remembered, { goal, branch, model, thinkingLevel }) => {
        const create = async () => {
          if (daemonRefusal !== null) throw new Error(daemonRefusal)
          const meanwhile = whileStarting
          whileStarting = null
          if (meanwhile !== null) await meanwhile()
          spawns += 1
          const session: Session = { id: `sess-${spawns}`, running: true, checkout: `/clones/${branch}`, startedAt: nowMs, lastActiveAt: nowMs }
          roster.set(session.id, session)
          happened.push({ kind: "started", pr: Number(/#(\d+)/.exec(goal)?.[1] ?? 0), session: session.id, checkout: session.checkout, goal, ...(model === undefined ? {} : { model }), ...(thinkingLevel === undefined ? {} : { thinkingLevel }) })
          return { id: session.id }
        }
        const sessions = {
          await: async ({ session }: SessionAwaitInput): Promise<SessionAwaitAnswer> => (isOnBoard(session!.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
          restore: (id: string) => restoreFromArchive({ ...remembered!, id }),
        }
        const provided = await findOrCreateSession(sessions, remembered?.id ?? null, create, { isKept: true })
        if (provided.how === "created") return { session: roster.get(provided.id)!, isNew: true }
        return sessionOfProvided(provided, remembered, nowMs)
      },
      /* As the daemon mails it: only to a session on the board, so an archived conversation comes back first. */
      send: async (session, body) => {
        if (lost.has(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        if (session.offBoard === true) await restoreFromArchive(session)
        if (shelved.has(session.id)) throw new Error(`The session "${session.id}" is archived; mail is only delivered to a session on the board.`)
        happened.push({ kind: "spoken", session: session.id, words: body, from: "station" })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...live, running: true, lastActiveAt: nowMs })
      },
      relay: async (session, said) => {
        if (lost.has(session.id)) throw new Error(`The session "${session.id}" does not exist.`)
        if (session.offBoard === true) await restoreFromArchive(session)
        if (shelved.has(session.id)) throw new Error(`The session "${session.id}" is archived; words reach only a session on the board.`)
        happened.push({ kind: "spoken", session: session.id, words: said.text, from: said.by })
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...live, running: true, lastActiveAt: nowMs })
      },
      stop: async (session) => {
        happened.push({ kind: "stopped", session: session.id })
        roster.delete(session.id)
        shelved.add(session.id)
      },
      abort: async (session) => {
        happened.push({ kind: "aborted", session: session.id })
        if (abortHeld !== null) await abortHeld
        const live = roster.get(session.id)
        if (live !== undefined) roster.set(session.id, { ...live, running: false })
      },
      compact: async (session) => {
        happened.push({ kind: "compacted", session: session.id })
      },
      retire: async (session) => {
        if (!isOnBoard(session.id)) throw new Error(`The session "${session.id}" is not on the board.`)
        happened.push({ kind: "retired", session: session.id })
        roster.delete(session.id)
        shelved.add(session.id)
      },
    },
    reports: {
      take: async (session) => mailbox.get(session.id)?.shift()?.report ?? null,
      acknowledge: (lane) => lane === "self-review",
      peek: async (session) => mailbox.get(session.id)?.[0] ?? null,
      ack: async (id) => {
        for (const [session, reports] of mailbox) mailbox.set(session, reports.filter((item) => item.id !== id))
      },
    },
    ledger: { append: async (record) => {
      if (ledgerRefusal !== null) throw new Error(ledgerRefusal)
      ledger.push(record)
    } },
  }

  let store = makeStore(io)
  await store.load()
  await store.refresh()

  const boards = memoryBoard()
  let checksReads = 0
  const monitorFailures: { session: string; why: string }[] = []
  const monitor = prMonitor(boards.board, async (number) => {
    checksReads += 1
    return checksAnswerOf(pull(number))
  })
  const stationTick = async () => {
    const reading = await tickStation(store, monitor, nowMs)
    monitorFailures.push(...await reading.monitor)
  }

  const file = (session: string, report: Report) => { mailbox.set(session, [...(mailbox.get(session) ?? []), { id: String(++reportSequence), report }]) }
  const currentHead = (number: number) => pull(number).head ?? headOf(number)
  const subjectOf = (session: string): number => {
    const subject = store.subjectOfSession(session)
    if (subject === null) throw new Error(`No pull request remembers ${session}.`)
    return subject.pr
  }

  return {
    happened,
    /** What the ledger holds: every landing and hold the workers decided, in order. */
    ledger,
    now: () => nowMs,
    tick: async () => {
      nowMs += 4 * MINUTE_MS
      await stationTick()
    },
    /** The next tick, half a minute on: sooner than GitHub is read again, so the snapshot is the one the last tick acted on. */
    tickSoon: async () => {
      nowMs += MINUTE_MS / 2
      await stationTick()
    },
    /** The shapes on a conversation's PR board, as the person sees them there. */
    prBoardOf: (session: string) => boards.shapesOn(session, PR_BOARD),
    /** Someone draws these shapes on a conversation's PR board — an older station's card among them. */
    drawOnPrBoard: (session: string, shapes: Parameters<typeof boards.draw>[2]) => boards.draw(session, PR_BOARD, shapes),
    /** Every patch a board took from the station, in order. */
    boardPatches: () => boards.patches,
    /** The boards the monitor could not clear, and why. */
    monitorFailures: () => monitorFailures,
    /** Each open PR's reading, as the station draws it for the desk. */
    readings: () => monitor.readingsOf(store.listed()),
    /** How many times the checks were read off GitHub. */
    checksReads: () => checksReads,
    wait: (minutes: number) => { nowMs += minutes * MINUTE_MS },
    /** What happens out in the world while GitHub is still answering the next read. */
    whileGitHubAnswers: (meanwhile: () => Promise<void>) => { whileAnswering = meanwhile },
    /** What happens while the daemon is still standing the next worker up — the clone takes minutes. */
    whileDaemonStarts: (meanwhile: () => Promise<void>) => { whileStarting = meanwhile },
    /** Brian's Refresh: read GitHub again now, as the station's `refresh` action does. */
    refresh: async () => { store.quicken(); await store.tick() },
    /** A daemon restart keeps the persisted stack watch and PR memory. */
    reboot: async () => { store = makeStore(io); await store.load(); await store.refresh() },
    /** GitHub refuses every read for this long: the budget is spent. */
    githubRefusesFor: (minutes: number) => { refusingUntil = nowMs + minutes * MINUTE_MS },
    /** The daemon holds every abort unanswered, the turn still running, until the returned release: a program slow to end its turn. */
    daemonHoldsAborts: () => {
      const held = Promise.withResolvers<void>()
      abortHeld = held.promise
      return () => { abortHeld = null; held.resolve() }
    },
    /** The daemon refuses every start until told otherwise: a workspace policy, a branch it cannot find. */
    daemonRefusesStarts: (reason: string | null) => { daemonRefusal = reason },
    /** GitHub refuses every comment until told otherwise: a secondary rate limit on back-to-back content. */
    githubRefusesComments: (reason: string | null) => { commentRefusal = reason },
    githubRefusesHeadOnce: (reason: string) => { headRefusal = reason },
    githubRefusesRestoreOnce: (reason: string) => { restoreRefusal = reason },
    githubRefusesAutoMergeOnce: (reason: string) => { autoMergeRefusal = reason },
    githubRefusesAutoMergeOffOnce: (reason: string) => { autoMergeOffRefusal = reason },
    githubRefusesCloseOnce: (reason: string) => { closeRefusal = reason },
    githubRefusesUndraftAfterEffectOnce: (reason: string) => { undraftRefusalAfterEffect = reason },
    duringUndraft: (change: () => void) => { duringUndraft = change },
    /** The ledger refuses every line until told otherwise: a full disk, a state root nobody may write. */
    ledgerRefuses: (reason: string | null) => { ledgerRefusal = reason },
    /** The daemon no longer has this session at all, though the roster still lists it — it was killed after the roster was read. */
    daemonLoses: (session: string) => { lost.add(session) },
    /** The daemon moved this session to the archive after the roster was read. */
    daemonArchives: (session: string) => { shelved.add(session) },
    isArchived: (session: string) => shelved.has(session),
    /** The daemon refuses the next restore from the archive: the owner's restore hook could not reprovision the clone. */
    daemonRefusesRestoreOnce: (reason: string) => { archiveRefusal = reason },
    github: (number: number, over: Partial<Pull>) => { pulls.set(number, { ...pull(number), ...over }) },
    worker: (session: string, state: WorkerState, error?: Session["error"]) => {
      const live = roster.get(session)
      if (live === undefined) throw new Error(`No worker ${session} on the roster.`)
      if (state === "archived") {
        roster.delete(session)
        shelved.add(session)
        return
      }
      roster.set(session, { ...live, running: state === "running", lastActiveAt: state === "running" ? nowMs : live.lastActiveAt, ...(error === undefined ? {} : { error }) })
    },
    press: {
      review: (pr: number, words?: string, caller: "user" | "agent" = "user") => store.actions.review(pr, words ?? null, caller),
      fix: (pr: number, words?: string, caller: "user" | "agent" = "user") => store.actions.fix(pr, words ?? null, caller),
      stop: (pr: number) => store.actions.stop(pr),
      post: (pr: number) => store.actions.post(pr),
      discard: (pr: number) => store.actions.discard(pr),
      sendReview: (pr: number) => store.actions.sendReview(pr),
      talk: (pr: number, words: string, caller: "user" | "agent" = "user") => store.actions.send(pr, words, caller),
      answer: (pr: number, words: string, caller: "user" | "agent" = "user") => store.actions.answer(pr, words, caller),
      mute: (pr: number) => store.actions.mute(pr),
      unmute: (pr: number) => store.actions.unmute(pr),
      push: (pr: number, caller: "user" | "agent" = "user") => store.actions.push(pr, caller),
      autoMerge: (pr: number, on: boolean) => store.actions.autoMerge(pr, on),
      close: (pr: number) => store.actions.close(pr),
      /** Day's land request, as PRs takes it: one PR, or the stack from it up. */
      land: (pr: number, how: { stack?: boolean; id?: string } = {}) => store.actions.land(how.id ?? `land-${pr}`, pr, how.stack === true),
      cancelLand: (pr: number) => store.actions.cancelLand(pr),
      clearLand: (pr: number) => store.actions.clearLand(pr),
      switch: (name: "fixing" | "reviewing", mode: Mode) => store.actions.setSwitch(name, mode),
    },
    reports: {
      question: async (session: string, report: { pr: number; question: string; options?: { label: string; consequence: string }[] }) => { file(session, { kind: "question", question: report.question, options: report.options ?? [] }) },
      review: async (session: string, report: ReviewReport) => {
        const simplification = report.simplification ?? (store.subjectOfSession(session)?.lane === "self-review" ? "No simplification changes retained." : undefined)
        file(session, { kind: "reviewed", head: report.head ?? currentHead(report.pr), summary: "APPROVE at the real head.", verdict: report.event ?? "APPROVE", findings: [], land: report.hold !== true, heldFor: report.hold === true ? report.heldFor ?? ["first-time"] : [], why: report.why ?? (report.hold === true ? "held for your eyes" : "one finding, already addressed"), ...(simplification === undefined ? {} : { simplification }) })
      },
      fix: async (session: string, report: FixReportInput) => {
        const verdict = report.verdict ?? "already-fixed"
        if (verdict === "fixed") return file(session, { kind: "pushed", head: report.pushed ?? report.head ?? currentHead(report.pr), summary: report.summary ?? "done", why: report.why ?? "one-line fix, tests green" })
        if (verdict === "ready") return file(session, { kind: "ready", summary: report.summary ?? "done", heldFor: report.heldFor ?? ["bigger-than-ask"], why: report.why ?? "touches ground the ask did not name" })
        if (verdict === "needs-brian") return file(session, { kind: "question", question: report.questions?.[0] ?? report.summary ?? "?", options: [] })
        if (verdict === "already-fixed") return file(session, { kind: "nothing", reason: report.summary ?? "nothing to do" })
        return file(session, { kind: "failed", reason: report.summary ?? verdict })
      },
      /** A report filed in a shape the action refuses — `needsBrian` for `land`, no `why` — as the station writes the refusal onto the PR before the worker hears it. */
      refused: async (session: string, why: string) => { await store.actions.refuse(subjectOf(session), why) },
    },
    /** What Brian sees now. */
    seen: (): Seen[] => seenRows(store.rows()),
    /** The sessions whose clones the sweep of retired clones leaves on disk. */
    /** Each land PRs keeps, as it publishes them for Day. */
    lands: () => store.lands(),
    /** What PRs publishes for Day, as its tick writes it. */
    published: () => prItemsOf(store.listed(), store.rows(), "acme/repo", nowMs, store.lands(), store.landSessions(), store.closed()),
    /** What Tend remembers about a PR. */
    remembered: async (pr: number): Promise<Memory> => {
      const memory = store.read().memories.get(pr)
      const session = memory === undefined ? null : currentSession(memory)
      return {
        session: session?.id ?? null,
        checkout: session?.checkout ?? null,
        draft: memory?.draft == null ? null : { head: memory.draft.head, event: memory.draft.verdict },
        kept: memory?.kept == null ? null : { head: memory.kept.head, event: memory.kept.verdict },
        instructions: memory?.instruction == null ? [] : [memory.instruction],
        isMuted: memory?.mutedAt != null,
        landing: memory?.landing == null ? null : { land: memory.landing.land, why: memory.landing.why, verdict: memory.landing.verdict ?? null },
        failedAt: memory?.failedAt ?? null,
      }
    },
    dispose: () => {},
  }
}

export type Tend = Awaited<ReturnType<typeof tendOf>>
