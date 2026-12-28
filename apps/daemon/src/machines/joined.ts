import type { TendyId } from "../../../../packages/protocol/src/index";

type Placed = { readonly id: TendyId; readonly parent: TendyId | null };

export const joined = <T extends Placed>(
  root: TendyId | null,
  here: readonly T[],
  far: readonly T[],
): readonly T[] => {
  if (root === null) return [];
  let all: readonly T[];
  if (far.length === 0) {
    all = here;
  } else {
    const own = new Set<TendyId>();
    for (let i = 0; i < here.length; i += 1) own.add(here[i]!.id);
    const merged: T[] = [...here];
    for (let i = 0; i < far.length; i += 1) {
      const one = far[i]!;
      if (!own.has(one.id)) merged.push(one);
    }
    all = merged;
  }
  const len = all.length;
  if (len === 0) return [];
  const held = new Set<TendyId>();
  const children = new Map<TendyId, TendyId[]>();
  const queue: TendyId[] = [];
  for (let i = 0; i < len; i += 1) {
    const one = all[i]!;
    if (one.id === root && one.parent === null) {
      if (!held.has(one.id)) {
        held.add(one.id);
        queue.push(one.id);
      }
    } else if (one.parent !== null) {
      let list = children.get(one.parent);
      if (list === undefined) {
        list = [one.id];
        children.set(one.parent, list);
      } else {
        list.push(one.id);
      }
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const kids = children.get(queue[head]!);
    if (kids === undefined) continue;
    for (let j = 0; j < kids.length; j += 1) {
      const id = kids[j]!;
      if (!held.has(id)) {
        held.add(id);
        queue.push(id);
      }
    }
  }
  if (held.size === len) return all;
  const out: T[] = [];
  for (let i = 0; i < len; i += 1) {
    const one = all[i]!;
    if (held.has(one.id)) out.push(one);
  }
  return out;
};
