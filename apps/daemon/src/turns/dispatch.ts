type Dispatch = {
  readonly rested: boolean;
  readonly compacting: boolean;
  readonly active: boolean;
  readonly draining: boolean;
  readonly retiring: boolean;
  readonly switching: { readonly begun: boolean } | null;
  readonly stopped: boolean;
  readonly gone: boolean;
  readonly forking: () => boolean;
  readonly signedOut: () => boolean;
  readonly armed: boolean;
};

export function dispatchAction(
  state: Dispatch,
): "wait" | "retire" | "switch" | "compact" | "queue" {
  if (state.rested || state.compacting || state.active || state.draining)
    return "wait";
  if (state.switching?.begun) return "wait";
  if (state.retiring) return "retire";
  if (state.switching !== null) return "switch";
  if (state.stopped || state.gone || state.forking() || state.signedOut())
    return "wait";
  return state.armed ? "compact" : "queue";
}

export function nextQueued<T>(
  waiting: readonly T[],
  due: (item: T) => boolean,
  person: (item: T) => boolean,
) {
  const queue = waiting.filter(due);
  // Publish the filtered queue before pacing can look back at the conversation.
  const at = (paced: (item: T) => boolean): number => {
    if (queue.length === 0) return -1;
    if (person(queue[0]!)) return 0;
    if (!paced(queue[0]!)) return 0;
    const fromPerson = queue.findIndex(person);
    if (fromPerson !== -1) return fromPerson;
    return queue.findIndex((item, index) => index > 0 && !paced(item));
  };
  return { queue, at };
}
