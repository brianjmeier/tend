import { describe, expect, test } from "bun:test";

import {
  MCP_PROXY_RESULT,
  PERSON,
  TEND_HAND,
  TEND_JOBS,
  TendyId,
  type Answer,
  type Hand,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  TEND_BUNDLE,
  type Allowed,
  type Sense,
} from "../../../../packages/protocol/src/overlay";
import { done } from "../../../../packages/tend/src/answers";
import {
  EXCLUDED_UNREAD,
  HOME_ALONE_LOOKS,
  LOOKED,
  lookingOn,
  OVERLAY_AWAY,
  OVERLAY_OFF,
} from "./look";

const HOME = TendyId.spelled("t-home");
const FERN = TendyId.spelled("t-fern");

const tendy = (id: TendyId): Hand => ({ kind: "tendy", tendy: id });

const ALLOWED: Allowed = {
  screen: true,
  accessibility: true,
  microphone: false,
  speech: false,
};

const never = (): AbortSignal => new AbortController().signal;

const looking = (
  given: {
    readonly on?: Json | null;
    readonly shown?: boolean;
    readonly excluded?: Json | null;
    readonly allows?: (senses: readonly Sense[]) => Allowed | string;
    readonly shot?: string | null;
  } = {},
) => {
  const {
    on = "on",
    shown = true,
    excluded = "com.1password.1password, com.example.bank",
    allows = () => ALLOWED,
    shot = null,
  } = given;
  const did: string[] = [];
  const look = lookingOn({
    root: () => HOME,
    on: () => on,
    shown: () => shown,
    excluded: () => excluded,
    overlay: {
      allow: async (senses) => {
        did.push(`allow ${senses.join(" ")}`.trim());
        const answer = allows(senses);
        return typeof answer === "string"
          ? { kind: "refused", error: "invalid", why: answer }
          : { kind: "read", answer };
      },
      shot: async (exclude) => {
        did.push(`shot without ${exclude.join(", ")}`);
        return shot === null
          ? {
              kind: "read",
              answer: {
                name: "screen.jpg",
                mimeType: "image/jpeg",
                image: "/9j/AA==",
              },
            }
          : { kind: "refused", error: "invalid", why: shot };
      },
    },
  });
  return { did, look: (by: Hand = tendy(HOME)) => look(by, never()) };
};

const why = (answer: Answer): string | null =>
  answer.kind === "refused" ? answer.refusal.why : null;

describe("Home's Tendy looking at the person's screen", () => {
  test("gets one fresh picture, taken without the excluded apps and Tend's own windows, under words that say it is the screen's", async () => {
    const { did, look } = looking();
    expect(await look()).toEqual(
      done(MCP_PROXY_RESULT, {
        content: [
          { type: "text", text: LOOKED },
          { type: "image", mimeType: "image/jpeg", data: "/9j/AA==" },
        ],
        isError: false,
      }),
    );
    expect(did).toEqual([
      "allow",
      `shot without com.1password.1password, com.example.bank, ${TEND_BUNDLE}`,
    ]);
    expect(LOOKED).toContain("not the person's");
  });

  test("no other Tendy, the person or Tend itself looks through it", async () => {
    const { did, look } = looking();
    expect([
      why(await look(tendy(FERN))),
      why(await look(PERSON)),
      why(await look(TEND_HAND)),
      did,
    ]).toEqual([HOME_ALONE_LOOKS, HOME_ALONE_LOOKS, HOME_ALONE_LOOKS, []]);
  });

  test("with the overlay turned on but Tend closed, nothing is taken, since nobody sees Tendy there", async () => {
    const { did, look } = looking({ shown: false });
    expect([why(await look()), did]).toEqual([OVERLAY_AWAY, ["allow"]]);
  });

  test("with the overlay off, or the excluded apps unreadable, nothing is taken and macOS is asked for nothing", async () => {
    const off = looking({ on: "off" });
    const unread = [null, 7, ["com.example.bank"]].map((excluded) =>
      looking({ excluded }),
    );
    expect([
      why(await off.look()),
      await Promise.all(unread.map(async (one) => why(await one.look()))),
      [off, ...unread].map((one) => one.did),
    ]).toEqual([
      OVERLAY_OFF,
      unread.map(() => EXCLUDED_UNREAD),
      [off, ...unread].map(() => ["allow"]),
    ]);
  });

  test("Screen Recording that is missing is named each time, and Home's look never makes macOS ask for it", async () => {
    const { did, look } = looking({
      allows: () => ({ ...ALLOWED, screen: false }),
    });
    const first = why(await look());
    const second = why(await look());
    expect([first, second, did]).toEqual([
      "macOS does not allow Tend Screen Recording on the person's computer, so there is no picture. They allow Tend in System Settings under Privacy & Security.",
      first,
      ["allow", "allow"],
    ]);
  });

  test("the words for an overlay that is off name the section of Settings that turns it on", () => {
    expect(OVERLAY_OFF).toContain(`in Settings, under ${TEND_JOBS.look.name}.`);
  });

  test("a machine with no overlay to look with, and a picture that failed, refuse in their own words", async () => {
    const away = looking({
      on: "off",
      allows: () => "This needs Tend for macOS.",
    });
    const failed = looking({ shot: "The Mac is locked." });
    expect([
      why(await away.look()),
      away.did,
      why(await failed.look()),
    ]).toEqual(["This needs Tend for macOS.", ["allow"], "The Mac is locked."]);
  });
});
