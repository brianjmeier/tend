const cuts = [
  ["submitted", "none"],
  ["preparing", "none"],
  ["receipt", "busy"],
  ["receipt", "early"],
  ["receipt", "late"],
  ["opening", "early"],
  ["opening", "late"],
  ["reply", "early"],
  ["reply", "late"],
  ["reply", "processed"],
] as const;

const requests = ["person", "daemon", "resume"] as const;
type Request = (typeof requests)[number];
function* bursts(prefix: Request[] = []): Generator<Request[]> {
  if (prefix.includes("person")) yield prefix;
  if (prefix.length === 3) return;
  for (const next of requests)
    if (prefix.length || next !== "resume") yield* bursts([...prefix, next]);
}

export function* handoffs() {
  for (const [at, start] of cuts)
    for (const sender of ["person", "mail"] as const)
      for (const burst of bursts()) yield { at, start, sender, burst };
}

export type Handoff = {
  at: (typeof cuts)[number][0];
  start: (typeof cuts)[number][1];
  sender: "person" | "mail";
  burst: Request[];
};

export const handoffExpected = ({ at, start, sender, burst }: Handoff) => {
  const entered = start !== "none";
  const accepted = entered && start !== "busy";
  const attempted = Number(entered);
  const personal = sender === "person";
  const paused = burst.lastIndexOf("person") > burst.lastIndexOf("resume");
  const retry = !personal && !accepted;
  const retried = retry && !paused;
  const draft =
    personal && (!accepted || (at === "reply" && burst[0] === "person"));
  const stopped = ["opened", "stopped"] as const;
  const opened = ["opened"] as const;
  const ended = ["opened", "ended"] as const;
  return {
    paused,
    accepted,
    retry,
    returnAt: draft ? burst.indexOf("person") : -1,
    prepared: Number(at !== "submitted") + Number(retried),
    attempts: attempted + Number(retried),
    totalAttempts: attempted + Number(retry),
    edges: accepted ? stopped : retried ? opened : [],
    finalEdges: accepted ? stopped : retry ? ended : [],
  };
};
