// One serial program with no mid-turn delivery or output. A prompt remains
// unanswered until its turn ends. Stop closes the turn for the person at
// once, but the program is unavailable until it acknowledges the end.
const inputs = [
  "say",
  "mail",
  "stop",
  "resume",
  "say+stop",
  "resume+stop",
  "end",
] as const;
export type Input = (typeof inputs)[number];
type Message = `say-${number}` | `mail-${number}`;
type Turn = Message | "idle" | "draining";
type State = {
  turn: Turn;
  paused: boolean;
  waiting: Message[];
  prompted: { text: Message; waiting: number }[];
  edges: ("opened" | "ended" | "stopped")[];
  permits: boolean[];
  stops: number;
};

export const initial = (): State => ({
  turn: "idle",
  paused: false,
  waiting: [],
  prompted: [],
  edges: [],
  permits: [true],
  stops: 0,
});

const personal = (message: Message) => message.startsWith("say-");

export const step = (state: State, input: Input, at: number) => {
  const replies: unknown[] = [];
  switch (input) {
    case "say":
    case "mail":
      if (input === "say") state.paused = false;
      replies.push(
        state.paused
          ? { kind: "held", why: "stopped" }
          : state.turn === "draining"
            ? { kind: "held", why: "stopping" }
            : state.turn === "idle" && !state.waiting.length
              ? { kind: "started" }
              : { kind: "queued" },
      );
      state.waiting.push(`${input}-${at}`);
      break;
    case "resume+stop": // Stop wins before the waiting mail can leave.
    case "say+stop":
    case "stop": {
      // A concurrent send waits without reaching the program.
      if (input === "say+stop") {
        state.waiting.push(`say-${at}`);
        replies.push({ kind: "queued" });
      }
      const withdrawn = state.waiting.filter(personal);
      if (state.turn !== "idle" && state.turn !== "draining") {
        if (personal(state.turn)) withdrawn.unshift(state.turn);
        state.turn = "draining";
        state.edges.push("stopped");
      }
      replies.push({
        withdrawn: withdrawn.map((words) => ({ words, files: [] })),
      });
      state.waiting = state.waiting.filter((message) => !personal(message));
      state.paused = true;
      state.stops++;
      state.permits.fill(false);
      state.permits.push(false); // Captured while Stop is pending.
      break;
    }
    case "resume":
      state.paused = false;
      break;
    case "end":
      if (state.turn === "idle") throw Error("No turn to end");
      if (state.turn !== "draining") state.edges.push("ended");
      state.turn = "idle";
      break;
  }
  if (!state.paused && state.turn === "idle" && state.waiting.length) {
    state.turn = state.waiting.shift()!;
    state.prompted.push({
      text: state.turn,
      waiting: state.waiting.filter(personal).length,
    });
    state.edges.push("opened");
  }
  state.permits.push(!state.paused && state.turn !== "draining");
  return replies;
};

// Ignore identities and output history for counting only. Never merge paths
// in the search: the implementation could remember more than the model.
const shape = (state: State) =>
  JSON.stringify([
    state.paused,
    state.turn === "idle" || state.turn === "draining"
      ? state.turn
      : personal(state.turn),
    state.waiting.map(personal),
  ]);

export const enabled = (state: State) =>
  inputs.filter((input) => {
    if (input === "end") return state.turn !== "idle";
    if (input === "resume+stop")
      return state.paused && state.turn === "idle" && state.waiting.length > 0;
    return true;
  });

// Every trace that starts with `opening`, up to `bound` inputs, depth first.
export const explore = (opening: readonly Input[], bound: number) => {
  const traces: (readonly Input[])[] = [];
  const shapes = new Set<string>();
  const transitions = new Set<string>();
  const visit = (trace: readonly Input[]) => {
    const state = initial();
    trace.forEach((input, index) => step(state, input, index + 1));
    const here = shape(state);
    traces.push(trace);
    shapes.add(here);
    if (trace.length === bound) return;
    for (const input of enabled(state)) {
      transitions.add(`${here} ${input}`);
      visit([...trace, input]);
    }
  };
  visit(opening);
  return { traces, shapes, transitions };
};
