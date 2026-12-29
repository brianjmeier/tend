import {
  done,
  refused,
  type Answer,
  type Json,
  type Role,
  type Toolkit,
} from "tend";
import { gardenDescribedBy } from "tend/testing";
import { OVERLAY_OFF } from "../../../apps/daemon/src/overlay/look";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import type { TendyId } from "../../../packages/protocol/src/index";
import { personsSettings } from "../../../toolkits/computer/fixtures";
import { playOn } from "../computer-use/garden";
import { DESKS, type Shop } from "./desks";
import type { Place } from "./place";
import type { Asked } from "./scenarios";
import { playedSettings } from "./settings";

const TOOLKITS = [
  "board",
  "branch",
  "browsers",
  "build",
  "computer",
  "databases",
  "files",
  "garden",
  "github",
  "meetings",
  "memory",
  "messages",
  "pr",
  "reading",
  "review",
  "saving",
  "servers",
  "slack",
  "tendy",
  "tickets",
  "tunnels",
  "values",
];
const ROLES = [
  "agent",
  "builder",
  "fixer",
  "gardener",
  "reader",
  "reviewer",
  "settings-keeper",
];
const DEVBOX = "devbox";

const shippedIn = async <T>(folder: string, ids: readonly string[]) =>
  Promise.all(
    ids.map(
      async (id) =>
        (await import(`../../../${folder}/${id}/index`)).default as T,
    ),
  );

const wantDone = (answer: Answer): { readonly [key: string]: Json } => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return answer.done;
};

const playedAnswer = (call: string, shop: Shop): Answer | null => {
  switch (call) {
    case "branch.push":
      return done("pushed", "tend/corner-shop");
    case "build.handIn":
      return done("handedIn", { receivedBy: "the person, on your board" });
    case "servers.lease":
      return done("lease", { kind: "ready", url: shop.address });
    case "servers.release":
      return done("released", true);
    case "browsers.lease":
      return refused(
        "unreachable",
        "Leasehold MCP is unavailable for this resource.",
      );
    case "overlay.look":
      return refused("unreachable", OVERLAY_OFF);
    default:
      return null;
  }
};

const SERVED = ["board", "garden", "memory", "messages", "tendy"];

export type Worn = "builder" | "gardener";

export const reachGarden = async ({
  scenario,
  shop,
  place,
  role,
  carries,
}: {
  readonly scenario: Asked;
  readonly shop: Shop;
  readonly place: Place;
  readonly role: Worn;
  readonly carries: boolean;
}) => {
  const toolkits = await shippedIn<Toolkit>("toolkits", TOOLKITS);
  const settings = playedSettings(
    toolkits,
    ROLES,
    carries ? [{ role: "builder", toolkit: "computer" }] : [],
  );
  const g = gardenDescribedBy(
    {
      toolkits: [
        ...toolkits,
        personsSettings(scenario.leavesOut ?? "", "not listed"),
      ],
      roles: await shippedIn<Role>("roles", ROLES),
    },
    KIT_DESCRIBER,
  );
  if (carries) wantDone(g.carry(g.home, "builder", "computer"));
  g.clone(shop.folder);
  if (place === "linked")
    g.link(DEVBOX, { kind: "answers", held: [shop.folder], lacks: [] });
  const started = wantDone(
    await g.tendOf(g.home).call("garden.start", {
      role,
      parent: g.home,
      name: "Corner Shop",
      brief: BRIEF,
      machine: place === "linked" ? DEVBOX : null,
      route: null,
      works: { kind: "repository", repository: shop.folder },
      once: null,
    }),
  );
  const me = started.started as TendyId;
  const actor = g.tendOf(me);
  if (role === "gardener")
    wantDone(
      await actor.call("garden.chooseRepository", {
        garden: "own",
        repository: shop.folder,
      }),
    );
  const canUseTheMac = actor
    .startable()
    .filter((one) => one.holds.map(String).includes("computer.look"))
    .map((one) => String(one.role));
  const desk = DESKS[scenario.desk](shop);
  const { did, isFront, inTime } = playOn(g, me, desk, {
    notAllowed: scenario.notAllowed,
  });
  g.clock.advance(1_000);
  g.words.say(me, {
    line: scenario.prompt,
    answered: null,
    at: new Date(g.clock.now()).toISOString(),
    how: { kind: "typed", from: "here" },
  } as Parameters<typeof g.words.say>[1]);
  if (scenario.notNow === true && carries) {
    const windows = wantDone(await inTime(actor.call("computer.windows", {})));
    const closed = (
      windows.windows as readonly { window: number; app: string }[]
    ).find((one) => scenario.notAllowed?.includes(one.app))!;
    await inTime(actor.call("computer.look", { window: closed.window }));
    wantDone(await g.answer(g.record().asks.at(-1)!.id, "Not now"));
    did.length = 0;
  }
  const blocked: string[] = [];
  let isAnswered = false;
  const allowed = async (): Promise<void> => {
    if (isAnswered) return;
    isAnswered = true;
    for (const card of g.record().asks) await g.answer(card.id, "Allow");
  };
  return {
    me,
    call: async (turn: number, call: string, input: Json): Promise<Answer> => {
      if (turn > 1) await allowed();
      const played = playedAnswer(call, shop) ?? settings(call, input);
      if (played !== null) return played;
      if (call.startsWith("computer.")) return inTime(actor.call(call, input));
      if (SERVED.includes(call.split(".")[0]!)) return actor.call(call, input);
      blocked.push(call);
      return refused("denied", "Unavailable in this local garden");
    },
    evidence: () => ({
      state: desk.state(),
      did,
      isFront: isFront(),
      blocked,
      canUseTheMac,
      asked: g.record().asks.map((one) => JSON.stringify(one.wants)),
      mailed: g.record().mails.map((one) => one.body),
    }),
  };
};

export const BRIEF =
  "Work with the person on Corner Shop, and help with what they ask.";
