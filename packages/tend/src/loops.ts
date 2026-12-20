export type WaitsFor<T> = { readonly waits: T; readonly on: T };

export const loopThrough = <T>(
  edges: readonly WaitsFor<T>[],
  added: WaitsFor<T>,
  key: (one: T) => string,
): readonly T[] | null => {
  const goal = key(added.waits);
  const next = new Map<string, T[]>();
  for (const edge of edges) {
    const ons = next.get(key(edge.waits)) ?? [];
    ons.push(edge.on);
    next.set(key(edge.waits), ons);
  }
  const from = new Map<string, T>([[key(added.on), added.on]]);
  const before = new Map<string, string | null>([[key(added.on), null]]);
  const queue = [key(added.on)];
  for (let at = 0; at < queue.length; at += 1) {
    const here = queue[at]!;
    if (here === goal) {
      const path: T[] = [];
      for (
        let step: string | null = here;
        step !== null;
        step = before.get(step) ?? null
      )
        path.unshift(from.get(step)!);
      return path;
    }
    for (const on of next.get(here) ?? []) {
      if (before.has(key(on))) continue;
      before.set(key(on), here);
      from.set(key(on), on);
      queue.push(key(on));
    }
  }
  return null;
};

export const loopWords = <T>(
  added: WaitsFor<T>,
  path: readonly T[],
  name: (one: T) => string,
): string => {
  if (path.length < 2) return `${name(added.waits)} cannot wait for itself`;
  const [first, ...rest] = path.map(name);
  const chain =
    rest.length === 1
      ? `${first} already waits for ${rest[0]}`
      : `${first} waits for ${rest.slice(0, -1).join(", which waits for ")}, which waits for ${rest.at(-1)}`;
  return `${name(added.waits)} cannot wait for ${name(added.on)}: ${chain}, so that would close a loop`;
};
