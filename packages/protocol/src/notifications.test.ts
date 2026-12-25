import { expect, test } from "bun:test";

import { fakeWorld, FAKE_START } from "../../world/src/fake";
import { decodeWith } from "./decode";
import { FileId } from "./files";
import { SayId, TendyId } from "./ids";
import { openTicket, pushKey, sealTicket } from "./notifications";
import { PROCEDURES } from "./procedures";

test("a push opens only the asking Tendy on the intended pairing, even with several questions open", async () => {
  const { world } = fakeWorld(FAKE_START);
  const { crypto } = world;
  const { secret } = await crypto.mint("sign");
  const key = await pushKey(crypto, secret, "phone");
  const other = await pushKey(crypto, secret, "another");
  const moss = TendyId.spelled("t-moss");
  const ticket = await sealTicket(world, key, moss);
  expect(ticket).toHaveLength(208);
  expect(ticket).not.toEqual(await sealTicket(world, key, moss));
  expect(
    await sealTicket(world, key, TendyId.spelled("long".repeat(32))),
  ).toHaveLength(ticket.length);
  expect(await openTicket(crypto, key, ticket)).toBe(moss);
  expect(await openTicket(crypto, other, ticket)).toBeNull();
  expect(await openTicket(crypto, key, ticket.slice(1))).toBeNull();
  expect(
    await openTicket(
      crypto,
      key,
      (ticket[0] === "a" ? "b" : "a") + ticket.slice(1),
    ),
  ).toBeNull();
});

test("the sealed line accepts a bounded share and a token only for its own device", () => {
  const share = { id: SayId.spelled("abc"), text: " https://example.org " };
  const push = { kind: "apns", token: "01".repeat(32), key: "A".repeat(43) };
  expect(decodeWith(PROCEDURES["shares.receive"].input, share)).toEqual({
    kind: "decoded",
    value: share,
  });
  for (const text of [" ", "a".repeat(32769)])
    expect(
      decodeWith(PROCEDURES["shares.receive"].input, { ...share, text }).kind,
    ).toBe("refused");
  const media = {
    id: SayId.spelled("abc"),
    text: "",
    files: [FileId.spelled("a.jpg"), FileId.spelled("b.pdf")],
  };
  expect(decodeWith(PROCEDURES["shares.media"].input, media)).toEqual({
    kind: "decoded",
    value: media,
  });
  const tooMany = Array.from({ length: 9 }, (_, at) => `f-${at}.jpg`);
  for (const wrong of [
    { text: "a".repeat(32769) },
    { files: [] },
    { files: ["a.jpg", "a.jpg"] },
    { files: tooMany },
    { files: ["../a.jpg"] },
    { tendy: "t-other" },
  ]) {
    expect(
      decodeWith(PROCEDURES["shares.media"].input, { ...media, ...wrong }).kind,
    ).toBe("refused");
  }
  const start = {
    upload: "u-1",
    name: "a.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 64 * 1024 * 1024,
  };
  expect(decodeWith(PROCEDURES["shares.begin"].input, start).kind).toBe(
    "decoded",
  );
  for (const wrong of [
    { sizeBytes: 64 * 1024 * 1024 + 1 },
    { tendy: "t-other" },
    { path: "/etc/passwd" },
  ])
    expect(
      decodeWith(PROCEDURES["shares.begin"].input, { ...start, ...wrong }).kind,
    ).toBe("refused");
  expect(
    decodeWith(PROCEDURES["shares.append"].input, {
      upload: "u-1",
      offset: 0,
      data: "not base64!",
    }).kind,
  ).toBe("refused");
  expect(
    decodeWith(PROCEDURES["shares.complete"].input, {
      upload: "u-1",
      tendy: "t-other",
    }).kind,
  ).toBe("refused");
  expect(decodeWith(PROCEDURES["phone.push"].input, push).kind).toBe("decoded");
  for (const wrong of [
    { device: "someone" },
    { token: "bad" },
    { kind: "unknown" },
    { key: "not-a-key" },
  ]) {
    expect(
      decodeWith(PROCEDURES["phone.push"].input, { ...push, ...wrong }).kind,
    ).toBe("refused");
  }
});
