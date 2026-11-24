import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../world/src/fake"
import type { Cryptography } from "../../world/src/index"
import { unmarking } from "../test-support/unmarking"
import { decodeKeyPair } from "./keys"
import { LINE_PIECE_BYTES, LINE_REQUEST_BYTES_BOUND, lineControl, linePieces } from "./phone"
import { ROUTE_FRAME_BOUND, ROUTE_PIPE_BACKLOG_BOUND } from "./relay"
import {
  SEAL_FINGERPRINT,
  SEAL_FRAME_BOUND,
  SEAL_STEP_ABOVE,
  SEAL_STEPS,
  SEAL_TAG_BYTES,
  SealBroken,
  daemonSeal,
  encodePlainChunk,
  encodePlainControl,
  phoneHello,
  readSealed,
  sealFingerprint,
} from "./seal"

const text = (value: string): Uint8Array => new TextEncoder().encode(value)
const read = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

const cryptoOf = (): Cryptography => fakeWorld(FAKE_START).world.crypto

const fingerprintOf = async (crypto: Cryptography, publicJwk: JsonWebKey): Promise<string> => {
  const fingerprint = await sealFingerprint(crypto, publicJwk)
  if (fingerprint === null) throw new Error("a minted key has no fingerprint")
  return fingerprint
}

const P256_PRIME = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n

const mirrored = (bytes: Uint8Array, point: number): Uint8Array => {
  const out = bytes.slice()
  const y = out.subarray(point + 33, point + 65)
  const negated = (P256_PRIME - BigInt(`0x${[...y].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`)).toString(16).padStart(64, "0")
  y.set(Uint8Array.from(negated.match(/../g) ?? [], (pair) => parseInt(pair, 16)))
  return out
}

const sealedLengths = async (lengths: readonly number[]): Promise<number[]> => {
  const { phone } = await opened(cryptoOf())
  const sealed: number[] = []
  for (const length of lengths) sealed.push((await phone.seal(new Uint8Array(length).fill(7))).length - SEAL_TAG_BYTES)
  return sealed
}

const opened = async (crypto: Cryptography) => {
  const key = await crypto.mint("agree")
  const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
  const daemon = await daemonSeal(crypto, key, phone.hello)
  if (daemon.kind !== "opened") throw new Error(`refused: ${daemon.why}`)
  return { key, hello: phone.hello, welcome: daemon.welcome, phone: await phone.finish(daemon.welcome), daemon: daemon.seal }
}

describe("the daemon's key", () => {
  test("a fingerprint is 32 base32 letters, the same for the same key and another for another", async () => {
    const crypto = cryptoOf()
    const one = await crypto.mint("agree")
    const two = await crypto.mint("agree")
    const first = await fingerprintOf(crypto, one.publicJwk)
    expect(first).toMatch(SEAL_FINGERPRINT)
    expect(await sealFingerprint(crypto, one.publicJwk)).toBe(first)
    expect(await sealFingerprint(crypto, two.publicJwk)).not.toBe(first)
    expect(await sealFingerprint(crypto, one.privateJwk)).toBeNull()
  })

  test("a stored seal key reads back as a key pair", async () => {
    const key = await cryptoOf().mint("agree")
    expect(decodeKeyPair(JSON.parse(JSON.stringify(key)))).toEqual(key)
  })
})

describe("the handshake", () => {
  test("a phone holding the fingerprint and the daemon holding the key agree, and both directions carry bytes", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    expect(read(await daemon.open(await phone.seal(text("hello from the phone"))))).toBe("hello from the phone")
    expect(read(await phone.open(await daemon.seal(text("hello from the daemon"))))).toBe("hello from the daemon")
    for (let turn = 0; turn < 5; turn += 1) {
      expect(read(await daemon.open(await phone.seal(text(`up ${turn}`))))).toBe(`up ${turn}`)
      expect(read(await phone.open(await daemon.seal(text(`down ${turn}`))))).toBe(`down ${turn}`)
    }
  })

  test("both ends name their session by the same digest of the handshake, and another handshake with the same daemon is another session", async () => {
    const crypto = cryptoOf()
    const { key, phone, daemon } = await opened(crypto)
    const again = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const second = await daemonSeal(crypto, key, again.hello)
    if (second.kind !== "opened") throw new Error(second.why)
    const secondPhone = await again.finish(second.welcome)
    expect([phone.session === daemon.session, secondPhone.session === second.seal.session, phone.session === secondPhone.session, phone.session]).toEqual([true, true, false, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/)])
  })

  test("a fake world shakes hands in the same bytes every run, so every key and nonce came from the world", async () => {
    const first = await opened(cryptoOf())
    const again = await opened(cryptoOf())
    expect([again.hello, again.welcome, await again.phone.seal(text("same"))]).toEqual([first.hello, first.welcome, await first.phone.seal(text("same"))])
  })

  test("what the relay carries is not what was said, and is as long as the seal's smallest size and a tag", async () => {
    const { phone } = await opened(cryptoOf())
    const sealed = await phone.seal(text("the board stream, in the clear"))
    expect(read(sealed)).not.toContain("board")
    expect(sealed.length).toBe(256 + SEAL_TAG_BYTES)
  })

  test("under the cipher go the words, one byte of 0x80 and zeros, with keys drawn under the label tend seal v2", async () => {
    const crypto = cryptoOf()
    const labels: string[] = []
    const sealedPlain: number[][] = []
    const watched: Cryptography = {
      ...crypto,
      derive: (secret, salt, info, length) => {
        labels.push(read(info))
        return crypto.derive(secret, salt, info, length)
      },
      sealer: async (key) => {
        const real = await crypto.sealer(key)
        return {
          seal: (nonce, plain) => {
            sealedPlain.push([...plain])
            return real.seal(nonce, plain)
          },
          open: real.open,
        }
      },
    }
    const key = await crypto.mint("agree")
    const hello = await phoneHello(watched, await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, hello.hello)
    if (daemon.kind !== "opened") throw new Error("refused")
    const phone = await hello.finish(daemon.welcome)
    await phone.seal(text("one"))
    expect(labels).toEqual(["tend seal v2"])
    expect(sealedPlain).toEqual([[...text("one"), 0x80, ...new Uint8Array(256 - 4)]])
  })

  test("a full piece of a body fills one of the seal's sizes to the byte, so only a body's last piece is padded", async () => {
    const { phone } = await opened(cryptoOf())
    const sealed: number[] = []
    for (const piece of linePieces(1, new Uint8Array(2 * LINE_PIECE_BYTES))) sealed.push((await phone.seal(piece)).length - SEAL_TAG_BYTES)
    expect(sealed).toEqual([LINE_PIECE_BYTES, LINE_PIECE_BYTES, 256])
  })

  test("the largest request a phone may send, sealed with its head, fits a pipe's backlog with none of it read yet", async () => {
    const { phone } = await opened(cryptoOf())
    const frames = [lineControl({ kind: "request", id: 1, method: "POST", path: "/v1/rpc/tendies.say", bytes: LINE_REQUEST_BYTES_BOUND }), ...linePieces(1, new Uint8Array(LINE_REQUEST_BYTES_BOUND))]
    let sealed = 0
    for (const frame of frames) sealed += (await phone.seal(frame)).length
    expect([sealed <= ROUTE_PIPE_BACKLOG_BOUND, LINE_REQUEST_BYTES_BOUND]).toEqual([true, 7 * 1024 * 1024])
  })

  test("the seal's sizes are 256 bytes, 1 KiB, 4 KiB, and then every 16 KiB", () => {
    expect([[...SEAL_STEPS], SEAL_STEP_ABOVE]).toEqual([[256, 1024, 4096], 16384])
  })

  test("frames of any length inside one size are one length to a relay", async () => {
    expect(await sealedLengths([0, 1, 30, 143, 187, 255])).toEqual([256, 256, 256, 256, 256, 256])
    expect(await sealedLengths([256, 600, 1023])).toEqual([1024, 1024, 1024])
    expect(await sealedLengths([1024, 4095])).toEqual([4096, 4096])
    expect(await sealedLengths([4096, 16383])).toEqual([16384, 16384])
    expect(await sealedLengths([16384, 20000, 32767, 32768])).toEqual([32768, 32768, 32768, 49152])
  })

  test("what was sealed opens as it was, whatever bytes it ends in", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    const said = [new Uint8Array(0), Uint8Array.of(0x80), Uint8Array.of(1, 0x80, 0, 0), new Uint8Array(12), new Uint8Array(255).fill(0x80), new Uint8Array(256), new Uint8Array(70_000).fill(9)]
    const heard: Uint8Array[] = []
    for (const plain of said) heard.push(await daemon.open(await phone.seal(plain)))
    expect(heard.map((plain) => [...plain])).toEqual(said.map((plain) => [...plain]))
  })

  test("a sealed frame of the most the seal carries still fits a route's pipe, and one byte more is refused", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    const most = await phone.seal(new Uint8Array(SEAL_FRAME_BOUND).fill(3))
    expect(most.length).toBe(ROUTE_FRAME_BOUND)
    expect((await daemon.open(most)).length).toBe(SEAL_FRAME_BOUND)
    await expect(phone.seal(new Uint8Array(SEAL_FRAME_BOUND + 1))).rejects.toThrow("a frame larger than the seal carries")
  })

  test("the hello and the welcome keep their lengths, and say the seal is the padded one", async () => {
    const { hello, welcome } = await opened(cryptoOf())
    expect([hello.length, hello[0], welcome.length, welcome[0]]).toEqual([86, 2, 147, 2])
  })

  test("a hello or a welcome of the seal from before padding is refused", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, phone.hello)
    if (daemon.kind !== "opened") throw new Error("refused")
    const before = (bytes: Uint8Array): Uint8Array => Uint8Array.of(1, ...bytes.subarray(1))
    expect(await daemonSeal(crypto, key, before(phone.hello))).toEqual({ kind: "refused", why: "not a hello this seal knows" })
    await expect(phone.finish(before(daemon.welcome))).rejects.toThrow("not a welcome this seal knows")
  })

  test("a phone expecting another daemon is refused before any agreement", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const other = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, other.publicJwk))
    expect(await daemonSeal(crypto, key, phone.hello)).toEqual({ kind: "refused", why: "the phone expects another daemon" })
  })

  test("a welcome from another daemon, even a well-formed one, does not finish", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const impostor = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const forged = await phoneHello(crypto, await fingerprintOf(crypto, impostor.publicJwk))
    const answer = await daemonSeal(crypto, impostor, forged.hello)
    if (answer.kind !== "opened") throw new Error("the impostor could not open its own line")
    await expect(phone.finish(answer.welcome)).rejects.toThrow("the welcome is another daemon's")
  })

  test("a relay that changes the welcome's ephemeral point breaks it", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, phone.hello)
    if (daemon.kind !== "opened") throw new Error("refused")
    const tampered = daemon.welcome.slice()
    tampered[70] = (tampered[70] ?? 0) ^ 1
    await expect(phone.finish(tampered)).rejects.toThrow(SealBroken)
  })

  test("a relay that mirrors a point, which leaves every agreement the same, still breaks the handshake", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, mirrored(phone.hello, 1))
    if (daemon.kind !== "opened") throw new Error(`refused: ${daemon.why}`)
    await expect(phone.finish(daemon.welcome)).rejects.toThrow("a frame that is not the next one from the other end")
    const again = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const honest = await daemonSeal(crypto, key, again.hello)
    if (honest.kind !== "opened") throw new Error(`refused: ${honest.why}`)
    await expect(again.finish(mirrored(honest.welcome, 1 + 65))).rejects.toThrow("a frame that is not the next one from the other end")
  })

  test("a hello that is not one, or whose point is off the curve, is refused in words", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    expect(await daemonSeal(crypto, key, new Uint8Array([2, 3, 4]))).toEqual({ kind: "refused", why: "not a hello this seal knows" })
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const offCurve = phone.hello.slice()
    offCurve[5] = (offCurve[5] ?? 0) ^ 0xff
    expect(await daemonSeal(crypto, key, offCurve)).toEqual({ kind: "refused", why: "the hello's point is not on the curve" })
  })

  test("a fingerprint that is not one says no hello, and a finished hello cannot finish twice", async () => {
    const crypto = cryptoOf()
    await expect(phoneHello(crypto, "short")).rejects.toThrow("that is not a daemon's fingerprint")
    await expect(phoneHello(crypto, "a".repeat(31) + "1")).rejects.toThrow("that is not a daemon's fingerprint")
    const key = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, phone.hello)
    if (daemon.kind !== "opened") throw new Error("refused")
    await phone.finish(daemon.welcome)
    await expect(phone.finish(daemon.welcome)).rejects.toThrow("this hello was already finished")
    await expect(phone.finish(new Uint8Array(3))).rejects.toThrow("this hello was already finished")
  })

  test("a welcome that is not one is refused", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const phone = await phoneHello(crypto, await fingerprintOf(crypto, key.publicJwk))
    await expect(phone.finish(new Uint8Array(3))).rejects.toThrow("not a welcome this seal knows")
  })
})

describe("a line under attack", () => {
  test("a changed byte, a repeated frame and a frame out of order each break the seal", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    const first = await phone.seal(text("one"))
    const second = await phone.seal(text("two"))
    const changed = second.slice()
    changed[0] = (changed[0] ?? 0) ^ 1
    await expect(daemon.open(second)).rejects.toThrow("a frame that is not the next one from the other end")
    expect(read(await daemon.open(first))).toBe("one")
    await expect(daemon.open(changed)).rejects.toThrow(SealBroken)
    expect(read(await daemon.open(second))).toBe("two")
    await expect(daemon.open(second)).rejects.toThrow(SealBroken)
    await expect(phone.open(first)).rejects.toThrow(SealBroken)
  })

  test("a frame sent back to the end that sealed it is refused, even at the count that end expects next", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    const first = await phone.seal(text("one"))
    const second = await phone.seal(text("two"))
    await expect(phone.open(second)).rejects.toThrow("a frame that is not the next one from the other end")
    expect(read(await daemon.open(first))).toBe("one")
    const down = await daemon.seal(text("down"))
    await expect(daemon.open(down)).rejects.toThrow("a frame that is not the next one from the other end")
    expect(read(await phone.open(down))).toBe("down")
  })

  test("a frame too short to carry a tag, or longer than the seal carries, is refused without opening", async () => {
    const { daemon } = await opened(cryptoOf())
    await expect(daemon.open(new Uint8Array(3))).rejects.toThrow("a frame too short to be sealed")
    await expect(daemon.open(new Uint8Array(ROUTE_FRAME_BOUND + 1))).rejects.toThrow("a frame larger than the seal carries")
  })

  test("a frame the other end sealed with no end mark breaks the seal, in words", async () => {
    const crypto = cryptoOf()
    const key = await crypto.mint("agree")
    const hello = await phoneHello(unmarking(crypto), await fingerprintOf(crypto, key.publicJwk))
    const daemon = await daemonSeal(crypto, key, hello.hello)
    if (daemon.kind !== "opened") throw new Error("refused")
    const phone = await hello.finish(daemon.welcome)
    await expect(daemon.seal.open(await phone.seal(text("one")))).rejects.toThrow("a frame with no end mark")
    expect(await readSealed(daemon.seal, await phone.seal(text("two")))).toEqual({ kind: "broken", why: "The seal is broken: a frame with no end mark." })
  })

  test("a sealed read is a frame, or a sentence saying why the seal broke", async () => {
    const { phone, daemon } = await opened(cryptoOf())
    expect(await readSealed(daemon, await phone.seal(encodePlainControl('{"t":"req","id":1}')))).toEqual({ kind: "frame", frame: { kind: "control", text: '{"t":"req","id":1}' } })
    const chunk = await readSealed(daemon, await phone.seal(encodePlainChunk(7, text("bytes"))))
    expect(chunk.kind === "frame" && chunk.frame.kind === "chunk" ? [chunk.frame.id, read(chunk.frame.data)] : null).toEqual([7, "bytes"])
    expect(await readSealed(daemon, await phone.seal(new Uint8Array([9])))).toEqual({ kind: "broken", why: "a frame that is not one" })
    expect(await readSealed(daemon, new Uint8Array(40))).toEqual({ kind: "broken", why: "The seal is broken: a frame that is not the next one from the other end." })
  })
})
