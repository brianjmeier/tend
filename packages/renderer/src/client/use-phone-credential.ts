
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { TendClientPort } from "../../../protocol/src/client"
import type { DeviceCredentialPort, StoredDevice } from "../shell/device-credential"
import { DEVICE_UNPAIRED_CODE, SESSION_PROOF_OUTDATED_CODE } from "./page-client"
import { type FetchLike, deviceNameGuess, pairingCodeFromHash, pairWithCode, sealFingerprintFromHash } from "../shell/pairing"

export type PairingState =
  | { readonly phase: "checking" }
  | {
      readonly phase: "unpaired"
      readonly refusal: string | null
      readonly pending: boolean
    }
  | { readonly phase: "paired"; readonly device: StoredDevice; readonly client: TendClientPort }
  | { readonly phase: "outdated"; readonly device: StoredDevice }

export const SKEW_RELOAD_KEY = "tend.skew-reload"

export interface SkewReloadStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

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
  readonly fetch: FetchLike
  readonly hash: string
  readonly replaceHash: () => void
  readonly userAgent: string
  readonly maxTouchPoints?: number
  readonly openClient: (device: StoredDevice) => TendClientPort
  readonly reload?: () => void
  readonly skewStore?: SkewReloadStore
}

export interface PhoneCredential {
  readonly state: PairingState
  readonly pair: (code: string) => void
  readonly unpair: (refusal: string | null) => void
}

const NO_SUBSCRIBE = () => () => {}

export const usePhoneCredential = (ports: PhoneCredentialPorts): PhoneCredential => {
  const [state, setState] = useState<PairingState>({ phase: "checking" })
  const portsRef = useRef(ports)
  portsRef.current = ports

  const exchange = useCallback(async (code: string, fingerprint: string | null = null) => {
    try {
      const { fetch: doFetch, credential, userAgent, maxTouchPoints, openClient } = portsRef.current
      const enrolment = await credential.enrol()
      const outcome = await pairWithCode({
        fetch: doFetch,
        code,
        name: deviceNameGuess(userAgent, maxTouchPoints),
        publicKey: enrolment.publicKey,
      })
      if (outcome.kind === "paired") {
        const device = await enrolment.remember(
          outcome.device.deviceId,
          outcome.device.token,
          fingerprint === null ? undefined : { fingerprint },
        )
        setState({ phase: "paired", device, client: openClient(device) })
      } else {
        setState({ phase: "unpaired", refusal: outcome.message, pending: false })
      }
    } catch (error) {
      setState({
        phase: "unpaired",
        refusal: error instanceof Error ? error.message : String(error),
        pending: false,
      })
    }
  }, [])

  useEffect(() => {
    const { hash, replaceHash, credential, openClient } = portsRef.current
    const code = pairingCodeFromHash(hash)
    if (code !== null) {
      const fingerprint = sealFingerprintFromHash(hash)
      replaceHash()
      void exchange(code, fingerprint)
      return
    }
    const remembered = credential.remembered()
    setState(
      remembered === null
        ? { phase: "unpaired", refusal: null, pending: false }
        : { phase: "paired", device: remembered, client: openClient(remembered) },
    )
  }, [exchange])

  const pair = useCallback(
    (code: string) => {
      setState({ phase: "unpaired", refusal: null, pending: true })
      void exchange(code)
    },
    [exchange],
  )

  const unpair = useCallback((refusal: string | null) => {
    void portsRef.current.credential.forget()
    setState({ phase: "unpaired", refusal, pending: false })
  }, [])

  const client = state.phase === "paired" ? state.client : undefined
  const clientState = useSyncExternalStore(
    useMemo(() => client?.subscribe ?? NO_SUBSCRIBE, [client]),
    () => client?.getState(),
    () => client?.getState(),
  )
  useEffect(() => {
    if (clientState === undefined || clientState.status !== "unavailable") return
    if (clientState.issue.code === SESSION_PROOF_OUTDATED_CODE) {
      setState((current) => current.phase === "paired" ? { phase: "outdated", device: current.device } : current)
    } else if (clientState.issue.code === DEVICE_UNPAIRED_CODE) {
      unpair(UNPAIRED_SENTENCE)
    } else if (clientState.issue.code === "daemon-build-skew") {
      const { reload, skewStore } = portsRef.current
      if (reload !== undefined && skewStore !== undefined && shouldReloadForSkew(skewStore, clientState.issue.message)) {
        reload()
      }
    }
  }, [clientState, unpair])

  return { state, pair, unpair }
}
