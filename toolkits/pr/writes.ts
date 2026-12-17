import { extname, join, normalize } from "node:path"

import { decodeWith, succeeded, text, type Json, type Tend } from "tend"

import { client, type Client, type Fault } from "../github/client"
import { handedToChildren } from "../github/sign-in"
import { shape, type PrFacts } from "../github/facts"
import { commented, ownWords, replied, type Reply } from "../garden/voice"
import { PULL_REQUESTS } from "./left"
import { drawSeed } from "./progress"
import { fresh, type PrRef, type Refused } from "./reads"
import { REFUSED_BY_GITHUB, reviewerOf, sameReviewer, together } from "./reviewers"
import { actingOf } from "./acting"
import { atWrite, type Local } from "./at-write"
import { watchAsks } from "./asking"
import { unedited } from "./depends"
import { headMovedWords } from "./landing"
import { attemptClaimed, byWatch, leftWords, replanned, unmoved, watchNo } from "./outvoted-plan"
import { rulingsOf } from "./rulings"
import { forTender } from "./tender"
import { answeredRefusal, blank, denied, BODY_LIMIT, clipped, commentsPath, invalid, named, pullPath, sentOnce, short, stops, TITLE_LIMIT, urlOf, wrote, wroteRefusal, type Wrote } from "./send"

export const edit = async (tend: Tend, ref: PrRef, change: { readonly title: string | null; readonly body: string | null }): Promise<Wrote> => {
  if (change.title === null && change.body === null) return invalid("pr.edit needs a title, a body or both; it was given neither")
  if (change.title !== null && blank(change.title)) return invalid("a pull request's title cannot be empty")
  const fields = {
    ...(change.title === null ? {} : { title: clipped(change.title, TITLE_LIMIT) }),
    ...(change.body === null ? {} : { body: clipped(change.body, BODY_LIMIT) }),
  }
  const sent = await sentOnce(tend, client(tend), (github) => github.rest("PATCH", pullPath(ref), fields))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the edit")
  return wrote({ changed: Object.keys(fields), url: urlOf(sent.value) })
}

const ADD_REPLY = `
mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { url } }
}`

const RESOLVE = `
mutation($thread: ID!) {
  resolveReviewThread(input: { threadId: $thread }) { thread { id isResolved } }
}`

const DISMISS = `
mutation($review: ID!, $message: String!) {
  dismissPullRequestReview(input: { pullRequestReviewId: $review, message: $message }) { pullRequestReview { id state } }
}`

const replyUrl = shape<{ readonly addPullRequestReviewThreadReply: { readonly comment: { readonly url: string } } }>({
  addPullRequestReviewThreadReply: shape({ comment: shape({ url: text }) }),
})

const threadReplyUrl = (value: Json): string => {
  const read = decodeWith(replyUrl, value)
  return read.kind === "decoded" ? read.value.addPullRequestReviewThreadReply.comment.url : ""
}

const foreignThread = (ref: PrRef, thread: string): string => `${named(ref)} has no review thread ${thread}: pr.view lists its threads; nothing was sent for it`

const ownsThread = (facts: PrFacts, thread: string): boolean => facts.threads.some((one) => one.id === thread)

export const NO_COMMIT = 'a reply with outcome "fixed" names in commit the hash of the commit that fixed it; nothing was sent for it'

export const NO_THREAD = 'outcomes "fixed", "left as it is" and "asked" answer a review thread: name it in thread, from pr.view, or give outcome "comment" for a comment of your own; nothing was sent for it'

export const ON_A_THREAD = 'outcome "comment" is a comment of your own on the pull request, on no thread: answer a thread with "fixed", "left as it is" or "asked"; nothing was sent for it'

export const REPLY_OUTCOMES = ["fixed", "left as it is", "asked", "comment"] as const

export type ReplyOutcome = (typeof REPLY_OUTCOMES)[number]

export type ReplyItem = { readonly outcome: ReplyOutcome; readonly thread: string | null; readonly commit: string | null; readonly body: string; readonly resolve: boolean }

const COMMIT = /^[0-9a-f]{7,40}$/i

const replyOf = (item: ReplyItem, login: string | null): Reply | string => {
  if (item.outcome === "fixed") return item.commit !== null && COMMIT.test(item.commit.trim()) ? { kind: "fixed", commit: item.commit.trim() } : NO_COMMIT
  if (item.outcome === "asked") return { kind: "asked", login }
  return { kind: "left as it is" }
}

const framingRefusal = (item: ReplyItem): string | null => {
  if (item.outcome === "comment" && item.thread !== null) return ON_A_THREAD
  if (item.outcome !== "comment" && item.thread === null) return NO_THREAD
  return null
}

type ItemAnswer = { readonly kind: "item"; readonly item: { readonly [field: string]: Json } } | { readonly kind: "stop"; readonly refused: Refused }

const replyOne = async (tend: Tend, github: Client, ref: PrRef, facts: PrFacts, item: ReplyItem): Promise<ItemAnswer> => {
  const to = item.thread ?? "comment"
  const failed = (why: string): ItemAnswer => ({ kind: "item", item: { to, ok: false, why } })
  if (blank(item.outcome === "fixed" ? item.body : ownWords(item.body))) return failed("the reply's body is empty; nothing was sent for it")
  const unframed = framingRefusal(item)
  if (unframed !== null) return failed(unframed)
  if (item.thread !== null && !ownsThread(facts, item.thread)) return failed(foreignThread(ref, item.thread))
  if (item.thread === null && item.resolve) return failed("only a reply to a thread resolves one; nothing was sent for it")
  const thread = item.thread
  const reply = thread === null ? null : replyOf(item, facts.tend)
  if (typeof reply === "string") return failed(reply)
  const body = clipped(reply === null ? commented(item.body) : replied(reply, drawSeed(tend.world), item.body), BODY_LIMIT)
  const sent = await sentOnce(tend, github, (within) => (thread === null ? within.rest("POST", commentsPath(ref), { body }) : within.graphql(ADD_REPLY, { thread, body })))
  if (sent.kind === "fault" && stops(sent.fault)) return { kind: "stop", refused: wroteRefusal(sent.fault, ref, "the reply") }
  if (sent.kind === "fault") return failed(wroteRefusal(sent.fault, ref, "the reply").why)
  const url = thread === null ? urlOf(sent.value) : threadReplyUrl(sent.value)
  if (thread === null || !item.resolve) return { kind: "item", item: { to, ok: true, posted: url } }
  const resolved = await sentOnce(tend, github, (within) => within.graphql(RESOLVE, { thread }))
  if (resolved.kind === "fault") return { kind: "item", item: { to, ok: true, posted: url, resolved: false, why: wroteRefusal(resolved.fault, ref, "resolving the thread").why } }
  return { kind: "item", item: { to, ok: true, posted: url, resolved: true } }
}

export const REPLIES_WITHIN_MS = 30_000

const UNSENT = "not sent: the replies before it took the time pr.reply has; send this one again"

export const reply = async (tend: Tend, ref: PrRef, replies: readonly ReplyItem[]): Promise<Wrote> => {
  if (replies.length === 0) return invalid("pr.reply needs at least one reply")
  const clock = tend.world.clock
  const until = clock.now() + REPLIES_WITHIN_MS
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const results: { readonly [field: string]: Json }[] = []
  let stopped = false
  for (const item of replies) {
    const to = item.thread ?? "comment"
    if (stopped || clock.now() >= until) {
      results.push({ to, ok: false, why: stopped ? "not sent because GitHub refused an earlier reply" : UNSENT })
    } else {
      const answered = await replyOne(tend, github, ref, found.facts, item)
      if (answered.kind === "item") results.push(answered.item)
      else {
        if (results.length === 0) return answered.refused
        results.push({ to, ok: false, why: answered.refused.why })
        stopped = true
      }
    }
  }
  return wrote({ posted: results.filter((one) => one.ok === true).length, of: results.length, results })
}

export const resolve = async (tend: Tend, ref: PrRef, threads: readonly string[]): Promise<Wrote> => {
  if (threads.length === 0) return invalid("pr.resolve needs at least one thread")
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const results: { readonly [field: string]: Json }[] = []
  for (const thread of threads) {
    const standing = found.facts.threads.find((one) => one.id === thread) ?? null
    if (standing === null) results.push({ thread, ok: false, why: foreignThread(ref, thread) })
    else if (standing.resolved) results.push({ thread, ok: true, why: "it was already resolved; nothing was sent" })
    else {
      const sent = await sentOnce(tend, github, (within) => within.graphql(RESOLVE, { thread }))
      if (sent.kind === "fault" && stops(sent.fault)) return wroteRefusal(sent.fault, ref, "resolving the thread")
      results.push(sent.kind === "fault" ? { thread, ok: false, why: wroteRefusal(sent.fault, ref, "resolving the thread").why } : { thread, ok: true })
    }
  }
  return wrote({ resolved: results.filter((one) => one.ok === true).length, of: results.length, results })
}

const DISMISSABLE: readonly string[] = ["APPROVED", "CHANGES_REQUESTED"]

export const ONLY_THE_PERSON_DISMISSES = "only the person's own press dismisses a review, and pr's watch may dismiss an outvoted change request by itself: ask the person for any other; nothing was dismissed"

const watchClaim = async (tend: Tend, ref: PrRef, facts: PrFacts, review: string, head: string): Promise<Wrote | null> => {
  const claimed = await atWrite<Wrote | null>(tend, ref, (local) => {
    const stop = replanned(tend, local, ref, facts, (now) => now.kind === "dismiss" && now.review.id === review && now.head === head, `dismiss review ${review} at ${short(head)}`, "dismissed")
    return stop !== null ? unedited(stop) : { ...unedited(null), others: attemptClaimed(local, review, head, tend.world.clock.now()) }
  })
  return claimed.kind === "refused" ? claimed : claimed.value
}

const dismissRefusal = (ref: PrRef, facts: PrFacts, review: string, head: string): Wrote | null => {
  if (facts.head !== head) return invalid(headMovedWords(ref.number, head, facts.head, "dismiss"))
  const standing = facts.reviews.find((one) => one.id === review) ?? null
  if (standing === null) return invalid(`${named(ref)} has no review ${review}: pr.view lists its reviews; nothing was sent`)
  return DISMISSABLE.includes(standing.state) ? null : invalid(`${named(ref)}'s review ${review} is ${standing.state}: GitHub dismisses only an approval or a change request`)
}

export const dismiss = async (tend: Tend, ref: PrRef, review: string, head: string, message: string): Promise<Wrote> => {
  if (blank(ownWords(message))) return invalid("pr.dismiss needs a message saying why: GitHub shows it on the pull request")
  const automatic = byWatch(tend)
  if (!automatic && actingOf(tend).kind !== "person") return denied(ONLY_THE_PERSON_DISMISSES)
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const facts = found.facts
  const stopped = automatic ? await watchClaim(tend, ref, facts, review, head) : dismissRefusal(ref, facts, review, head)
  if (stopped !== null) return stopped
  const sent = await sentOnce(tend, github, (within) => within.graphql(DISMISS, { review, message: clipped(commented(message), BODY_LIMIT) }))
  if (sent.kind === "fault") return watchNo(tend, answeredRefusal(sent.fault, ref, "the dismissal"))
  const standing = facts.reviews.find((one) => one.id === review)
  return wrote({ dismissed: review, was: standing?.state ?? null, by: standing?.by?.login ?? null })
}

const orgOf = (team: string): string => team.slice(0, team.indexOf("/"))

const foreignTeam = (ref: PrRef, reviewers: readonly string[]): Refused | null => {
  const team = reviewers.find((one) => one.includes("/") && orgOf(one).toLowerCase() !== ref.owner.toLowerCase()) ?? null
  if (team === null) return null
  return invalid(`${team} is a team of ${orgOf(team)}, and ${named(ref)} belongs to ${ref.owner}: GitHub asks only a team of the pull request's own organisation, so nobody was asked`)
}


const reviewRefusal = (fault: Fault, ref: PrRef, asking: readonly string[]): Refused => {
  if (fault.kind !== "status" || fault.status !== 422) return wroteRefusal(fault, ref, "the review request")
  return invalid(`${REFUSED_BY_GITHUB}${together(asking)} on ${named(ref)} (HTTP 422), so nobody was asked: GitHub refuses the whole request when a name in it cannot review there`)
}

const watchChosen = (tend: Tend, local: Local, ref: PrRef, facts: PrFacts, asking: readonly string[]): readonly string[] | Wrote => {
  if (!forTender(tend, local.record)) return unmoved("changed", `${leftWords(ref)}; nobody was asked`)
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return unmoved("changed", `${ruled.refusal.why}; nobody was asked`)
  const due = watchAsks(tend, local, facts, ruled.rulings)
  const now = asking.filter((one) => due.some((login) => sameReviewer(login, one)))
  return now.length > 0 ? now : unmoved("changed", `GitHub's latest read of ${named(ref)} owes none of them a new request; nobody was asked`)
}

export const requestReview = async (tend: Tend, ref: PrRef, asked: readonly string[]): Promise<Wrote> => {
  const reviewers = [...new Set(asked.map(reviewerOf).filter((one) => one !== ""))]
  if (reviewers.length === 0) return invalid("pr.requestReview needs at least one GitHub login, or org/team for a team")
  const foreign = foreignTeam(ref, reviewers)
  if (foreign !== null) return foreign
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const author = found.facts.author.login
  const asking = reviewers.filter((one) => !sameReviewer(one, author))
  const notAsked: { readonly [field: string]: Json } = asking.length === reviewers.length ? {} : { notAsked: `${author} wrote ${named(ref)}, so ${author} is not asked to review it` }
  if (asking.length === 0) return wrote({ requested: [], ...notAsked })
  const chosen = byWatch(tend) ? await atWrite(tend, ref, (local) => unedited(watchChosen(tend, local, ref, found.facts, asking))) : { kind: "committed" as const, value: asking }
  if (chosen.kind === "refused") return chosen
  if (!Array.isArray(chosen.value)) return chosen.value as Wrote
  const now: readonly string[] = chosen.value
  const users = now.filter((one) => !one.includes("/"))
  const teams = now.filter((one) => one.includes("/")).map((one) => one.slice(one.indexOf("/") + 1))
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", `${pullPath(ref)}/requested_reviewers`, { reviewers: users, team_reviewers: teams }))
  if (sent.kind === "fault") return reviewRefusal(sent.fault, ref, now)
  return wrote({ requested: now, ...notAsked })
}

const OUTSIDE = /^\/|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/
const IMAGES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]
const VIDEOS = [".mp4", ".mov", ".webm"]
const MOST_FILES = 50
const kindOf = (file: string): "image" | "video" | null => {
  const extension = extname(file).toLowerCase()
  if (IMAGES.includes(extension)) return "image"
  if (VIDEOS.includes(extension)) return "video"
  return null
}

const checkoutOf = (tend: Tend): string | null => {
  if (tend.caller.kind !== "tendy") return null
  const tendy = tend.caller.who.tendy
  return tend.roster().entries.find((entry) => entry.id === tendy)?.worktree ?? null
}

const canonical = async (tend: Tend, path: string): Promise<string | null> => {
  try {
    return await tend.world.files.canonicalize(path)
  } catch {
    return null
  }
}

const altOf = (caption: string | null): string | null => {
  const single = caption === null ? "" : caption.replace(/[\r\n]+/g, " ").trim()
  return single.length > 0 ? single : null
}

const howAttached = (ref: PrRef, files: readonly string[], to: "comment" | "body", body: string | null): string => {
  if (to === "comment") return `Attached ${files.join(", ")} in a comment on ${named(ref)}; a video plays inline.`
  if (body === null) return `Appended ${files.join(", ")} inline to ${named(ref)}'s description.`
  return `Wrote ${named(ref)}'s description with ${files.join(", ")} attached inline.`
}

export const attach = async (tend: Tend, ref: PrRef, files: readonly string[], to: "comment" | "body", caption: string | null, body: string | null): Promise<Wrote> => {
  if (files.length === 0) return invalid("pr.attach needs at least one file")
  if (files.length > MOST_FILES) return invalid(`pr.attach uploads at most ${MOST_FILES} files at once, not ${files.length}. Nothing was uploaded.`)
  if (to === "body" && body !== null && blank(body)) return invalid("pr.attach was given a blank body for the description, which would erase it. Leave body out to add the files to the end of the description, or give its new text. Nothing was uploaded.")
  const outside = files.filter((file) => OUTSIDE.test(file))
  if (outside.length > 0) return invalid(`pr.attach takes paths inside your checkout, relative to it; ${outside.join(", ")} is not one`)
  const unknown = files.filter((file) => kindOf(file) === null)
  if (unknown.length > 0) return invalid(`pr.attach uploads images (${IMAGES.join(", ")}) and videos (${VIDEOS.join(", ")}); ${unknown.join(", ")} is neither. Nothing was uploaded.`)
  const checkout = checkoutOf(tend)
  if (checkout === null) return invalid(`You stand in no checkout, so pr.attach has no workspace to read ${files.join(", ")} from. Call it from a Tendy's checkout.`)
  const unprintable = files.filter((file) => /[\n\r\0]/.test(file))
  if (unprintable.length > 0) return invalid("pr.attach takes file names without line breaks or NUL; rename the file and attach it again. Nothing was uploaded.")
  const hashed = files.filter((file) => file.includes("#"))
  if (hashed.length > 0) return invalid(`pr.attach takes file names without "#", which gh reads as the start of an image's alt text; rename ${hashed.join(", ")} and attach it again. Nothing was uploaded.`)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  const root = await canonical(tend, checkout)
  const real = await Promise.all(files.map((file) => canonical(tend, join(checkout, normalize(file)))))
  if (root === null || real.includes(null)) return invalid(`pr.attach could not find ${files.join(", ")} in your workspace, so nothing was uploaded.`)
  const escaped = files.filter((_, at) => !real[at]!.startsWith(`${root}/`))
  if (escaped.length > 0) return invalid(`pr.attach reads files only inside your workspace; ${escaped.join(", ")} leads outside it, through a link. Copy the file into your workspace and attach the copy.`)
  const alt = files.length === 1 ? altOf(caption) : null
  const attaching = files.flatMap((file, at) => ["--attach", kindOf(file) === "image" && alt !== null ? `${real[at]!}#${alt}` : real[at]!])
  const words = to === "comment" ? commented(body !== null && !blank(body) ? body : altOf(caption) ?? files.join(", ")) : body
  const command = to === "comment" ? "comment" : "edit"
  const bodyFile = words === null ? [] : ["--body-file", "-"]
  const output = await tend.world.processes.run(
    { program: "gh", args: ["pr", command, String(ref.number), "--repo", `${ref.owner}/${ref.repo}`, ...bodyFile, ...attaching], cwd: root, env: handedToChildren(tend.world.env), stdin: new TextEncoder().encode(words === null ? "" : clipped(words, BODY_LIMIT)) },
    tend.signal,
  )
  const decoder = new TextDecoder()
  const stdout = decoder.decode(output.stdout).trim()
  if (!succeeded(output)) {
    const said = decoder.decode(output.stderr).trim() || stdout || (output.exit.kind === "not-started" ? output.exit.why : `it exited ${JSON.stringify(output.exit)}`)
    return { kind: "refused", refusing: "unreachable", why: `gh pr ${command} --attach could not upload ${files.join(", ")} to ${named(ref)}, so nothing was attached: ${said}` }
  }
  return wrote({ files: [...files], to, url: stdout, how: howAttached(ref, files, to, body) })
}
