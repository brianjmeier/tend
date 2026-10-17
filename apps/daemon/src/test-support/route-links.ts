import { createRouteLink, type RelayLink, type RouteLinkOptions } from "../phone/relay-link"
import type { SealKey } from "../phone/seal"
import { sealedPipeFactory, SEAL_REFUSED_CODE, type SealedPipeFactory } from "../phone/sealed-door"

type HomeLinkOptions = Omit<RouteLinkOptions, "endpointKind" | "onRelayConnected" | "openSealedPipe"> & {
  readonly answer: (request: Request, admit: () => void) => Promise<Response>
  readonly sealKey?: SealKey
  readonly openSealedPipe?: SealedPipeFactory
  readonly onRelayConnected?: () => void
}

export const keylessPipe: SealedPipeFactory = (carrier) => {
  carrier.close(SEAL_REFUSED_CODE, "this door has no key")
  return { receive() {}, close: async () => {}, sealed: false }
}

const pipeOf = (options: HomeLinkOptions): SealedPipeFactory => {
  if (options.openSealedPipe !== undefined) return options.openSealedPipe
  if (options.sealKey === undefined) return keylessPipe
  return sealedPipeFactory({
    scope: options.scope,
    key: options.sealKey,
    subtle: options.subtle,
    answer: options.answer,
    timers: options.timers,
    now: options.now,
  })
}

export const homeLink = (options: HomeLinkOptions): RelayLink => {
  const { answer: _answer, sealKey: _sealKey, openSealedPipe: _openSealedPipe, onRelayConnected, ...link } = options
  return createRouteLink({
    ...link,
    endpointKind: "home",
    onRelayConnected: onRelayConnected ?? (() => {}),
    openSealedPipe: pipeOf(options),
  })
}
