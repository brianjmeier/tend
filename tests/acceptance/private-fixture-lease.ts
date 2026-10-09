import type { Timers } from "../../packages/protocol/src/timers"

export type FixtureLeaseIdentity = { home: string; sessionId: string; receipt: string; token: string; participant: string; incarnation: string }
export type FixtureLeaseRequest = FixtureLeaseIdentity & { sequence: number }
export type FixtureLeaseAck = FixtureLeaseRequest
export type FixtureLeasePorts = {
  now(): number
  timers: Timers
  request(input: FixtureLeaseRequest, signal: AbortSignal): Promise<FixtureLeaseAck>
  selfStop(): void
}

export const createFixtureLeaseClient = (identity: FixtureLeaseIdentity, ports: FixtureLeasePorts) => {
  let stopped = false
  let sequence = 0
  let expiresAt = ports.now() + 3000
  let expiry: unknown, renewal: unknown, requestDeadline: unknown
  let flight: { controller: AbortController; reject(reason: Error): void } | null = null
  let started: Promise<void> | null = null
  const refusal = (reason: string): Error => new Error(`Private fixture lease ${reason}.`)
  const stop = (reason: Error): void => {
    if (stopped) return
    stopped = true
    if (expiry !== undefined) ports.timers.clearTimeout(expiry)
    if (renewal !== undefined) ports.timers.clearTimeout(renewal)
    if (requestDeadline !== undefined) ports.timers.clearTimeout(requestDeadline)
    const outstanding = flight
    if (outstanding !== null) { outstanding.controller.abort(); outstanding.reject(reason) }
    ports.selfStop()
  }
  const armExpiry = (): void => {
    if (expiry !== undefined) ports.timers.clearTimeout(expiry)
    expiry = ports.timers.setTimeout(() => stop(refusal("expired before a fresh acknowledgement")), Math.max(0, expiresAt - ports.now()))
  }
  const issue = async (): Promise<void> => {
    if (stopped || flight !== null) throw refusal("cannot start another physical request")
    const current = ++sequence
    const controller = new AbortController()
    const failure = Promise.withResolvers<never>()
    void failure.promise.catch(() => undefined)
    flight = { controller, reject: failure.reject }
    requestDeadline = ports.timers.setTimeout(() => stop(refusal("request and body exceeded 1000ms")), 1000)
    try {
      const response = await Promise.race([ports.request({ ...identity, sequence: current }, controller.signal), failure.promise])
      if (stopped || ports.now() >= expiresAt || flight?.controller !== controller || current !== sequence) throw refusal("late acknowledgement after revocation or expiry")
      if (response.home !== identity.home || response.sessionId !== identity.sessionId || response.receipt !== identity.receipt || response.token !== identity.token || response.participant !== identity.participant || response.incarnation !== identity.incarnation || response.sequence !== current) throw refusal("acknowledgement did not match its current participant")
      ports.timers.clearTimeout(requestDeadline)
      requestDeadline = undefined
      flight = null
      expiresAt = ports.now() + 3000
      armExpiry()
      renewal = ports.timers.setTimeout(() => { void issue().catch((error) => stop(error instanceof Error ? error : refusal(String(error))) ) }, 500)
    } catch (error) {
      stop(error instanceof Error ? error : refusal(String(error)))
      throw error
    }
  }
  return {
    start: (): Promise<void> => {
      if (started === null) { armExpiry(); started = issue() }
      return started
    },
    revoke: (): void => stop(refusal("was revoked")),
  }
}
