import { describe, expect, test } from "bun:test";

import {
  MCP_PROXY_RESULT,
  PERSON,
  TEND_HAND,
  SETTINGS_TOPICS,
  TendyId,
  type Answer,
  type Hand,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { Allowed } from "../../../../packages/protocol/src/overlay";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { HomeSees, Shot } from "./index";
import {
  appUnseen,
  HOME_ALONE_LOOKS,
  inFrontWords,
  LISTS_CHANGED,
  LISTS_UNREAD,
  LOOKED,
  lookingOn,
  NOTHING_SEEN,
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

const NOTES = { bundle: "com.example.notes", team: "HARBOUR" };
const SAFARI = {
  bundle: "com.apple.Safari",
  team: "apple",
  developer: "Apple",
  store: false,
  replaced: false,
  name: "Safari",
  tend: false,
  left: false,
  service: false,
};
const SEES: HomeSees = { allowed: [NOTES], exclude: ["Vault"] };
const PICTURE: Shot = { jpeg: "/9j/AA==", of: [NOTES], front: null };

type Chosen = {
  readonly on?: Json | null;
  readonly shown?: boolean;
  readonly sees?: HomeSees | null;
  readonly stopped?: Answer | null;
};

const STOPPED = refused("denied", "The person pressed Stop on you.");

const looking = (
  given: Chosen & {
    readonly meanwhile?: Chosen;
    readonly allows?: Allowed | string;
    readonly shot?: Shot | string;
    readonly app?: Json;
  } = {},
) => {
  const {
    allows = ALLOWED,
    shot = PICTURE,
    meanwhile = {},
    app = SAFARI,
  } = given;
  let chosen = {
    on: "on" as Json | null,
    shown: true,
    sees: SEES as HomeSees | null,
    stopped: null as Answer | null,
    ...given,
  };
  const did: string[] = [];
  const read = <T>(answer: T | string) =>
    typeof answer === "string"
      ? ({ kind: "refused", error: "invalid", why: answer } as const)
      : ({ kind: "read", answer } as const);
  const look = lookingOn({
    root: () => HOME,
    on: () => chosen.on,
    shown: () => chosen.shown,
    sees: () => chosen.sees,
    stopped: async () => chosen.stopped,
    ask: async (home, asked) => {
      did.push(`card for ${(asked as typeof SAFARI).name} from ${home}`);
      return refused("denied", "A card asks them now.");
    },
    overlay: {
      allow: async (senses) => {
        did.push(`allow ${senses.join(" ")}`.trim());
        return read(allows);
      },
      app: async (name, exclude) => {
        did.push(`find ${name} without ${exclude.join()}`);
        return read(app);
      },
      shot: async (sees) => {
        did.push(`shot of ${sees.allowed.map((one) => one.bundle).join()}`);
        chosen = { ...chosen, ...meanwhile };
        return read(shot);
      },
    },
  });
  return {
    did,
    look: (by: Hand = tendy(HOME), name: string | null = null) =>
      look({ app: name }, by, never()),
  };
};

const why = (answer: Answer): string | null =>
  answer.kind === "refused" ? answer.refusal.why : null;

describe("Home's Tendy looking at the person's screen", () => {
  test("gets one fresh picture of the allowed windows, under words that say it is the screen's", async () => {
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
    expect(did).toEqual(["allow", "shot of com.example.notes"]);
    expect(LOOKED).toContain("not the person's");
  });

  test("without a named app no card comes up: the front app that is not allowed comes by name, in one sentence that says how to ask", async () => {
    const beside = looking({ shot: { ...PICTURE, front: "Safari" } });
    const alone = looking({ shot: { jpeg: null, of: [], front: "Safari" } });
    const nothing = looking({ shot: { jpeg: null, of: [], front: null } });
    expect(JSON.stringify(await beside.look())).toContain(
      JSON.stringify(inFrontWords("Safari")).slice(1, -1),
    );
    expect([why(await alone.look()), why(await nothing.look())]).toEqual([
      `${NOTHING_SEEN} ${inFrontWords("Safari")}`,
      NOTHING_SEEN,
    ]);
    for (const one of [beside, alone, nothing])
      expect(one.did.some((what) => what.startsWith("card"))).toBe(false);
  });

  test("a named app that is not allowed raises its card and takes no picture; an allowed one is looked at", async () => {
    const asks = looking();
    expect(why(await asks.look(tendy(HOME), "Safari"))).toBe(
      "A card asks them now.",
    );
    expect(asks.did).toEqual([
      "allow",
      "find Safari without Vault",
      `card for Safari from ${HOME}`,
    ]);
    const has = looking({ app: { ...SAFARI, ...NOTES, name: "Notes" } });
    expect((await has.look(tendy(HOME), "Notes")).kind).toBe("done");
    expect(has.did.at(-1)).toBe("shot of com.example.notes");
  });

  test("an app that is left out, Tend itself, or on no Mac is not asked for", async () => {
    for (const app of [
      { ...SAFARI, left: true },
      { ...SAFARI, tend: true },
      { ...SAFARI, service: true },
      "No app of that name is installed.",
    ]) {
      const one = looking({ app });
      expect(why(await one.look(tendy(HOME), "Safari"))).toBe(
        appUnseen("Safari"),
      );
      expect(one.did).toHaveLength(2);
    }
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

  test("with the overlay off, Tend closed or hidden, or a list that does not read, nothing is taken", async () => {
    for (const [chosen, words] of [
      [{ on: "off" }, OVERLAY_OFF],
      [{ shown: false }, OVERLAY_AWAY],
      [{ sees: null }, LISTS_UNREAD],
    ] as const) {
      const one = looking(chosen);
      expect([why(await one.look()), one.did]).toEqual([words, ["allow"]]);
    }
  });

  test("a picture is judged again by whose windows are in it, and dropped when anything changed while it was taken", async () => {
    for (const [meanwhile, words] of [
      [{ on: "off" }, OVERLAY_OFF],
      [{ shown: false }, OVERLAY_AWAY],
      [{ sees: null }, LISTS_UNREAD],
      [{ sees: { ...SEES, exclude: ["Vault", "Notes"] } }, LISTS_CHANGED],
      [{ sees: { ...SEES, allowed: [] } }, LISTS_CHANGED],
    ] as const)
      expect(why(await looking({ meanwhile }).look())).toBe(words);
    const other = looking({
      shot: { ...PICTURE, of: [NOTES, { ...NOTES, team: "OTHERS" }] },
    });
    expect(why(await other.look())).toBe(LISTS_CHANGED);
  });

  test("while the person's Stop holds Home no picture is taken and no card comes up, and one taken as they pressed it is dropped", async () => {
    for (const name of [null, "Safari"]) {
      const one = looking({ stopped: STOPPED });
      expect([await one.look(tendy(HOME), name), one.did]).toEqual([
        STOPPED,
        ["allow"],
      ]);
    }
    const late = looking({ meanwhile: { stopped: STOPPED } });
    expect(await late.look()).toEqual(STOPPED);
  });

  test("a permission that is missing is named each time, and Home's look never makes macOS ask for it", async () => {
    const { did, look } = looking({
      allows: { ...ALLOWED, screen: false, accessibility: false },
    });
    const first = why(await look());
    const second = why(await look());
    expect([first, second, did]).toEqual([
      "macOS does not allow Tend Screen Recording, Accessibility on the person's computer, so there is no picture. They allow Tend in System Settings under Privacy & Security.",
      first,
      ["allow", "allow"],
    ]);
  });

  test("the words for an overlay that is off name the section of Settings that turns it on", () => {
    expect(OVERLAY_OFF).toContain(
      `in Settings, under ${SETTINGS_TOPICS.look}.`,
    );
  });

  test("a machine with no overlay to look with, and a picture that failed, refuse in their own words", async () => {
    const away = looking({ allows: "This needs Tend for macOS." });
    const failed = looking({ shot: "The Mac is locked." });
    expect([
      why(await away.look()),
      away.did,
      why(await failed.look()),
    ]).toEqual(["This needs Tend for macOS.", ["allow"], "The Mac is locked."]);
  });
});
