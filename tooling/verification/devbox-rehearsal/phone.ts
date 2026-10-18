import { openSealedLine, type SealedLine, type SealSocket } from "../../../apps/daemon/src/phone/seal-client"
import { createBoardStreamByteConsumer } from "../../../packages/renderer/src/boards/board-stream"
import { createDeviceCredentialPort, createMemoryKeyVault, type DeviceCredentialPort, type DeviceStore, type StoredDevice } from "../../../packages/renderer/src/shell/device-credential"
import { sameVersion } from "../../../packages/protocol/src/build-version"
import type { TendBoardSnapshot } from "../../../packages/protocol/src/client"
import { HOME_ROUTE, pairingProofMessage, type LineAudience, type LinesAnswer, type MachineLine } from "../../../packages/protocol/src/phone-gateway-wire"
import { realClock, realTimers } from "../../../packages/protocol/src/timers"

const memoryStore = (): DeviceStore => {
  let held: StoredDevice | null = null
  return { read: () => held, write: (device) => { held = device } }
}

export type ScriptedPhone = {
  readonly homeLines: () => Promise<LinesAnswer>
  readonly machineBoard: (machine: MachineLine) => Promise<TendBoardSnapshot>
  readonly close: () => void
}

const open = (url: string, fingerprint: string): Promise<SealedLine> =>
  openSealedLine({ timers: realTimers, socket: new WebSocket(url) as unknown as SealSocket, fingerprint, handshakeTimeoutMs: 10_000 })

const answerText = async (response: Response): Promise<string> => `${response.status} ${(await response.text()).slice(0, 400)}`

const sessionCookie = async (line: SealedLine, credential: DeviceCredentialPort, device: StoredDevice, audience: LineAudience): Promise<string> => {
  const challenge = await line.fetch("/v1/session/nonce")
  if (challenge.status !== 200) throw new Error(`The session nonce was refused: ${await answerText(challenge)}`)
  const { nonce } = await challenge.json() as { nonce: string }
  const proof = await credential.prove(device, { nonce, audience })
  const answer = await line.fetch("/v1/session", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId: device.deviceId, proof }),
  })
  if (answer.status !== 200) throw new Error(`The session on route ${audience.route} was refused: ${await answerText(answer)}`)
  const cookie = answer.headers.get("set-cookie")
  if (cookie === null) throw new Error(`The session on route ${audience.route} set no cookie.`)
  return cookie.split(";")[0]!
}

const firstSnapshot = async (line: SealedLine, cookie: string, timeoutMs: number): Promise<TendBoardSnapshot> => {
  const abort = AbortSignal.timeout(timeoutMs)
  const response = await line.fetch("/v1/board/stream", { headers: { cookie }, signal: abort })
  if (response.status !== 200 || response.body === null) throw new Error(`The board stream was refused: ${await answerText(response)}`)
  const reader = response.body.getReader()
  const found = Promise.withResolvers<TendBoardSnapshot>()
  const consumer = createBoardStreamByteConsumer({
    timers: realTimers, buildRule: sameVersion,
    onSnapshot: found.resolve,
    onProtocolFailure: (detail) => found.reject(new Error(`The board stream failed: ${detail}`)),
    onBuildSkew: (buildId) => found.reject(new Error(`The board stream is another build: ${buildId}`)),
    onClosed: () => found.reject(new Error("The board stream closed before a snapshot.")),
  })
  const pump = (async () => {
    for (;;) {
      const next = await reader.read()
      if (next.done) { await consumer.closed(); return }
      await consumer.receive(next.value)
    }
  })()
  pump.catch(found.reject)
  try { return await found.promise }
  finally { consumer.cancel(); await reader.cancel().catch(() => undefined) }
}

export const pairScriptedPhone = async (input: { relayPipeUrl: string; fingerprint: string; code: string }): Promise<ScriptedPhone> => {
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(), store: memoryStore(), now: realClock.now })
  const home = await open(input.relayPipeUrl, input.fingerprint)
  const lines: SealedLine[] = [home]
  const enrolment = await credential.enrol()
  const paired = await home.fetch("/v1/pair", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: input.code, name: "Rehearsal phone", publicKey: enrolment.publicKey,
      proof: await enrolment.prove(pairingProofMessage(input.code, input.fingerprint)) }),
  })
  if (paired.status !== 200) throw new Error(`Pairing was refused: ${await answerText(paired)}`)
  const { deviceId } = await paired.json() as { deviceId: string }
  const device = await enrolment.remember(deviceId, { fingerprint: input.fingerprint })
  const homeCookie = await sessionCookie(home, credential, device, { route: HOME_ROUTE, fingerprint: input.fingerprint })
  return {
    homeLines: async () => {
      const answer = await home.fetch("/v1/lines", { headers: { cookie: homeCookie } })
      if (answer.status !== 200) throw new Error(`The home's lines were refused: ${await answerText(answer)}`)
      return await answer.json() as LinesAnswer
    },
    machineBoard: async (machine) => {
      const line = await open(machine.line, machine.fingerprint)
      lines.push(line)
      const cookie = await sessionCookie(line, credential, device, { route: machine.routeId, fingerprint: machine.fingerprint })
      return firstSnapshot(line, cookie, 30_000)
    },
    close: () => { for (const line of lines) line.close() },
  }
}
