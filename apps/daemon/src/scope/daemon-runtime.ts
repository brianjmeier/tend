export type Phase = "programs" | "serve" | "runs";

const TOLD_FIRST: readonly Phase[] = ["programs", "serve"];

const DRAINED_IN_ORDER: readonly Phase[] = ["serve", "programs", "runs"];

const WORDS: Readonly<Record<Phase, string>> = {
  serve: "serving",
  programs: "the programs it started",
  runs: "its background work",
};

export type Stop = () => void | Promise<void>;

export type DaemonScope = {
  child(closeAdmission: (() => void) | null): DaemonScope;
  own(stop: Stop): void;
  close(): Promise<void>;
  readonly accepting: boolean;
  readonly activeChildren: number;
};

type Finalizer = () => Promise<void>;

const called = (finalizer: Finalizer): Promise<void> =>
  new Promise<void>((resolve) => resolve(finalizer()));

class Finalizers {
  private open: Map<object, Finalizer> | null = new Map();

  add(finalizer: Finalizer): () => void {
    if (this.open === null) {
      void called(finalizer).catch(() => undefined);
      throw new Error("The daemon scope is closed.");
    }
    const open = this.open;
    const key = {};
    open.set(key, finalizer);
    return () => {
      open.delete(key);
    };
  }

  async close(): Promise<unknown[]> {
    if (this.open === null) return [];
    const finalizers = [...this.open.values()].reverse();
    this.open = null;
    const outcomes = await Promise.allSettled(finalizers.map(called));
    return outcomes.flatMap((outcome) =>
      outcome.status === "rejected" ? [outcome.reason] : [],
    );
  }
}

type Owner = {
  readonly finalizers: Finalizers;
  readonly begin: Set<() => void>;
};

type Layer = Owner & { closing: boolean };

const scopeFailure = (errors: readonly unknown[]): unknown => {
  const distinct = [...new Set([...errors].reverse())];
  return distinct.length === 1
    ? distinct[0]
    : new AggregateError(distinct, "A daemon scope did not close cleanly.");
};

export class DaemonStartupInterrupted extends Error {
  constructor() {
    super("The daemon's start was interrupted by its stop.");
    this.name = "DaemonStartupInterrupted";
  }
}

export const createDaemonRuntime = () => {
  const layers = new Map<Phase, Layer>(
    DRAINED_IN_ORDER.map((phase) => [
      phase,
      {
        finalizers: new Finalizers(),
        begin: new Set<() => void>(),
        closing: false,
      },
    ]),
  );
  const layerOf = (phase: Phase): Layer => layers.get(phase)!;
  const beginLayer = (phase: Phase): void => {
    const layer = layerOf(phase);
    if (layer.closing) return;
    layer.closing = true;
    for (const begin of layer.begin) begin();
  };
  const drained = new Set<Phase>();
  const drainLayer = async (phase: Phase): Promise<unknown[]> => {
    beginLayer(phase);
    const failures = await layerOf(phase).finalizers.close();
    drained.add(phase);
    return failures;
  };
  let stopping = false;
  let disposed: Promise<void> | null = null;
  let booting: Promise<unknown> | null = null;
  let started = false;

  const checkpoint = (): void => {
    if (stopping) throw new DaemonStartupInterrupted();
  };

  const addOwner = (owner: Owner, stop: Stop): (() => void) => {
    let result: Promise<void> | null = null;
    const begin = (): void => {
      if (result !== null) return;
      try {
        result = Promise.resolve(stop());
      } catch (error) {
        result = Promise.reject(error);
      }
      void result.catch(() => undefined);
      owner.begin.delete(begin);
    };
    owner.finalizers.add(() => {
      begin();
      return result!;
    });
    owner.begin.add(begin);
    return begin;
  };

  const makeScope = (
    parent: Owner,
    closeAdmission: (() => void) | null,
    detached: () => void,
    parentAccepting: () => boolean,
  ): DaemonScope => {
    const state: Owner = { finalizers: new Finalizers(), begin: new Set() };
    const children = new Set<DaemonScope>();
    const drained = Promise.withResolvers<void>();
    void drained.promise.catch(() => undefined);
    let closing: Promise<void> | null = null;
    const close = (): Promise<void> => {
      if (closing !== null) return closing;
      const completion = Promise.withResolvers<void>();
      closing = completion.promise;
      void closing.catch(() => undefined);
      try {
        closeAdmission?.();
      } catch (error) {
        state.finalizers.add(() => Promise.reject(error));
      }
      for (const begin of state.begin) begin();
      parent.begin.delete(begin);
      void state.finalizers
        .close()
        .then((failures) => {
          if (failures.length > 0) throw scopeFailure(failures);
          drained.resolve();
          release();
          detached();
          completion.resolve();
        })
        .catch((error: unknown) => {
          drained.reject(error);
          completion.reject(error);
        });
      return closing;
    };
    const begin = (): void => {
      void close();
    };
    // A child that failed to close stays held by its parent, whose own close then waits for it and carries its failure.
    const release = parent.finalizers.add(() => {
      void close();
      return drained.promise;
    });
    parent.begin.add(begin);
    const admit = (): void => {
      if (closing !== null) throw new Error("The daemon scope is closed.");
      checkpoint();
      if (!parentAccepting()) throw new Error("The daemon scope is closed.");
    };
    const owner: DaemonScope = {
      child: (onClose) => {
        admit();
        const child = makeScope(
          state,
          onClose,
          () => children.delete(child),
          () => owner.accepting,
        );
        children.add(child);
        return child;
      },
      own: (stop) => {
        admit();
        addOwner(state, stop);
      },
      close,
      get activeChildren() {
        return children.size;
      },
      get accepting() {
        return closing === null && !stopping && parentAccepting();
      },
    };
    return owner;
  };

  const dispose = (): Promise<void> => {
    if (disposed !== null) return disposed;
    stopping = true;
    disposed = (async () => {
      const failures: unknown[] = [];
      await (booting?.catch(() => undefined) ?? Promise.resolve());
      for (const phase of DRAINED_IN_ORDER)
        failures.push(...(await drainLayer(phase)));
      if (failures.length > 0)
        throw new AggregateError(failures, "The daemon did not stop cleanly.");
    })();
    for (const phase of TOLD_FIRST) beginLayer(phase);
    return disposed;
  };

  const unsettled = (): readonly string[] => [
    ...(booting !== null && !started ? ["the start"] : []),
    ...DRAINED_IN_ORDER.filter((phase) => !drained.has(phase)).map(
      (phase) => WORDS[phase],
    ),
  ];

  return {
    scope: (phase: Phase): DaemonScope => {
      checkpoint();
      return makeScope(
        layerOf(phase),
        null,
        () => {},
        () => true,
      );
    },
    own: (stop: Stop, phase: Phase): void => {
      const layer = layerOf(phase);
      const begin = addOwner(layer, stop);
      if (layer.closing) begin();
    },
    checkpoint,
    boot: <A>(start: () => Promise<A>): Promise<A> => {
      if (booting !== null)
        throw new Error("The daemon's start has begun already.");
      checkpoint();
      const running = start().then((value) => {
        checkpoint();
        return value;
      });
      booting = running;
      void running
        .finally(() => {
          started = true;
        })
        .catch(() => undefined);
      return running;
    },
    dispose,
    unsettled,
  };
};

export type DaemonRuntime = ReturnType<typeof createDaemonRuntime>;
