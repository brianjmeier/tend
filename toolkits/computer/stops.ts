import {
  decodeWith,
  dict,
  getTendy,
  nowAt,
  tendyAbove,
  text,
  type Tend,
  type TendyId,
  type World,
} from "tend";

export type Heard = readonly {
  readonly tendy: TendyId;
  readonly wroteAt: string;
}[];

export const heardOf = (tend: Tend, tendy: TendyId): Heard => {
  const over: TendyId[] = [];
  let at: TendyId | null = tendy;
  while (at !== null && !over.includes(at)) {
    over.push(at);
    const entry = getTendy(tend.roster(), at);
    at = entry === null ? null : tendyAbove(entry);
  }
  return over.map((one) => ({ tendy: one, wroteAt: tend.lastWrote(one) }));
};

export type Stops = {
  holds(heard: Heard): Promise<"stopped" | "unread" | null>;
  stop(tendy: string, at: string): void;
};

const EVERYONE = "everyone";

export const stopsIn = (world: World, folder: Tend["folder"]): Stops => {
  const path = folder.kind === "folder" ? `${folder.path}/stops.json` : null;
  const stopped = new Map<string, string>();
  let last: Promise<unknown> = (async () => {
    if (path === null || (await world.files.kind(path)).kind === "missing")
      return;
    const read = decodeWith(
      dict(text, text),
      JSON.parse(new TextDecoder().decode(await world.files.read(path))),
    );
    if (read.kind === "refused") throw new Error(read.why);
    for (const [tendy, at] of Object.entries(read.value))
      if (!stopped.has(tendy)) stopped.set(tendy, at);
  })().catch(() => {
    stopped.set(EVERYONE, nowAt(world.clock));
    void Promise.resolve().then(save);
  });
  const save = (): void => {
    last = last
      .then(async () => {
        if (path === null || folder.kind !== "folder") return;
        await world.files.createDirAll(folder.path);
        await world.files.writeAtomic(
          path,
          new TextEncoder().encode(JSON.stringify(Object.fromEntries(stopped))),
        );
      })
      .catch(() => null);
  };
  return {
    holds: async (heard) => {
      await last;
      const all = stopped.get(EVERYONE);
      if (all !== undefined && (heard[0]?.wroteAt ?? "") <= all)
        return "unread";
      let wrote = "";
      for (const { tendy, wroteAt } of heard) {
        const at = stopped.get(tendy);
        if (wroteAt > wrote) wrote = wroteAt;
        if (at === undefined) continue;
        if (wrote <= at) return "stopped";
        if (wroteAt <= at) continue;
        stopped.delete(tendy);
        save();
      }
      return null;
    },
    stop: (tendy, at) => {
      stopped.set(tendy, at);
      save();
    },
  };
};
