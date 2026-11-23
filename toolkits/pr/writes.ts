import { extname, join, normalize } from "node:path"

import { decodeWith, list, nullable, succeeded, text, type Json, type Tend } from "tend"

import { client, faultWords, TOKEN, type Client } from "../github/client"
import { shape, type PrFacts } from "../github/facts"
import { fresh, type PrRef, type Refused } from "./reads"
import { blank, BODY_LIMIT, clipped, commentsPath, invalid, named, pullPath, sentOnce, stops, TITLE_LIMIT, urlOf, wrote, wroteRefusal, type Wrote } from "./send"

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

export type ReplyItem = { readonly thread: string | null; readonly body: string; readonly resolve: boolean }

type ItemAnswer = { readonly kind: "item"; readonly item: { readonly [field: string]: Json } } | { readonly kind: "stop"; readonly refused: Refused }

const replyOne = async (tend: Tend, github: Client, ref: PrRef, facts: PrFacts, item: ReplyItem): Promise<ItemAnswer> => {
  const to = item.thread ?? "comment"
  const failed = (why: string): ItemAnswer => ({ kind: "item", item: { to, ok: false, why } })
  if (blank(item.body)) return failed("the reply's body is empty; nothing was sent for it")
  if (item.thread !== null && !ownsThread(facts, item.thread)) return failed(foreignThread(ref, item.thread))
  if (item.thread === null && item.resolve) return failed("only a reply to a thread resolves one; nothing was sent for it")
  const body = clipped(item.body, BODY_LIMIT)
  const thread = item.thread
  const sent = await sentOnce(tend, github, (within) => (thread === null ? within.rest("POST", commentsPath(ref), { body }) : within.graphql(ADD_REPLY, { thread, body })))
  if (sent.kind === "fault" && stops(sent.fault)) return { kind: "stop", refused: wroteRefusal(sent.fault, ref, "the reply") }
  if (sent.kind === "fault") return failed(wroteRefusal(sent.fault, ref, "the reply").why)
  const url = thread === null ? urlOf(sent.value) : threadReplyUrl(sent.value)
  if (thread === null || !item.resolve) return { kind: "item", item: { to, ok: true, posted: url } }
  const resolved = await sentOnce(tend, github, (within) => within.graphql(RESOLVE, { thread }))
  if (resolved.kind === "fault") return { kind: "item", item: { to, ok: true, posted: url, resolved: false, why: wroteRefusal(resolved.fault, ref, "resolving the thread").why } }
  return { kind: "item", item: { to, ok: true, posted: url, resolved: true } }
}

export const reply = async (tend: Tend, ref: PrRef, replies: readonly ReplyItem[]): Promise<Wrote> => {
  if (replies.length === 0) return invalid("pr.reply needs at least one reply")
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const results: { readonly [field: string]: Json }[] = []
  for (const item of replies) {
    const answered = await replyOne(tend, github, ref, found.facts, item)
    if (answered.kind === "stop") return answered.refused
    results.push(answered.item)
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

export const dismiss = async (tend: Tend, ref: PrRef, review: string, message: string): Promise<Wrote> => {
  if (blank(message)) return invalid("pr.dismiss needs a message saying why: GitHub shows it on the pull request")
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const standing = found.facts.reviews.find((one) => one.id === review) ?? null
  if (standing === null) return invalid(`${named(ref)} has no review ${review}: pr.view lists its reviews; nothing was sent`)
  if (!DISMISSABLE.includes(standing.state)) return invalid(`${named(ref)}'s review ${review} is ${standing.state}: GitHub dismisses only an approval or a change request`)
  const sent = await sentOnce(tend, github, (within) => within.graphql(DISMISS, { review, message: clipped(message, BODY_LIMIT) }))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the dismissal")
  return wrote({ dismissed: review, was: standing.state, by: standing.by.login })
}

export const close = async (tend: Tend, ref: PrRef, comment: string | null): Promise<Wrote> => {
  const github = client(tend)
  const closed = await sentOnce(tend, github, (within) => within.rest("PATCH", pullPath(ref), { state: "closed" }))
  if (closed.kind === "fault") return wroteRefusal(closed.fault, ref, "closing it")
  const url = urlOf(closed.value)
  if (comment === null || blank(comment)) return wrote({ closed: true, url, comment: null })
  const said = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: clipped(comment, BODY_LIMIT) }))
  if (said.kind === "fault") return wrote({ closed: true, url, comment: null, why: `it is closed, but its comment was not posted: ${wroteRefusal(said.fault, ref, "the comment").why}` })
  return wrote({ closed: true, url, comment: urlOf(said.value) })
}

const askRoute = (ref: PrRef, reviewers: readonly string[]): string =>
  `the person chooses reviewers, and no words of theirs came with this call: ask them with tend.ask ("Request review from ${reviewers.join(", ")} on ${named(ref)}?"); a request goes through on the person's own words naming them`

const sourceOf = (tend: Tend): string | null => {
  if (tend.caller.kind === "person") return "the person's own press"
  const words = tend.checked().find((allowed) => allowed.words !== null)?.words ?? null
  if (words === null) return null
  const name = tend.roster().entries.find((entry) => entry.id === words.tendy)?.name ?? words.tendy
  if (words.kind === "pressed") return `the person, by a press on ${name}'s board that ran ${words.tool}`
  return `the person, in words to ${name}: “${words.quote}”`
}

export const requestReview = async (tend: Tend, ref: PrRef, asked: readonly string[]): Promise<Wrote> => {
  const reviewers = [...new Set(asked.map((one) => one.trim().replace(/^@/, "")).filter((one) => one !== ""))]
  if (reviewers.length === 0) return invalid("pr.requestReview needs at least one GitHub login, or org/team for a team")
  const source = sourceOf(tend)
  if (source === null) return { kind: "refused", refusing: "denied", why: askRoute(ref, reviewers) }
  const users = reviewers.filter((one) => !one.includes("/"))
  const teams = reviewers.filter((one) => one.includes("/")).map((one) => one.slice(one.indexOf("/") + 1))
  const sent = await sentOnce(tend, client(tend), (within) => within.rest("POST", `${pullPath(ref)}/requested_reviewers`, { reviewers: users, team_reviewers: teams }))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the review request")
  return wrote({ requested: reviewers, source })
}

const OUTSIDE = /^\/|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/
const IMAGES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]
const VIDEOS = [".mp4", ".mov", ".webm"]
const PASSED = ["PATH", "HOME"]

export const passedEnv = (tend: Tend): readonly (readonly [string, string])[] =>
  PASSED.flatMap((name) => {
    const value = tend.world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })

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

const uploads = shape<{ readonly files: readonly { readonly url: string }[] }>({ files: list(shape({ url: text })) })

const urlsOf = (stdout: string): readonly string[] | null => {
  try {
    const read = decodeWith(uploads, JSON.parse(stdout) as Json)
    return read.kind === "decoded" ? read.value.files.map((file) => file.url) : null
  } catch {
    return null
  }
}

export const attach = async (tend: Tend, ref: PrRef, files: readonly string[], to: "comment" | "body", caption: string | null): Promise<Wrote> => {
  if (files.length === 0) return invalid("pr.attach needs at least one file")
  const outside = files.filter((file) => OUTSIDE.test(file))
  if (outside.length > 0) return invalid(`pr.attach takes paths inside your checkout, relative to it; ${outside.join(", ")} is not one`)
  const unknown = files.filter((file) => kindOf(file) === null)
  if (unknown.length > 0) return invalid(`pr.attach uploads images (${IMAGES.join(", ")}) and videos (${VIDEOS.join(", ")}); ${unknown.join(", ")} is neither. Nothing was uploaded.`)
  const checkout = checkoutOf(tend)
  if (checkout === null) return invalid(`You stand in no checkout, so pr.attach has no workspace to read ${files.join(", ")} from. Call it from a Tendy's checkout.`)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  const token = tend.setting(TOKEN, nullable(text))
  if (token.kind === "refused" || token.value === null || blank(token.value)) return invalid(faultWords({ kind: "no-token" }))
  const unprintable = files.filter((file) => /[\n\r\0]/.test(file))
  if (unprintable.length > 0) return invalid("pr.attach takes file names without line breaks or NUL; rename the file and attach it again. Nothing was uploaded.")
  const root = await canonical(tend, checkout)
  const real = await Promise.all(files.map((file) => canonical(tend, join(checkout, normalize(file)))))
  if (root === null || real.includes(null)) return invalid(`pr.attach could not find ${files.join(", ")} in your workspace, so nothing was uploaded.`)
  const escaped = files.filter((_, at) => !real[at]!.startsWith(`${root}/`))
  if (escaped.length > 0) return invalid(`pr.attach reads files only inside your workspace; ${escaped.join(", ")} leads outside it, through a link. Copy the file into your workspace and attach the copy.`)
  const title = caption === null || blank(caption) ? [] : ["--title", caption]
  const env = [...passedEnv(tend), ["GH_TOKEN", token.value] as const]
  const output = await tend.world.processes.run({ program: "gh", args: ["attach", "--repo", `${ref.owner}/${ref.repo}`, "--json", ...title, String(ref.number), ...(real as string[])], cwd: root, env, stdin: new Uint8Array() }, tend.signal)
  const decoder = new TextDecoder()
  const stdout = decoder.decode(output.stdout).trim()
  if (!succeeded(output)) {
    const words = decoder.decode(output.stderr).trim() || stdout || (output.exit.kind === "not-started" ? output.exit.why : `it exited ${JSON.stringify(output.exit)}`)
    return { kind: "refused", refusing: "unreachable", why: `gh attach could not upload ${files.join(", ")} to ${named(ref)}, so nothing was attached: ${words}` }
  }
  const urls = urlsOf(stdout)
  if (urls === null || urls.length !== files.length || urls.includes("")) return { kind: "refused", refusing: "unreachable", why: `gh attach answered ${urls?.length ?? 0} links for ${files.length} files on ${named(ref)}; read its answer before linking: ${stdout}` }
  const attached = files.map((file, at) => ({ file, url: urls[at]! }))
  const markdown = attached.map(({ file, url }) => `${kindOf(file) === "image" ? "!" : ""}[${caption === null || blank(caption) ? file : caption}](${url})`).join("\n")
  const next = to === "comment" ? "post markdown as the body of a pr.reply without a thread" : "put markdown in the description you write with pr.edit"
  return wrote({ files: attached, markdown, how: `Uploaded ${files.join(", ")} to ${named(ref)}; nothing was posted. Now ${next}.` })
}
