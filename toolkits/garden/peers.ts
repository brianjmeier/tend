import {
  actsFor,
  doneAll,
  inReach,
  refused,
  tendyAbove,
  workWords,
  type Answer,
  type Json,
  type RosterEntry,
  type Tend,
} from "tend";

const OPENING_CHARS = 160;
const PAGE_BYTES = 16 * 1024;

const encoder = new TextEncoder();

const openingOf = (words: string): string => {
  const chars = [...words];
  return chars.length <= OPENING_CHARS
    ? words
    : `${chars
        .slice(0, OPENING_CHARS - 1)
        .join("")
        .trimEnd()}…`;
};

const resultIn = (entry: RosterEntry, whole: boolean): Json =>
  entry.result === null || whole
    ? entry.result
    : { ...entry.result, words: openingOf(entry.result.words) };

export const peersFrom = (tend: Tend, from: string | undefined): Answer => {
  const whole = tend.madeBy.kind !== "caller" || tend.caller.kind !== "tendy";
  const seen = inReach(tend.roster(), {
    kind: "tendy",
    tendy: actsFor(tend.caller),
  });
  const start =
    from === undefined ? 0 : seen.findIndex((entry) => entry.id === from);
  if (start === -1)
    return refused(
      "invalid",
      `${from} is not among the Tendies you see now: call garden.peers without from to start again.`,
    );
  const shared = tend.sharedAsks();
  const peers: Json[] = [];
  let bytes = 0;
  for (const entry of seen.slice(start)) {
    const maps = shared.filter((one) => one.from === entry.id);
    const peer: Json = {
      ...(maps.length === 0 ? {} : { maps }),
      id: entry.id,
      name: entry.name,
      role: entry.role,
      parent: tendyAbove(entry),
      state: entry.state as Json,
      status: workWords(entry.state),
      result: resultIn(entry, whole),
    };
    bytes += encoder.encode(JSON.stringify(peer)).length;
    if (!whole && peers.length > 0 && bytes > PAGE_BYTES)
      return doneAll({ peers, next: entry.id });
    peers.push(peer);
  }
  return doneAll({ peers, next: null });
};
