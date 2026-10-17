/**
 * The phone's credential, whole (mobile §2 / §3.2): does this page remember
 * a device, or did it arrive carrying a code? Pairing enrols a keypair and
 * exchanges the code, then remembers the daemon's answer; the client rides
 * the session that credential opens. And the ways the daemon can stop
 * knowing this page: a 401 `device-unpaired` forgets the device and lands on the
 * pairing screen (no retry could help), a build skew reloads the page once
 * — a page the daemon served picks up its build on the next load — and,
 * when the reload changed nothing (an installed app carries its own build),
 * stands on the outdated screen naming both builds; and a proof older than the daemon
 * accepts (`session-proof-outdated`, LD-10a) stands on the outdated screen
 * with the device and its key kept: only updating the app helps. What the
 * world contains is never a verdict on the credential: a ready snapshot
 * with no stations and no machines is an authenticated, empty home (UX-04),
 * not a lost pairing.
 *
 * Order at boot: a one-use native invitation matching the `#pair=` fragment
 * wins, then the remembered device, then the QR-only pairing screen. The
 * fragment is stripped before exchange so a reload never replays it.
 * Nothing in here draws.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { TendClientPort } from "../../../protocol/src/client"
import type { DeviceCredentialPort, StoredDevice } from "../shell/device-credential"
import { DEVICE_UNPAIRED_CODE, OUTDATED_SENTENCE, SESSION_PROOF_OUTDATED_CODE } from "./page-client"
import { pairingProofMessage } from "../../../protocol/src/phone-gateway-wire"
import { messageOf } from "../../../protocol/src/errors"
import { type FetchLike, deviceNameGuess, pairingCodeFromHash, pairWithCode } from "../shell/pairing"

export type PairingState =
  /** The first frame: the store not yet read, or a URL code in flight. */
  | { readonly phase: "checking" }
  | {
      readonly phase: "unpaired"
      /** One sentence about the last refusal, or nothing. */
      readonly refusal: string | null
      readonly pending: boolean
    }
  | {
      readonly phase: "paired"
      readonly device: StoredDevice
      readonly client: TendClientPort
      readonly refusal: string | null
    }
  /** This phone's Tend app signs a proof older than the daemon accepts. The
   *  device stays remembered; the screen asks for an update, never a code. */
  | { readonly phase: "outdated"; readonly device: StoredDevice; readonly sentence: string }

export const SKEW_RELOAD_KEY = "tend.skew-reload"

export interface SkewReloadStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** True exactly once per distinct skew sentence; false when the same
 *  sentence was already answered with a reload, or when the store
 *  refuses (a private tab) — then the error shows as it always did. */
export const shouldReloadForSkew = (store: SkewReloadStore, skew: string): boolean => {
  try {
    if (store.getItem(SKEW_RELOAD_KEY) === skew) return false
    store.setItem(SKEW_RELOAD_KEY, skew)
    return true
  } catch {
    return false
  }
}

export const UNPAIRED_SENTENCE = "This device is no longer paired."

export interface PhoneCredentialPorts {
  readonly credential: DeviceCredentialPort
  readonly forgetTrust: () => Promise<void>
  readonly fetch: FetchLike
  /** The page's hash at boot; stripped through `replaceHash` once read. */
  readonly hash: string
  readonly replaceHash: () => void
  /** Native one-use result of a scanned QR on the selected pinned home line. */
  readonly takePairingInvitation?: () => Promise<{ readonly code: string; readonly fingerprint: string } | null>
  readonly userAgent: string
  readonly maxTouchPoints?: number
  /** The client for a remembered device — the transport, handed the
   *  session the credential opens. */
  readonly openClient: (device: StoredDevice) => TendClientPort
  /** The page reloading itself, once, on a build skew. */
  readonly reload?: () => void
  readonly skewStore?: SkewReloadStore
}

export interface PhoneCredential {
  readonly state: PairingState
  /** Forget the device (the daemon refused it): back to the screen. */
  readonly unpair: (refusal: string | null) => void
}

const NO_SUBSCRIBE = () => () => {}

export const usePhoneCredential = (ports: PhoneCredentialPorts): PhoneCredential => {
  const [state, setState] = useState<PairingState>({ phase: "checking" })
  const portsRef = useRef(ports)
  portsRef.current = ports

  const unpair = useCallback((refusal: string | null) => {
    void (async () => {
      try {
        await portsRef.current.forgetTrust()
      } catch (error) {
        console.error("[tend] the saved trust could not be forgotten:", error)
      }
      setState({ phase: "unpaired", refusal, pending: false })
    })()
  }, [])

  const exchangeFailed = useCallback((refusal: string) => {
    const { credential, openClient } = portsRef.current
    const working = credential.remembered()
    if (working === null) unpair(refusal)
    else setState({ phase: "paired", device: working, client: openClient(working), refusal })
  }, [unpair])

  const exchange = useCallback(async (code: string, fingerprint: string) => {
    try {
      const { fetch: doFetch, credential, userAgent, maxTouchPoints, openClient } = portsRef.current
      const enrolment = await credential.enrol()
      const outcome = await pairWithCode({
        fetch: doFetch,
        code,
        name: deviceNameGuess(userAgent, maxTouchPoints),
        publicKey: enrolment.publicKey,
        proof: await enrolment.prove(pairingProofMessage(code, fingerprint)),
      })
      if (outcome.kind === "paired") {
        const device = await enrolment.remember(outcome.device.deviceId, { fingerprint })
        setState({ phase: "paired", device, client: openClient(device), refusal: null })
      } else {
        exchangeFailed(outcome.message)
      }
    } catch (error) {
      exchangeFailed(messageOf(error))
    }
  }, [exchangeFailed])

  useEffect(() => {
    const { hash, replaceHash, credential, openClient, takePairingInvitation } = portsRef.current
    const code = pairingCodeFromHash(hash)
    if (code !== null) replaceHash()
    let live = true
    void (async () => {
      const invitation = await takePairingInvitation?.().catch(() => null) ?? null
      if (!live) return
      if (invitation !== null && invitation.code === code && /^[a-z2-7]{32}$/.test(invitation.fingerprint)) {
        await exchange(invitation.code, invitation.fingerprint)
        return
      }
      const remembered = credential.remembered()
      setState(remembered === null
        ? { phase: "unpaired", refusal: null, pending: false }
        : { phase: "paired", device: remembered, client: openClient(remembered), refusal: null })
    })()
    return () => { live = false }
  }, [exchange])

  /* Is this page still the daemon's? Only the client's refusals say:
     device-unpaired forgets the device; a build skew reloads the page once,
     then stands on the outdated screen;
     an outdated proof keeps the device and stops on the outdated screen.
     A connecting or otherwise unavailable client keeps its credential so
     the ordinary retry ladder can heal it. */
  const client = state.phase === "paired" ? state.client : undefined
  const exchangeRefusal = useRef<string | null>(null)
  exchangeRefusal.current = state.phase === "paired" ? state.refusal : null
  useEffect(() => () => { void client?.stop?.() }, [client])
  const clientState = useSyncExternalStore(
    useMemo(() => client?.subscribe ?? NO_SUBSCRIBE, [client]),
    () => client?.getState(),
    () => client?.getState(),
  )
  useEffect(() => {
    if (clientState === undefined || clientState.status !== "unavailable") return
    if (clientState.issue.code === SESSION_PROOF_OUTDATED_CODE) {
      setState((current) => current.phase === "paired" ? { phase: "outdated", device: current.device, sentence: OUTDATED_SENTENCE } : current)
    } else if (clientState.issue.code === DEVICE_UNPAIRED_CODE) {
      unpair(exchangeRefusal.current ?? UNPAIRED_SENTENCE)
    } else if (clientState.issue.code === "daemon-build-skew") {
      const { reload, skewStore } = portsRef.current
      const sentence = clientState.issue.message
      if (reload !== undefined && skewStore !== undefined && shouldReloadForSkew(skewStore, sentence)) reload()
      else setState((current) => current.phase === "paired" ? { phase: "outdated", device: current.device, sentence } : current)
    }
  }, [clientState, unpair])

  return { state, unpair }
}
