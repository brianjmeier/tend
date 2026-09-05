/**
 * The seal, both halves in one process: a home and a phone agree, a relay in
 * between reads nothing, and every way the bytes can be wrong is refused.
 */
import { describe, expect, test } from "bun:test"

import {
  base32Decode,
  base32Encode,
  decodePlain,
  decodeSealKey,
  encodePlainChunk,
  encodePlainControl,
  homeSeal,
  mintSealKey,
  phoneHello,
  SEAL_FINGERPRINT_PATTERN,
  SealBroken,
  sealFingerprint,
} from "./seal"

const subtle = crypto.subtle
const text = (value: string) => new TextEncoder().encode(value)
const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const openLine = async () => {
  const key = await mintSealKey(subtle)
  const fingerprint = await sealFingerprint(subtle, key.publicJwk)
  const phone = await phoneHello(subtle, fingerprint)
  const home = await homeSeal(subtle, key, phone.hello)
  if (home.kind !== "opened") throw new Error(`refused: ${home.why}`)
  const phoneSeal = await phone.finish(home.welcome)
  return { key, fingerprint, phoneSeal, homeSeal: home.seal }
}

describe("the home's key", () => {
  test("a fingerprint is 32 base32 letters, the same for the same key, another for another", async () => {
    const one = await mintSealKey(subtle)
    const two = await mintSealKey(subtle)
    const first = await sealFingerprint(subtle, one.publicJwk)
    expect(first).toMatch(SEAL_FINGERPRINT_PATTERN)
    expect(await sealFingerprint(subtle, one.publicJwk)).toBe(first)
    expect(await sealFingerprint(subtle, two.publicJwk)).not.toBe(first)
  })

  test("a stored key decodes only when both halves are P-256 and only the private one carries d", async () => {
    const key = await mintSealKey(subtle)
    expect(decodeSealKey(key)).toEqual(key)
    expect(decodeSealKey({ privateJwk: key.publicJwk, publicJwk: key.publicJwk })).toBeUndefined()
    expect(decodeSealKey({ privateJwk: key.privateJwk, publicJwk: key.privateJwk })).toBeUndefined()
    expect(decodeSealKey(null)).toBeUndefined()
  })

  test("base32 round-trips and refuses letters outside its alphabet", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255, 42])
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
    expect(base32Decode("not-base32!")).toBeUndefined()
  })
})

describe("the handshake", () => {
  test("a phone holding the fingerprint and the home holding the key agree; both directions carry bytes", async () => {
    const { phoneSeal, homeSeal: home } = await openLine()
    const up = await phoneSeal.seal(text("hello from the phone"))
    expect(read(await home.open(up))).toBe("hello from the phone")
    const down = await home.seal(text("hello from home"))
    expect(read(await phoneSeal.open(down))).toBe("hello from home")
    /* Many frames, in order, each direction on its own count. */
    for (let i = 0; i < 5; i += 1) {
      expect(read(await home.open(await phoneSeal.seal(text(`up ${i}`))))).toBe(`up ${i}`)
      expect(read(await phoneSeal.open(await home.seal(text(`down ${i}`))))).toBe(`down ${i}`)
    }
  })

  test("what the carrier sees is not what was said", async () => {
    const { phoneSeal } = await openLine()
    const sealed = await phoneSeal.seal(text("the board stream, in the clear"))
    expect(read(sealed)).not.toContain("board")
    expect(sealed.byteLength).toBe(text("the board stream, in the clear").byteLength + 16)
  })

  test("a phone expecting another home is refused before any agreement", async () => {
    const key = await mintSealKey(subtle)
    const other = await mintSealKey(subtle)
    const phone = await phoneHello(subtle, await sealFingerprint(subtle, other.publicJwk))
    const outcome = await homeSeal(subtle, key, phone.hello)
    expect(outcome).toEqual({ kind: "refused", why: "the phone expects another home" })
  })

  test("a welcome from another home, even a well-formed one, does not finish", async () => {
    const key = await mintSealKey(subtle)
    const impostor = await mintSealKey(subtle)
    const fingerprint = await sealFingerprint(subtle, key.publicJwk)
    const phone = await phoneHello(subtle, fingerprint)
    /* The impostor answers a hello addressed to it — it can build one — but
       the phone holds the real home's fingerprint. */
    const forged = await phoneHello(subtle, await sealFingerprint(subtle, impostor.publicJwk))
    const answer = await homeSeal(subtle, impostor, forged.hello)
    if (answer.kind !== "opened") throw new Error("the impostor could not even open its own line")
    await expect(phone.finish(answer.welcome)).rejects.toThrow("the welcome is another home's")
  })

  test("a relay that swaps the ephemeral point breaks the proof", async () => {
    const key = await mintSealKey(subtle)
    const fingerprint = await sealFingerprint(subtle, key.publicJwk)
    const phone = await phoneHello(subtle, fingerprint)
    const home = await homeSeal(subtle, key, phone.hello)
    if (home.kind !== "opened") throw new Error("refused")
    const tampered = new Uint8Array(home.welcome)
    /* The ephemeral point's x coordinate starts at 1 + 65 + 1. */
    tampered[70] ^= 1
    await expect(phone.finish(tampered)).rejects.toThrow(SealBroken)
  })

  test("a hello that is not one, or is the wrong size, is refused with a sentence", async () => {
    const key = await mintSealKey(subtle)
    expect(await homeSeal(subtle, key, new Uint8Array([2, 3, 4]))).toEqual({
      kind: "refused",
      why: "not a hello this seal knows",
    })
    const phone = await phoneHello(subtle, await sealFingerprint(subtle, key.publicJwk))
    const offCurve = new Uint8Array(phone.hello)
    offCurve[5] ^= 0xff
    expect(await homeSeal(subtle, key, offCurve)).toEqual({
      kind: "refused",
      why: "the hello's point is not on the curve",
    })
  })

  test("a fingerprint that is not one refuses to say hello; a finished hello cannot finish twice", async () => {
    await expect(phoneHello(subtle, "short")).rejects.toThrow("not a home's fingerprint")
    const { key } = await openLine()
    const phone = await phoneHello(subtle, await sealFingerprint(subtle, key.publicJwk))
    const home = await homeSeal(subtle, key, phone.hello)
    if (home.kind !== "opened") throw new Error("refused")
    await phone.finish(home.welcome)
    await expect(phone.finish(home.welcome)).rejects.toThrow("already finished")
  })
})

describe("a line under attack", () => {
  test("a flipped byte, a replayed frame, and a reordered frame each break the seal", async () => {
    const { phoneSeal, homeSeal: home } = await openLine()
    const first = await phoneSeal.seal(text("one"))
    const second = await phoneSeal.seal(text("two"))
    const flipped = new Uint8Array(second)
    flipped[0] ^= 1
    /* Reordered: the second arrives first. */
    await expect(home.open(second)).rejects.toThrow(SealBroken)
    /* The count did not move on a refusal: the right frame still opens. */
    expect(read(await home.open(first))).toBe("one")
    await expect(home.open(flipped)).rejects.toThrow(SealBroken)
    expect(read(await home.open(second))).toBe("two")
    /* Replayed: a frame already opened. */
    await expect(home.open(second)).rejects.toThrow(SealBroken)
    /* A frame from the wrong direction — the phone's own — never opens on the phone. */
    await expect(phoneSeal.open(first)).rejects.toThrow(SealBroken)
  })

  test("a frame too short to carry a tag is refused without touching the key", async () => {
    const { homeSeal: home } = await openLine()
    await expect(home.open(new Uint8Array(3))).rejects.toThrow("too short")
  })
})

describe("what rides inside", () => {
  test("a control and a chunk are told apart by their first byte and round-trip", () => {
    const control = encodePlainControl('{"t":"req","id":1}')
    expect(decodePlain(control)).toEqual({ kind: "control", text: '{"t":"req","id":1}' })
    const chunk = encodePlainChunk(7, text("bytes"))
    const decoded = decodePlain(chunk)
    expect(decoded?.kind).toBe("chunk")
    if (decoded?.kind === "chunk") {
      expect(decoded.id).toBe(7)
      expect(read(decoded.data)).toBe("bytes")
    }
    expect(decodePlain(new Uint8Array(0))).toBeUndefined()
    expect(decodePlain(new Uint8Array([9, 1, 2]))).toBeUndefined()
    expect(decodePlain(new Uint8Array([1, 0, 0]))).toBeUndefined()
    expect(decodePlain(new Uint8Array([0, 0xff, 0xfe]))).toBeUndefined()
  })
})
