import { at, decodeWith, list, nullable, refusal as refusalCodec, struct, TendyId, text, union, type Decoder, type Json } from "../../../../packages/protocol/src/index"
import type { Said, Telling, Told, Words } from "../../../../packages/tend/src/ports"
import type { Clock, MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Procedure } from "./far"
import { endedRefusal, forwarded } from "./forwarded"
import type { Host } from "./forward"
import { aboutRefusal, type Peers } from "./route"

export const TENDIES_TOLD = "tendies.told"

export type ToldCall = { readonly tendy: TendyId }

const toldCall = struct<ToldCall>({ tendy: TendyId })

const said = struct<Said>({ line: text, answered: nullable(text), at })

const telling: Decoder<Telling> = union<Telling>({
  told: { told: struct<Told>({ brief: nullable(text), said: list(said) }) },
  refused: { refusal: refusalCodec },
})

const toldHere = async (words: Words, tendy: TendyId, peers: Peers): Promise<Telling> => {
  const why = aboutRefusal(TENDIES_TOLD, tendy, peers)
  return why === null ? words.told(tendy) : { kind: "refused", refusal: refusal("denied", why) }
}

export const toldOverLink = (words: Words, peers: Peers): Readonly<Record<string, Procedure>> => ({
  [TENDIES_TOLD]: async (_by, input) => {
    const read = decodeWith(toldCall, input)
    if (read.kind === "refused") return { kind: "failed", why: `${TENDIES_TOLD} was sent something it does not read: ${read.why}` }
    return { kind: "answered", value: (await toldHere(words, read.value.tendy, peers)) as unknown as Json }
  },
})

export type ToldCallsOptions = {
  readonly host: (tendy: TendyId) => Host
  readonly here: Words
  readonly link: (machine: MachineId) => Link | null
  readonly clock: Pick<Clock, "now">
  readonly signal: AbortSignal
}

export const toldCalls = (options: ToldCallsOptions): Words => {
  const { host, here, link, clock, signal } = options
  return {
    told: async (tendy) => {
      const on = host(tendy)
      if (on.kind === "here") return here.told(tendy)
      if (on.kind === "ended") return { kind: "refused", refusal: endedRefusal(on.name, on.machine) }
      const sent = await forwarded(link(on.machine), on.machine, TENDIES_TOLD, { tendy }, { kind: "tend" }, signal, telling, clock)
      return sent.kind === "answered" ? sent.value : { kind: "refused", refusal: sent.refusal }
    },
  }
}
