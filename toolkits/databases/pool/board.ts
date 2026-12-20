import {
  resourcePools,
  placeWordsOf,
  whole,
  type Json,
  type RowTone,
  type Swept,
  type Tend,
} from "tend";

import {
  durationWords,
  heldOf,
  heldWords,
  needsWords,
  roomLine,
  roomOf,
  type Held,
} from "../lease";
import { readSweeps } from "../sweep";

import {
  SWEEPS,
  SWEPT,
  DATABASES,
  MOST,
  leasesIn,
  settingOf,
  nameIn,
  isHome,
  heldInTree,
} from "./context";

const sweptRow = (one: Swept): Json => ({
  id: `swept:${one.machine}:${one.id}:${one.at}`,
  title: one.id,
  end: placeWordsOf(one.machine),
  word: `taken down: no lease named it for ${durationWords(one.unnamedFor)}`,
  tone: "plain",
  address: null,
  opens: null,
  asks: null,
  press: null,
  also: null,
  group: SWEPT,
  tags: [],
  progress: null,
});

const toneOf = (held: Held): RowTone => {
  if (held.kind === "ready") return "ok";
  if (held.kind === "building" && held.waits !== null) return "waits";
  return held.kind === "failed" ? "warn" : "plain";
};

const addressOf = (held: Held): string | null => {
  if (held.kind !== "ready") return null;
  try {
    return new URL(held.connect.dbUrl).host;
  } catch {
    return null;
  }
};

const KEPT_WORDS = "kept, so it is not stopped when unused";

const keepPress = (tendy: string, kept: boolean): Json =>
  kept
    ? {
        label: "Stop keeping",
        tool: "databases.keep",
        input: { tendy, kept: false },
        open: [],
        glyph: "off",
      }
    : {
        label: "Keep",
        tool: "databases.keep",
        input: { tendy, kept: true },
        open: [],
        glyph: "on",
      };

const releaseAsked = (name: string): Json => ({
  question: `Release ${name}'s database?`,
  says: `It is stopped and removed with all its data, and nothing of it is left. ${name} is not told; it asks for a new one when it needs one.`,
});

export const published = async (tend: Tend): Promise<Json> => {
  const leases = await leasesIn(tend);
  const most = settingOf(tend, MOST, whole);
  const inTree = heldInTree(tend);
  const items = Object.values(leases)
    .filter((one) => inTree(one.tendy))
    .sort((left, right) => left.tendy.localeCompare(right.tendy))
    .map((one) => {
      const now = tend.world.clock.now();
      const held = heldOf(one, leases, most, now);
      const name = resourcePools.isGuest(one.tendy)
        ? "MCP client " + one.tendy.slice(-6)
        : nameIn(tend, one.tendy);
      return {
        id: one.tendy,
        title: name,
        end: one.kept
          ? `${needsWords(one.needs)}; ${KEPT_WORDS}`
          : needsWords(one.needs),
        word: heldWords(held, roomLine(roomOf(leases, one, most, now), now)),
        tone: toneOf(held),
        address: addressOf(held),
        opens: resourcePools.isGuest(one.tendy) ? null : one.tendy,
        asks: releaseAsked(name),
        press: {
          label: "Release",
          tool: "databases.releaseFor",
          input: { tendy: one.tendy },
          open: [],
          glyph: "trash",
        },
        also:
          held.kind === "ready" || held.kind === "stopped"
            ? keepPress(one.tendy, one.kept)
            : null,
        group: DATABASES,
        tags: [],
        progress: null,
      };
    });
  const swept = isHome(tend)
    ? readSweeps(await tend.store.get(SWEEPS)).swept.map(sweptRow)
    : [];
  if (
    items.length === 0 &&
    (!isHome(tend) || (swept.length === 0 && !heldByARole(tend)))
  )
    return { from: DATABASES, kind: "not here" };
  return {
    from: DATABASES,
    groups: [
      { name: DATABASES, waits: false },
      ...(swept.length === 0 ? [] : [{ name: SWEPT, waits: false }]),
    ],
    items: [...items, ...swept],
  };
};

const heldByARole = (tend: Tend): boolean =>
  tend
    .startable()
    .some((one) => one.holds.some((call) => call.startsWith("databases.")));
