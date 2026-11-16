import { answer as answerCodec, decodeWith, nullable, struct, TendyId, text, type Answer, type Decoder, type Json } from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { parseBranch, parseCommitId, parseRefName, type Branch, type Clock, type CommitId, type MachineId, type NameRefusal, type RefName } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import type { WorktreeActs } from "../worktrees/acts"
import type { Procedure } from "./far"
import { forwarded } from "./forwarded"
import type { Host } from "./forward"

export const WORKTREES_PUSH = "worktrees.push"
export const WORKTREES_SQUASH = "worktrees.squash"

export type PushCall = { readonly tendy: TendyId; readonly to: RefName; readonly lease: CommitId | null }

export type SquashCall = { readonly tendy: TendyId; readonly base: Branch; readonly message: string }

const named = <T extends string>(parse: (spelled: string) => T | NameRefusal): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const parsed = parse(text.decode(value, where, refuse))
    return typeof parsed === "string" ? parsed : refuse(`${where} is not a ${parsed.name}`)
  },
})

const pushCall = struct<PushCall>({ tendy: TendyId, to: named(parseRefName), lease: nullable(named(parseCommitId)) })

const squashCall = struct<SquashCall>({ tendy: TendyId, base: named(parseBranch), message: text })

const servedAs = <C>(name: string, decoder: Decoder<C>, act: (call: C, signal: AbortSignal) => Promise<Answer>): Procedure => async (_by, input, signal) => {
  const read = decodeWith(decoder, input)
  if (read.kind === "refused") return { kind: "failed", why: `${name} was sent something it does not read: ${read.why}` }
  return { kind: "answered", value: (await act(read.value, signal)) as unknown as Json }
}

export const worktreesOverLink = (acts: WorktreeActs): Readonly<Record<string, Procedure>> => ({
  [WORKTREES_PUSH]: servedAs(WORKTREES_PUSH, pushCall, (call, signal) => acts.push(call.tendy, { to: call.to, lease: call.lease }, signal)),
  [WORKTREES_SQUASH]: servedAs(WORKTREES_SQUASH, squashCall, (call, signal) => acts.squash(call.tendy, call.base, call.message, signal)),
})

export type WorktreeCallsOptions = {
  readonly host: (tendy: TendyId) => Host
  readonly here: WorktreeActs
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
}

export const worktreeCalls = (options: WorktreeCallsOptions): WorktreeActs => {
  const { host, here, link, clock } = options

  const acted = async (tendy: TendyId, name: string, input: PushCall | SquashCall, signal: AbortSignal, near: () => Promise<Answer>): Promise<Answer> => {
    const at = host(tendy)
    if (at.kind === "here") return near()
    if (at.kind === "ended") return refused("gone", `${at.name} has ended on ${at.machine}`)
    const sent = await forwarded(link(at.machine), at.machine, name, input as unknown as Json, { kind: "tendy", tendy }, signal, answerCodec, clock)
    return sent.kind === "answered" ? sent.value : { kind: "refused", refusal: sent.refusal }
  }

  return {
    push: (tendy, push, signal) => acted(tendy, WORKTREES_PUSH, { tendy, to: push.to, lease: push.lease }, signal, () => here.push(tendy, push, signal)),
    squash: (tendy, base, message, signal) => acted(tendy, WORKTREES_SQUASH, { tendy, base, message }, signal, () => here.squash(tendy, base, message, signal)),
  }
}
