import { expect, test } from "bun:test";

import {
  askNumberOf,
  commitmentOf,
  cpaceGenerator,
  cpaceTagsOf,
  DEVICE_NAME_BOUND,
  LINE_REQUEST_BYTES_BOUND,
  lineControl,
  linePieces,
  pairingLinkOf,
  readLineAsk,
  readLineTold,
  readPairingLink,
  readPairingUrl,
  sameTag,
  type PairingLink,
  mayNotCall,
  refusedAtTheDoor,
  PHONE_NOT_PAIRED,
  PHONE_REVOKED,
  PHONE_UNPAIRED,
  type LineAsk,
} from "./phone";
import { SIGNATURE_BYTES, SIGN_PUBLIC_BYTES } from "../../world/src/index";
import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { shaken } from "../test-support/handshake";
import { base64UrlOf } from "./keys";
import { decodePlain, SEAL_FRAME_BOUND } from "./seal";

const LINK: PairingLink = {
  relay: "https://relay.example",
  route: "abcdefghijklmnopqrstuvwxyz",
  code: "ABCD2345",
  seal: "abcdefghijklmnopqrstuvwxyz234567",
};

test("a pairing link is a tend link that reads back to what it carries, including when a non-special scheme puts //pair in the pathname", () => {
  const link = pairingLinkOf(LINK);
  const searchParams = new URL(link).searchParams;
  const opaque = readPairingUrl({
    protocol: "tend:",
    host: "",
    pathname: "//pair",
    searchParams,
  });
  const trailingSlash = readPairingUrl({
    protocol: "tend:",
    host: "",
    pathname: "//pair/",
    searchParams,
  });
  const wrongOpaque = readPairingUrl({
    protocol: "tend:",
    host: "",
    pathname: "//other",
    searchParams,
  });
  const extraPath = readPairingUrl({
    protocol: "tend:",
    host: "pair",
    pathname: "/extra",
    searchParams,
  });
  expect([
    link.startsWith("tend://pair?"),
    readPairingLink(link),
    opaque,
    trailingSlash,
    wrongOpaque,
    extraPath,
  ]).toEqual([true, LINK, LINK, LINK, null, null]);
});

test("a link with another scheme, a relay with a path, a short route, a code of the wrong letters or a seal that is not a fingerprint reads as none", () => {
  const spoiled = [
    pairingLinkOf(LINK).replace("tend:", "https:"),
    pairingLinkOf({ ...LINK, relay: "https://relay.example/path" }),
    pairingLinkOf({ ...LINK, route: "abc" }),
    pairingLinkOf({ ...LINK, code: "abcd2345" }),
    pairingLinkOf({ ...LINK, seal: "x" }),
  ];
  expect(spoiled.map(readPairingLink)).toEqual([null, null, null, null, null]);
});

test("a request names its bytes within the bound, and a pairing carries an ML-DSA-65 key and signature; anything else is not a line's ask", () => {
  const key = base64UrlOf(new Uint8Array(SIGN_PUBLIC_BYTES).fill(1));
  const signature = base64UrlOf(new Uint8Array(SIGNATURE_BYTES).fill(2));
  expect([
    readLineAsk(
      JSON.stringify({
        kind: "request",
        id: 1,
        method: "POST",
        path: "/v1/rpc/tendies.list",
        bytes: 2,
      }),
    )?.kind,
    readLineAsk(
      JSON.stringify({
        kind: "request",
        id: 1,
        method: "POST",
        path: "/v1/rpc/tendies.list",
        bytes: LINE_REQUEST_BYTES_BOUND + 1,
      }),
    ),
    readLineAsk(
      JSON.stringify({
        kind: "request",
        id: 1,
        method: "DELETE",
        path: "/v1/health",
        bytes: 0,
      }),
    ),
    readLineAsk(
      JSON.stringify({
        kind: "pair",
        code: "ABCD2345",
        key,
        name: "iPad",
        signature,
      }),
    )?.kind,
    readLineAsk(
      JSON.stringify({
        kind: "pair",
        code: "ABCD2345",
        key: key.slice(1),
        name: "iPad",
        signature,
      }),
    ),
    readLineAsk(
      JSON.stringify({ kind: "prove", key, signature: signature.slice(1) }),
    ),
    readLineAsk("not json"),
    readLineTold(JSON.stringify({ kind: "challenge", nonce: "n".repeat(43) }))
      ?.kind,
  ]).toEqual(["request", null, null, "pair", null, null, null, "challenge"]);
});

test("to a relay, pairing a phone by link, by number or by typed code under any name it may have, and proving a paired one, are frames of one size", async () => {
  const crypto = fakeWorld(FAKE_START).world.crypto;
  const { phone } = await shaken(crypto, await crypto.mint("agree"));
  const key = base64UrlOf(new Uint8Array(SIGN_PUBLIC_BYTES));
  const signature = base64UrlOf(new Uint8Array(SIGNATURE_BYTES));
  const asks: readonly LineAsk[] = [
    { kind: "prove", key, signature },
    { kind: "pair", code: "ABCD2345", name: "a", key, signature },
    {
      kind: "pair",
      code: "ABCD2345",
      name: "😀".repeat(DEVICE_NAME_BOUND / 2),
      key,
      signature,
    },
    {
      kind: "ask",
      name: "😀".repeat(DEVICE_NAME_BOUND / 2),
      key,
      commitment: "c".repeat(43),
      signature,
    },
    { kind: "confirm", name: "a", key, confirm: "c".repeat(43), signature },
  ];
  const sizes = await Promise.all(
    asks.map(async (ask) => (await phone.seal(lineControl(ask))).length),
  );
  expect(new Set(sizes).size).toBe(1);
});

test("bytes larger than a sealed frame go in pieces that each fit one, and join back whole", () => {
  const bytes = new Uint8Array(3 * 1024 * 1024 + 7).map((_, at) => at % 251);
  const pieces = linePieces(9, bytes);
  const read = pieces.map((piece) => decodePlain(piece));
  const joined = new Uint8Array(
    read.reduce(
      (total, one) => total + (one?.kind === "chunk" ? one.data.length : 0),
      0,
    ),
  );
  read.reduce((at, one) => {
    if (one?.kind !== "chunk") return at;
    joined.set(one.data, at);
    return at + one.data.length;
  }, 0);
  expect([
    pieces.length,
    pieces.every((piece) => piece.length <= SEAL_FRAME_BOUND),
    read.every((one) => one?.kind === "chunk" && one.id === 9),
    Bun.deepEquals(joined, bytes),
  ]).toEqual([4, true, true, true]);
});

test("the door's refusal of a call a phone may not make is one sentence, made and recognised in one place", () => {
  expect([
    mayNotCall("palette.history"),
    refusedAtTheDoor(mayNotCall("palette.history")),
    refusedAtTheDoor(mayNotCall("")),
    refusedAtTheDoor("palette.history is not one a phone may call."),
    refusedAtTheDoor("the credential is not the app's"),
  ]).toEqual([
    "palette.history is not one a phone may call",
    true,
    false,
    false,
    false,
  ]);
});

test("what a phone is told of its pairing says nothing of lines, proofs, seals, daemons or pipes", () => {
  expect(
    [PHONE_UNPAIRED, PHONE_REVOKED, PHONE_NOT_PAIRED].filter((said) =>
      /line|prov|seal|daemon|pipe/i.test(said),
    ),
  ).toEqual([]);
});

test("the number both ends show is six digits drawn from the seal, the session, the phone's key and both nonces, and another of any one gives another number", async () => {
  const crypto = fakeWorld(FAKE_START).world.crypto;
  const key = base64UrlOf(new Uint8Array(SIGN_PUBLIC_BYTES).fill(1));
  const other = base64UrlOf(new Uint8Array(SIGN_PUBLIC_BYTES).fill(4));
  const mine = new Uint8Array(32).fill(2);
  const theirs = new Uint8Array(32).fill(3);
  const number = await askNumberOf(
    crypto,
    "seal",
    "session",
    key,
    mine,
    theirs,
  );
  const others = await Promise.all([
    askNumberOf(crypto, "another seal", "session", key, mine, theirs),
    askNumberOf(crypto, "seal", "another session", key, mine, theirs),
    askNumberOf(crypto, "seal", "session", other, mine, theirs),
    askNumberOf(crypto, "seal", "session", key, theirs, theirs),
    askNumberOf(crypto, "seal", "session", key, mine, mine),
  ]);
  expect([
    /^[0-9]{6}$/.test(number),
    await askNumberOf(crypto, "seal", "session", key, mine, theirs),
    others.filter((one) => one === number),
    others.every((one) => /^[0-9]{6}$/.test(one)),
  ]).toEqual([true, number, [], true]);
});

test("a commitment is the same for the same nonce and another for another, and does not carry the nonce", async () => {
  const crypto = fakeWorld(FAKE_START).world.crypto;
  const nonce = new Uint8Array(32).fill(7);
  const committed = await commitmentOf(crypto, nonce);
  expect([
    committed === (await commitmentOf(crypto, nonce)),
    committed === (await commitmentOf(crypto, new Uint8Array(32).fill(8))),
    committed.includes(base64UrlOf(nonce)),
    committed.length,
  ]).toEqual([true, false, false, 43]);
});

test("both ends of a typed code reach the same two tags only with the same code, the same seal and the same session, and the two tags differ", async () => {
  const crypto = fakeWorld(FAKE_START).world.crypto;
  const tagsFor = async (
    phoneCode: string,
    daemonCode: string,
    daemonSeal: string,
    daemonSession: string,
  ): Promise<readonly boolean[]> => {
    const phone = await crypto.cpaceShare(
      cpaceGenerator(phoneCode, "seal", "session"),
    );
    const daemon = await crypto.cpaceShare(
      cpaceGenerator(daemonCode, daemonSeal, daemonSession),
    );
    const phoneMet = await crypto.cpaceMeet(phone.secret, daemon.public);
    const daemonMet = await crypto.cpaceMeet(daemon.secret, phone.public);
    if (phoneMet === null || daemonMet === null)
      throw new Error("a share did not meet");
    const heard = await cpaceTagsOf(
      crypto,
      phoneMet,
      "seal",
      "session",
      base64UrlOf(phone.public),
      base64UrlOf(daemon.public),
    );
    const said = await cpaceTagsOf(
      crypto,
      daemonMet,
      daemonSeal,
      daemonSession,
      base64UrlOf(phone.public),
      base64UrlOf(daemon.public),
    );
    return [
      sameTag(heard.phone, said.phone),
      sameTag(heard.daemon, said.daemon),
      sameTag(heard.phone, heard.daemon),
    ];
  };
  expect(
    await Promise.all([
      tagsFor("ABCD2345", "ABCD2345", "seal", "session"),
      tagsFor("ABCD2345", "ABCD2346", "seal", "session"),
      tagsFor("ABCD2345", "ABCD2345", "another seal", "session"),
      tagsFor("ABCD2345", "ABCD2345", "seal", "another session"),
    ]),
  ).toEqual([
    [true, true, false],
    [false, false, false],
    [false, false, false],
    [false, false, false],
  ]);
});

test("tags of another length or one letter apart are not the same tag", () => {
  const tag = "a".repeat(43);
  expect([
    sameTag(tag, tag),
    sameTag(tag, `${tag}a`),
    sameTag(tag, `b${tag.slice(1)}`),
    sameTag(tag, `${tag.slice(1)}b`),
  ]).toEqual([true, false, false, false]);
});
