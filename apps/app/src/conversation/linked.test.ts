import { expect, test } from "bun:test";

import {
  homeOf,
  LEAP_MS,
  leapedFor,
  leapedUntil,
  linkKind,
  rpc,
} from "../../../daemon/src/test-support/compose-harness";
import {
  devboxPair,
  homeOnly,
  movedTo,
} from "../../../daemon/src/test-support/compose-peer-harness";
import { answerOf, type Call } from "../../../../packages/client/src/index";
import {
  PIECE_BYTES,
  SayId,
  UploadId,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { pickingNothing, readFile } from "../../test-support/files";
import { attaching, base64Of, pickedOf } from "../composer/attachments";
import { NOWHERE } from "../shell/tabs";
import { outboxOf, shareKey } from "./outbox";

const SHARE = SayId.spelled("share-1");
const WORDS = SayId.spelled("say-1");

const BYTES = new Uint8Array(PIECE_BYTES * 2).map((_, n) => n % 251);

const DOWN = {
  why: "the link to devbox is down, so it got no answer",
  words: "Waiting for the connection to devbox",
};

test("with Home on a linked machine and the link cut, a share and a message with a file wait for the link and each arrives once when it is back, in the order last sent, also a share taken back and sent again meanwhile", async () => {
  const pair = await devboxPair();
  const root = await homeOf(pair.home);
  await movedTo(pair.home, "devbox");
  await homeOnly(pair, pair.home, "devbox");
  const call: Call = async (name, input) => {
    const { status, body } = await rpc(
      pair.home,
      name as never,
      pair.home.app,
      input as never,
    );
    return answerOf(name, status, body);
  };
  const clock = manualClock(0);
  const outbox = outboxOf({
    call,
    timers: clock,
    stashes: () => NOWHERE,
    from: "window",
    files: pickingNothing,
    phone: {
      picked: (_id, _index, facts) => ({
        ...facts,
        piece: async (offset, length) =>
          base64Of(BYTES.subarray(offset, offset + length)),
        blob: null,
      }),
      sending: () => {},
      sent: async () => null,
      back: () => {},
      going: () => {},
      done: () => {},
      onSending: () => () => {},
      onBack: () => () => {},
    },
  });
  outbox.start();
  const shelf = pickedOf(
    new File([BYTES], "shelf.mov", { type: "video/quicktime" }),
    readFile,
  );
  if (shelf.kind === "refused") throw new Error(shelf.why);
  const share = () =>
    outbox.send(root, {
      id: SHARE,
      way: "share",
      words: "A shelf to build",
      goes: "after",
      pointed: [],
      sight: null,
      slots: [attaching(shareKey(SHARE, 0), shelf.picked)],
    });
  const lane = () =>
    outbox.lane(root).map(({ words, travel, slots }) => ({
      words,
      travel: travel.kind,
      held: slots.map((slot) =>
        slot.kind === "attaching" ? slot.stalled : slot.kind,
      ),
    }));

  await pair.cut();
  share();
  outbox.send(root, {
    id: WORDS,
    way: "talk",
    words: "And this one",
    goes: "after",
    pointed: [],
    sight: null,
    slots: [attaching(UploadId.spelled("shelf-2"), shelf.picked)],
  });
  await leapedUntil(
    pair.clock,
    async () => lane().flatMap((one) => one.held),
    (held) => held.every((one) => one !== null),
  );
  expect(lane()).toEqual([
    { words: "A shelf to build", travel: "held", held: [DOWN] },
    { words: "And this one", travel: "held", held: [DOWN] },
  ]);

  outbox.takeBack(root, SHARE);
  share();
  pair.mend();
  await leapedUntil(
    pair.clock,
    () => linkKind(pair.home),
    (kind) => kind === "connected",
  );
  const given = () =>
    pair
      .far()
      .program.deliveries()
      .flatMap(({ text, attachments }) =>
        attachments.map((one) => [
          text.includes("A shelf to build") ? "share" : "words",
          one.name,
        ]),
      );
  for (let turn = 0; turn < 40 && given().length < 2; turn += 1) {
    clock.advance(15_000);
    await leapedFor(pair.clock, LEAP_MS);
  }
  expect(given()).toEqual([
    ["words", "shelf.mov"],
    ["share", "shelf.mov"],
  ]);
  for (const { path } of pair
    .far()
    .program.deliveries()
    .flatMap(({ attachments }) => attachments))
    expect(Buffer.compare(BYTES, await Bun.file(path).bytes())).toBe(0);
});
