export type Revision = {
  readonly now: () => number;
  readonly revise: () => void;
};

export const revision = (): Revision => {
  let n = 0;
  return {
    now: () => n,
    revise: () => {
      n += 1;
    },
  };
};

export class RevisedMap<K, V> extends Map<K, V> {
  readonly #revise: () => void;

  constructor(entries: Iterable<readonly [K, V]>, revise: () => void) {
    super();
    for (const [key, value] of entries) super.set(key, value);
    this.#revise = revise;
  }

  override set(key: K, value: V): this {
    super.set(key, value);
    this.#revise();
    return this;
  }

  override delete(key: K): boolean {
    const had = super.delete(key);
    if (had) this.#revise();
    return had;
  }

  override clear(): void {
    const had = this.size > 0;
    super.clear();
    if (had) this.#revise();
  }
}

export class RevisedSet<T> extends Set<T> {
  readonly #revise: () => void;

  constructor(revise: () => void) {
    super();
    this.#revise = revise;
  }

  override add(value: T): this {
    const had = this.has(value);
    super.add(value);
    if (!had) this.#revise();
    return this;
  }

  override delete(value: T): boolean {
    const had = super.delete(value);
    if (had) this.#revise();
    return had;
  }

  override clear(): void {
    const had = this.size > 0;
    super.clear();
    if (had) this.#revise();
  }
}
