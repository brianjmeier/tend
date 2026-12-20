import {
  getTendy,
  treeBelow,
  type Json,
  type RefusedCall,
  type RosterEntry,
  type Tend,
} from "tend";

const SAFETY = "Safety";

export const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const DAY = 24 * HOUR;

const agoWords = (ms: number): string => {
  if (ms < MINUTE) return "just now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h ago`;
  const days = Math.floor(ms / DAY);
  return days === 1 ? "1 day ago" : `${days} days ago`;
};

const isHome = (tend: Tend): boolean =>
  getTendy(tend.roster(), tend.caller.garden)?.parent === null;

const inTree = (tend: Tend): ((one: RefusedCall) => boolean) => {
  const roster = tend.roster();
  const garden = tend.caller.garden;
  if (isHome(tend)) return () => true;
  const tree = new Set<string>([
    garden,
    ...treeBelow(roster, garden).map((entry) => entry.id),
  ]);
  return (one) => tree.has(one.tendy);
};

const titleOf = (one: RefusedCall, entry: RosterEntry): string => {
  if (one.by.kind === "toolkit") return one.by.toolkit;
  return one.by.kind === "person"
    ? `You, on ${entry.name}'s board`
    : entry.name;
};

export const refusedList = async (tend: Tend): Promise<Json> => {
  const roster = tend.roster();
  const now = tend.world.clock.now();
  const read = tend.refused();
  if (read.kind === "refused") throw new Error(read.why);
  const items = read.refusals.filter(inTree(tend)).flatMap((one, place) => {
    const entry = getTendy(roster, one.tendy);
    if (entry === null) return [];
    return [
      {
        id: `${one.tendy}/${place}`,
        title: titleOf(one, entry),
        end: agoWords(now - Date.parse(one.at)),
        word: one.reason,
        tone: "warn",
        address: one.call,
        opens: one.tendy,
        asks: null,
        press: null,
        group: SAFETY,
        tags: [],
        progress: null,
      },
    ];
  });
  if (items.length === 0 && !isHome(tend))
    return { from: SAFETY, kind: "not here" };
  return { from: SAFETY, groups: [{ name: SAFETY, waits: false }], items };
};
