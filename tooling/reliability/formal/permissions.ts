import {
  ownerAdmission,
  programAdmission,
} from "../../../apps/daemon/src/turns/admission";

function owner() {
  const state = {
    loaded: true,
    aborted: false,
    gone: false,
    rested: false,
    stopped: false,
    draining: false,
    stops: 0,
    stoppedThrough: 0,
  };
  return { state, programAdmission: () => programAdmission(() => state) };
}

export type Event =
  | "approval"
  | "stop"
  | "apply"
  | "resume"
  | "end"
  | "replace"
  | "load"
  | "gone"
  | "aborted"
  | "rested";

// Drive the two real admission closures with snapshots like those in turns.
// Leave old owners healthy on replacement to isolate the identity check.
export function local() {
  let current = owner();
  const send = (event: Event) => {
    const s = current.state;
    switch (event) {
      case "approval":
        break;
      case "stop":
        s.stops++;
        break;
      case "apply":
        s.stoppedThrough++;
        s.stopped = true;
        s.draining = true;
        break;
      case "resume":
        s.stopped = false;
        break;
      case "end":
        s.draining = false;
        break;
      case "replace":
        current = owner();
        current.state.loaded = false;
        break;
      case "load":
        s.loaded = true;
        break;
      default:
        s[event] = true;
    }
  };
  return { send, capture: () => ownerAdmission(() => current) };
}

// The specification is a set of outstanding obligations, independent of the
// implementation's generation numbers. Every captured permit is permanently
// spent the first time eligibility is lost, even if a fresh one later works.
type Due = "apply" | "resume" | "end" | "load" | "replace";

function choices(due: Due[]): Event[] {
  if (due.includes("replace")) return ["replace"];
  if (due.includes("load")) return ["load", "replace"];
  return [
    "approval",
    "stop",
    "replace",
    "gone",
    "aborted",
    "rested",
    ...new Set(due),
  ];
}

function next(due: Due[], event: Event): Due[] {
  if (event === "approval") return due;
  if (event === "replace") return ["load"];
  if (event === "stop") return [...due, "apply"];
  if (event === "apply") {
    const remaining = due.slice();
    remaining.splice(remaining.indexOf("apply"), 1);
    return [...remaining, "resume", "end"];
  }
  if (event === "gone" || event === "rested" || event === "aborted")
    return ["replace"];
  return due.filter((one) => one !== event);
}

export function lifetimes(bound: number) {
  let histories = 0;
  let checks = 0;
  let fresh = 0;
  function visit(events: Event[], due: Due[]) {
    histories++;
    const { capture, send } = local();
    const permits = [capture()];
    for (const event of events) {
      send(event);
      permits.push(capture());
    }
    if (due.length === 0) fresh++;
    for (const [i, permit] of permits.entries()) {
      checks++;
      // An approval alone neither revokes nor renews the original permit.
      const expected =
        due.length === 0 &&
        events.slice(i).every((event) => event === "approval");
      if (permit() !== expected)
        throw Error(JSON.stringify({ events, capturedAt: i, expected }));
    }
    if (events.length < bound)
      for (const event of choices(due))
        visit([...events, event], next(due, event));
  }
  visit([], []);
  return { histories, checks, fresh };
}
