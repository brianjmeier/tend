import { isGuest } from "../guests";
import {
  placeWordsOf,
  whole,
  type Json,
  type RowTone,
} from "../../../../protocol/src/index";
import { type Tend } from "../../tend";
import { durationWords, heldOf, heldWords, type Held } from "../lease";
import { sweepsOf } from "../sweep";

import { settingOf } from "../store";
import { type PoolContext } from "./context";

const SWEEPS = "sweeps";
const SWEPT = "Swept";

export function leaseBoard<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(context: PoolContext<Spec, Connect, Built>) {
  const { id, driver, label, MOST, leasesIn, nameIn, isHome, heldInTree } =
    context;
  const toneOf = (held: Held<Spec, Connect>): RowTone => {
    if (held.kind === "ready") return "ok";
    if (held.kind === "building" && held.waits !== null) return "waits";
    return held.kind === "failed" ? "warn" : "plain";
  };

  const keepPress = (tendy: string, kept: boolean): Json =>
    kept
      ? {
          label: "Stop keeping",
          tool: `${id}.keep`,
          input: { tendy, kept: false },
          open: [],
          glyph: "off",
        }
      : {
          label: "Keep",
          tool: `${id}.keep`,
          input: { tendy, kept: true },
          open: [],
          glyph: "on",
        };

  const published = async (tend: Tend): Promise<Json> => {
    const leases = await leasesIn(tend);
    const most = settingOf(tend, MOST, whole);
    const inTree = heldInTree(tend);
    const items = Object.values(leases)
      .filter((one) => inTree(one.tendy))
      .sort((left, right) => left.tendy.localeCompare(right.tendy))
      .map((one) => {
        const held = heldOf(one, leases, most, tend.world.clock.now());
        const title = isGuest(one.tendy)
          ? "MCP client " + one.tendy.slice(-6)
          : nameIn(tend, one.tendy);
        const specText = driver.describeSpec(one.spec);
        return {
          id: one.tendy,
          title,
          end: one.kept
            ? `${specText}; kept, so it is not stopped when unused`
            : specText,
          word: heldWords(held),
          tone: toneOf(held),
          address:
            held.kind === "ready" ? driver.addressOf(held.connect) : null,
          opens: isGuest(one.tendy) ? null : one.tendy,
          asks: {
            question: `Release ${title}'s ${label.singular}?`,
            says: `It is stopped and removed. ${title} is not told; it asks for a new one when it needs one.`,
          },
          press: {
            label: "Release",
            tool: `${id}.releaseFor`,
            input: { tendy: one.tendy },
            open: [],
            glyph: "trash",
          },
          also:
            held.kind === "ready" || held.kind === "stopped"
              ? keepPress(one.tendy, one.kept)
              : null,
          group: label.group,
          tags: [],
          progress: null,
        };
      });
    const swept = isHome(tend)
      ? sweepsOf(await tend.store.get(SWEEPS)).swept.map((one) => ({
          id: `swept:${one.machine}:${one.id}:${one.at}`,
          title: one.id,
          end: placeWordsOf(one.machine),
          word: `taken down: no lease named it for ${durationWords(one.unnamedFor)}`,
          tone: "plain" as const,
          address: null,
          opens: null,
          asks: null,
          press: null,
          also: null,
          group: SWEPT,
          tags: [],
          progress: null,
        }))
      : [];
    if (items.length === 0 && !isHome(tend))
      return { from: label.group, kind: "not here" };
    return {
      from: label.group,
      groups: [
        { name: label.group, waits: false },
        ...(swept.length === 0 ? [] : [{ name: SWEPT, waits: false }]),
      ],
      items: [...items, ...swept],
    };
  };

  return { published };
}
