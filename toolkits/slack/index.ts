import { defineToolkit, doneAll, refused, type Answer, type Json, type Tend } from "tend"

import { ask, blocksOf, callerOf, countOf, forgetSeen, HOST, look, newsWords, saw, sawNews, whereWords, type Place } from "./conversation"
import { forgetWaits, replies, unwatch, waitHere, waitingWords, watches, watchingWords } from "./waits"
import { CHECKS } from "./read-state"
import { activityInput, PAGE_BREAK_CHARS, SEARCH, SEARCH_CALLS, whatsNew } from "./whats-new"

const ONLY_A_TENDY_SENDS = "only a Tendy sends to Slack through Tend: the person and a role write in Slack themselves"

const ONLY_A_TENDY_WATCHES = "only a Tendy watches Slack through Tend, since what is new is mailed to it"

const SENT_LINK = /\/archives\/[A-Z0-9]+\/p(\d{10})(\d{6})/

const SENT_TS = /\b(\d{10}\.\d{6})\b/

const sentAt = (words: string): string | null => {
  const link = SENT_LINK.exec(words)
  return link === null ? (SENT_TS.exec(words)?.[1] ?? null) : `${link[1]}.${link[2]}`
}

const given = (input: { readonly [name: string]: Json | undefined }): Json => Object.fromEntries(Object.entries(input).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])))

const heldBackWords = (place: Place, news: string): string => `Not sent: ${whereWords(place)} has something you were not shown. Read it, then send what still fits, or nothing.\n\n${news}`

const unkeptWords = (place: Place): string => `The message went out, and Tend could not keep that you wait for a reply: look in ${whereWords(place)} yourself.`

type Sending = { readonly channel_id: string; readonly message: string; readonly thread_ts?: string | undefined; readonly reply_broadcast?: boolean | undefined; readonly needs_reply: boolean }

const send = async (tend: Tend, input: Sending): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return refused("denied", ONLY_A_TENDY_SENDS)
  const place: Place = { channel: input.channel_id, thread: input.thread_ts ?? null }
  const before = await look(tend, me, place)
  if (before.kind === "refused") return before.answer
  if (countOf(before.news) > 0) {
    await sawNews(tend, me, place.channel, before.news)
    return refused("gone", heldBackWords(place, newsWords(before.news)))
  }
  const sent = await ask(tend, "slack_send_message", given({ channel_id: input.channel_id, message: input.message, thread_ts: input.thread_ts, reply_broadcast: input.reply_broadcast }))
  if (sent.kind === "refused") return sent.answer
  const watched: Place = { channel: place.channel, thread: place.thread ?? sentAt(sent.words) }
  const after = await look(tend, me, watched)
  const since = after.kind === "looked" ? [...after.news.thread, ...after.news.channel] : []
  if (after.kind === "looked") await sawNews(tend, me, watched.channel, after.news)
  if (!input.needs_reply) return doneAll({ sent: sent.words, since, waiting: null })
  const kept = await waitHere(tend, "reply", me, watched)
  return doneAll({ sent: sent.words, since, waiting: kept.kind === "written" ? waitingWords(watched) : unkeptWords(watched) })
}

type Watching = { readonly channel_id: string; readonly thread_ts?: string | undefined }

const placeOf = (input: Watching): Place => ({ channel: input.channel_id, thread: input.thread_ts ?? null })

const watch = async (tend: Tend, input: Watching): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return refused("denied", ONLY_A_TENDY_WATCHES)
  const place = placeOf(input)
  const now = await look(tend, me, place)
  if (now.kind === "refused") return now.answer
  await sawNews(tend, me, place.channel, now.news)
  const kept = await waitHere(tend, "watch", me, place)
  if (kept.kind !== "written") return refused("unreachable", `Tend could not keep that you watch ${whereWords(place)}, so nothing is watched: look there yourself`)
  return doneAll({ watching: watchingWords(place), since: [...now.news.thread, ...now.news.channel] })
}

const unwatched = async (tend: Tend, input: Watching): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return refused("denied", ONLY_A_TENDY_WATCHES)
  const place = placeOf(input)
  if (!(await watches(tend, me, place))) return refused("invalid", `you do not watch ${whereWords(place)}`)
  const removed = await unwatch(tend, me, place)
  if (removed.kind !== "written") return refused("unreachable", `Tend could not stop watching ${whereWords(place)}: call slack.unwatch again`)
  return doneAll({ watching: null })
}

const read = async (tend: Tend, tool: string, channel: string, input: Json): Promise<Answer> => {
  const said = await ask(tend, tool, input)
  if (said.kind === "refused") return said.answer
  const me = callerOf(tend)
  if (me !== null) await saw(tend, me, channel, blocksOf(said.words))
  return said.answer
}

const PAGE = { limit: { type: "number", optional: true }, oldest: { type: "string", optional: true }, latest: { type: "string", optional: true }, cursor: { type: "string", optional: true } } as const

export default defineToolkit({
  id: "slack",
  name: "Slack",
  needs: "Requires a signed-in Slack MCP server at mcp.slack.com in this machine’s MCP servers. Keep the existing server and its name.",
  settings: [],
  secrets: [],
  tools: {
    send_message: {
      says: "Sends a message to a Slack channel, or into a thread when thread_ts is the ts of the thread's first message. Tend reads the thread and the channel first: when either holds something you were not shown, nothing is sent and the refusal carries it, so read it and send what still fits, or nothing. needs_reply is true when your message asks for something: Tend then looks at the thread and the channel every minute and mails you what is new, so end your turn instead of waiting in it. The answer's since is what was new when it went out, your own message included.",
      input: { channel_id: "string", message: "string", thread_ts: { type: "string", optional: true }, reply_broadcast: { type: "boolean", optional: true }, needs_reply: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => send(tend, input),
    },
    read_channel: {
      says: "Reads a Slack channel's messages, newest first, and keeps that you were shown them, so a send there is not held back for them. limit is how many, 100 at most; oldest and latest are Slack ts values that bound the time; cursor is the next page a former answer named.",
      input: { channel_id: "string", ...PAGE },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => read(tend, "slack_read_channel", input.channel_id, given({ ...input, response_format: "detailed" })),
    },
    read_thread: {
      says: "Reads a Slack thread, its first message and every reply, and keeps that you were shown them, so a send there is not held back for them. message_ts is the ts of the thread's first message.",
      input: { channel_id: "string", message_ts: "string", ...PAGE },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => read(tend, "slack_read_thread", input.channel_id, given({ ...input, response_format: "detailed" })),
    },
    whats_new: {
      says: `A broad digest of what is new in joined channels, DMs and group DMs, from the last 24 hours unless told otherwise. It stops after ${SEARCH_CALLS} pages or ${PAGE_BREAK_CHARS / 1000}K characters with coverage "more", so a message missing from it proves nothing: to check whether one message or DM was sent, or to find a topic, person or ticket, call the Slack server's ${SEARCH} through mcp_proxy.call, or slack.read_channel. Set since (inclusive) or until (exclusive) using YYYY-MM-DD in the machine's zone or a timestamp with an offset. For read or unread status, set check_read_state to check up to ${CHECKS} active conversations or threads. Missing or unchecked markers give unknown. When coverage is more, pass next as the next call's input. Slack search can lag.`,
      input: activityInput,
      onlyReads: true,
      calledBy: "anyone",
      call: whatsNew,
    },
    watch: {
      says: "Watches a Slack thread, or a whole channel when thread_ts is left out, that you did not write in: Tend looks there and in its channel every minute and mails you what is new until you call slack.unwatch. thread_ts is the ts of the thread's first message, or of a message whose replies you want to hear. The answer's since is what is there now that you were not shown.",
      input: { channel_id: "string", thread_ts: { type: "string", optional: true } },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => watch(tend, input),
    },
    unwatch: {
      says: "Stops watching a Slack thread or channel you watch with slack.watch, by the same channel_id and thread_ts.",
      input: { channel_id: "string", thread_ts: { type: "string", optional: true } },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => unwatched(tend, input),
    },
  },
  listens: [replies],
  words: {},
  publishes: {},
  base: "withProgramTools",
  supervises: null,
  redefines: {
    host: HOST,
    tools: {
      slack_send_message: { kind: "changed", to: "send_message" },
      slack_read_channel: { kind: "changed", to: "read_channel" },
      slack_read_thread: { kind: "changed", to: "read_thread" },
    },
  },
  skills: [],
  components: {},
  results: [],
  ended: async (tend, { tendy }) => {
    await forgetSeen(tend, tendy)
    await forgetWaits(tend, tendy)
  },
})
