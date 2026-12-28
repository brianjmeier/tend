import { describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  CallId,
  KEPT_NAMES,
  letterFrom,
  PageId,
  RegionId,
  TendyId,
  ThreadId,
  type Address,
  type Hand,
  type KeptName,
  type WaitingCall,
} from "../../protocol/src/index";
import { fixture } from "./fake";
import { nameIn, tendyOfCall, waitingWords } from "./waiting";

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const FERN = TendyId.spelled("t-fern");
const TIDAL_WREN = TendyId.spelled("t-tidal-wren");

const toFern: Address = { kind: "tendy", tendy: FERN };

const callOf = (
  procedure: KeptName,
  about: Address,
  hand: Hand,
): WaitingCall => ({
  id: `call-${procedure}`,
  procedure,
  about,
  machine: "devbox",
  at: "2026-11-11T11:25:00.000Z",
  hand,
  from: letterFrom(hand, ABOUT_NOTHING),
  refused: null,
});

const person: Hand = { kind: "person" };

const ABOUT: { readonly [N in KeptName]: Address } = {
  "settings.write": toFern,
  "boards.propose": toFern,
  "boards.drop": toFern,
  "boards.keep": toFern,
  "tendies.begin": toFern,
  "tendies.card": toFern,
  "tendies.takeCards": toFern,
  "tendies.end": toFern,
  "tendies.say": toFern,
  "overlay.say": toFern,
  "phone.say": toFern,
  "tendies.takeRole": toFern,
  "tendies.rename": toFern,
  "tendies.move": toFern,
  "tendies.answerMove": toFern,
  "tendies.order": toFern,
  "tendies.snooze": toFern,
  "tendies.pin": toFern,
  "tendies.unpin": toFern,
  "asks.answer": { kind: "kept", what: "ask", id: "ask-cap" },
  "asks.dismiss": { kind: "kept", what: "ask", id: "ask-cap" },
  "comments.send": toFern,
  "comments.reply": { kind: "kept", what: "thread", id: "th-rounding-1" },
  "comments.resolve": { kind: "kept", what: "thread", id: "th-rounding-1" },
  "comments.delete": { kind: "kept", what: "thread", id: "th-rounding-1" },
  "comments.clear": toFern,
  "mail.deliver": toFern,
};

describe("the words for a call that waits", () => {
  const data = fixture();

  test("each of the kept procedures has plain words with its Tendy's name, and no procedure name", () => {
    const worded = KEPT_NAMES.map((name) => [
      name,
      waitingWords(
        data,
        callOf(
          name,
          ABOUT[name],
          name === "mail.deliver" ? { kind: "tendy", tendy: MOSS } : person,
        ),
      ),
    ]);
    expect(KEPT_NAMES).toHaveLength(27);
    expect(Object.fromEntries(worded)).toEqual({
      "settings.write": "A setting for Fern",
      "boards.propose": "A change proposed to Fern's board",
      "boards.drop": "A proposal dropped from Fern's board",
      "boards.keep": "A proposal kept on Fern's board",
      "tendies.begin": "Begin Fern",
      "tendies.card": "A card for Fern",
      "tendies.takeCards": "Cards from you to Fern",
      "tendies.end": "End Fern",
      "tendies.say": "Words to Fern",
      "overlay.say": "Words to Fern",
      "phone.say": "Words to Fern",
      "tendies.takeRole": "A new role for Fern",
      "tendies.rename": "Rename Fern",
      "tendies.move": "Ask to move Fern to another garden",
      "tendies.answerMove": "Answer the move asked of Fern",
      "tendies.order": "Place Fern among the Tendies beside it",
      "tendies.snooze": "Snooze or wake Fern",
      "tendies.pin": "Pin Fern to a fallback pool",
      "tendies.unpin": "Unpin Fern",
      "asks.answer": "An answer to Linden's ask",
      "asks.dismiss": "Clearing Linden's ask",
      "comments.send": "Comments to Fern",
      "comments.reply": "A reply on a comment to Moss",
      "comments.resolve": "Resolve or reopen a comment to Moss",
      "comments.delete": "Delete a comment to Moss",
      "comments.clear": "Clear the resolved comments to Fern",
      "mail.deliver": "Mail from Moss to Fern",
    });
  });

  test("Home's Tendy and Home's own board are named Home; a Tendy the data does not know, and mail from Tend or the person, say so plainly", () => {
    expect(
      waitingWords(
        data,
        callOf("tendies.rename", { kind: "tendy", tendy: JUNIPER }, person),
      ),
    ).toBe("Rename Home");
    expect(
      waitingWords(data, callOf("boards.drop", { kind: "daemon" }, person)),
    ).toBe("A proposal dropped from Home's board");
    expect(
      waitingWords(
        data,
        callOf(
          "tendies.say",
          { kind: "tendy", tendy: TendyId.spelled("t-gone") },
          person,
        ),
      ),
    ).toBe("Words to a Tendy");
    expect(
      waitingWords(
        data,
        callOf(
          "asks.answer",
          { kind: "kept", what: "ask", id: "ask-gone" },
          person,
        ),
      ),
    ).toBe("An answer to a Tendy's ask");
    expect(
      waitingWords(data, callOf("mail.deliver", toFern, { kind: "tend" })),
    ).toBe("Mail from Tend to Fern");
    expect(waitingWords(data, callOf("mail.deliver", toFern, person))).toBe(
      "Mail from you to Fern",
    );
  });

  test("mail a page's script wrote is named as that script, never as Tend's own words or yours", () => {
    const page = {
      kind: "page" as const,
      page: PageId.spelled("plan"),
      region: RegionId.spelled("canvas"),
    };
    const call: WaitingCall = {
      ...callOf("mail.deliver", toFern, { kind: "tend" }),
      from: letterFrom({ kind: "tend" }, page),
    };
    expect(waitingWords(data, call)).toBe(
      'Mail from the script of the page "plan" in canvas to Fern',
    );
  });

  test("the Tendy a call is for is the one it addresses, the one an ask is from, or the one a thread is on; none for anything else", () => {
    expect(tendyOfCall(data, callOf("tendies.say", toFern, person))).toBe(FERN);
    expect(
      tendyOfCall(
        data,
        callOf(
          "asks.answer",
          { kind: "kept", what: "ask", id: CallId.spelled("ask-cap") },
          person,
        ),
      ),
    ).toBe(TIDAL_WREN);
    expect(
      tendyOfCall(
        data,
        callOf(
          "comments.reply",
          {
            kind: "kept",
            what: "thread",
            id: ThreadId.spelled("th-rounding-1"),
          },
          person,
        ),
      ),
    ).toBe(MOSS);
    expect(
      tendyOfCall(
        data,
        callOf(
          "asks.answer",
          { kind: "kept", what: "ask", id: "ask-gone" },
          person,
        ),
      ),
    ).toBeNull();
    expect(
      tendyOfCall(data, callOf("boards.drop", { kind: "daemon" }, person)),
    ).toBeNull();
  });
});

test("a Safety reviewer is named for the Tendy it reviews wherever the needs lines and alerts name a Tendy, never by its plant name", () => {
  const data = fixture();
  expect([
    nameIn(data, TendyId.spelled("t-still-sedge")),
    nameIn(data, TendyId.spelled("t-fern")),
  ]).toEqual(["Safety reviewer for Fern", "Fern"]);
});
