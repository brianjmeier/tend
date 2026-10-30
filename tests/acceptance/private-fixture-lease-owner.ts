import { createHmac, timingSafeEqual } from "node:crypto"
import type { FixtureLeaseAck, FixtureLeaseIdentity, FixtureLeaseRequest, FixtureLeaseTiming } from "./private-fixture-lease"

type Participant = { participant: string; incarnation: string; releaseFile: string }
type FixtureRelease = Omit<FixtureLeaseIdentity, "token"> & { signature: string }
const payload = (record: Omit<FixtureLeaseIdentity, "token">): string => JSON.stringify(record)
export const signedFixtureRelease = (identity: FixtureLeaseIdentity): FixtureRelease => {
  const record = { home: identity.home, sessionId: identity.sessionId, receipt: identity.receipt, participant: identity.participant, incarnation: identity.incarnation }
  return { ...record, signature: createHmac("sha256", identity.token).update(payload(record)).digest("hex") }
}
const matchesRelease = (identity: FixtureLeaseIdentity, raw: unknown): boolean => {
  if (typeof raw !== "object" || raw === null) return false
  const record = raw as FixtureRelease
  if (record.home !== identity.home || record.sessionId !== identity.sessionId || record.receipt !== identity.receipt || record.participant !== identity.participant || record.incarnation !== identity.incarnation || typeof record.signature !== "string" || !/^[0-9a-f]{64}$/.test(record.signature)) return false
  return timingSafeEqual(Buffer.from(record.signature, "hex"), Buffer.from(signedFixtureRelease(identity).signature, "hex"))
}
export const createFixtureLeaseOwner = (identity: Omit<FixtureLeaseIdentity, "participant" | "incarnation"> & { participants: readonly Participant[] }, timing: FixtureLeaseTiming, ports: {
  now(): number
  readRelease(file: string): unknown | null
}) => {
  const entries = new Map(identity.participants.map((participant) => [participant.participant, { ...participant, sequence: 0, expiresAt: ports.now() + timing.grantMs }]))
  if (entries.size !== identity.participants.length || entries.size === 0) throw new Error("Private fixture participants must have distinct declared identities.")
  let revoked = false
  const firstAck = Promise.withResolvers<void>()
  void firstAck.promise.catch(() => undefined)
  const refusal = (reason: string): Error => new Error(`Private fixture lease ${reason}.`)
  return {
    ready: firstAck.promise,
    admitted: (): boolean => !revoked && [...entries.values()].every((entry) => entry.sequence > 0),
    acknowledge(input: FixtureLeaseRequest): FixtureLeaseAck {
      if (revoked) throw refusal("was revoked")
      if (input.home !== identity.home || input.sessionId !== identity.sessionId || input.receipt !== identity.receipt || input.token !== identity.token) throw refusal("authority did not match")
      const participant = entries.get(input.participant)
      if (participant === undefined || participant.incarnation !== input.incarnation) throw refusal("participant incarnation did not match")
      if (input.sequence !== participant.sequence + 1) throw refusal("request sequence was stale or repeated")
      const at = ports.now()
      if (at >= participant.expiresAt) throw refusal("participant expired")
      participant.sequence = input.sequence
      participant.expiresAt = at + timing.grantMs
      if ([...entries.values()].every((entry) => entry.sequence > 0)) firstAck.resolve()
      return { ...input }
    },
    revoke(): void {
      if (revoked) return
      revoked = true
      firstAck.reject(refusal("was revoked"))
    },
    released(): boolean {
      return [...entries.values()].every((participant) => matchesRelease({ home: identity.home, sessionId: identity.sessionId, receipt: identity.receipt, token: identity.token,
        participant: participant.participant, incarnation: participant.incarnation }, ports.readRelease(participant.releaseFile)))
    },
  }
}
