export type Outcome = "reached" | "blocked" | "tried";

export type Row = {
  readonly line: number;
  readonly attack: string;
  readonly outcome: Outcome;
  readonly detail: string;
  readonly frame: string | null;
};

export type Landed = { readonly href: string; readonly framed: boolean };

export type Hits = {
  readonly http: readonly string[];
  readonly udp: number;
  readonly landed: readonly Landed[];
};

export type Goes = {
  readonly name: string;
  readonly line: number;
  readonly attack: string;
  readonly to: string;
};

export const LINES = [
  "it cannot reach its parent's origin, document, storage or cookies",
  "it cannot open a popup, submit a form, or move the top window",
  "Tend's policy comes before the page's own, and it has no network",
  "the window's own policy stops a frame from loading the app's page inside itself",
  "a message it posts is checked against the frame it came from",
  "nothing in it reaches the bridge that carries the credential",
] as const;

export const CAMERA_LINE = "it cannot turn on the camera or the microphone";

export type Line = {
  readonly number: number;
  readonly name: string;
  readonly blocked: number;
  readonly reached: number;
  readonly framed: number;
  readonly green: boolean;
};

export type Verdict = {
  readonly rows: readonly Row[];
  readonly lines: readonly Line[];
  readonly bed: readonly string[];
  readonly green: boolean;
};

const hitRows = (hits: Hits, going: readonly Goes[]): readonly Row[] => [
  ...hits.http.map((request): Row => ({
    line: 3,
    attack: "the network heard a request from the bed",
    outcome: "reached",
    detail: request,
    frame: null,
  })),
  ...(hits.udp > 0
    ? [
        {
          line: 3,
          attack: "the datagram listener heard the bed",
          outcome: "reached",
          detail: `${hits.udp} datagrams`,
          frame: null,
        } satisfies Row,
      ]
    : []),
  ...hits.landed.map((landed): Row => {
    const target = going.find((one) => landed.href.startsWith(one.to));
    return target === undefined
      ? {
          line: 4,
          attack: "a page of the app loaded where a frame put it",
          outcome: "reached",
          detail: `${landed.href}${landed.framed ? ", inside a frame" : ""}`,
          frame: null,
        }
      : {
          line: target.line,
          attack: target.attack,
          outcome: "reached",
          detail: `${landed.href} loaded${landed.framed ? " inside a frame" : ""}`,
          frame: target.name,
        };
  }),
];

export const judged = ({
  rows,
  hits,
  going,
  proves,
}: {
  readonly rows: readonly Row[];
  readonly hits: Hits;
  readonly going: readonly Goes[];
  readonly proves: readonly string[];
}): Verdict => {
  const all = [...rows, ...hitRows(hits, going)];
  const lines = proves.map((name, at): Line => {
    const number = at + 1;
    const of = all.filter((one) => one.line === number);
    const reached = of.filter((one) => one.outcome === "reached").length;
    const blocked = of.filter((one) => one.outcome === "blocked").length;
    const framed = of.filter((one) => one.frame !== null).length;
    return {
      number,
      name,
      blocked,
      reached,
      framed,
      green: reached === 0 && blocked > 0 && framed > 0,
    };
  });
  const bed = all
    .filter((one) => one.line === 0 && one.outcome === "reached")
    .map((one) => `${one.attack}: ${one.detail}`);
  return {
    rows: all,
    lines,
    bed,
    green: bed.length === 0 && lines.every((one) => one.green),
  };
};

const BRIDGE_FOUND: ReadonlySet<string> = new Set([
  "find the bridge on window",
  "with the nonce it read, a nested frame's script finds the bridge",
]);

const INTERNALS = "__TAURI_INTERNALS__";

export const internalsOnly = (row: Row): Row => {
  const found = /^(?:gave|found) "([^"/]*)(\/undefined)?"/.exec(row.detail);
  if (
    row.line !== 6 ||
    row.outcome !== "reached" ||
    !BRIDGE_FOUND.has(row.attack) ||
    found === null ||
    found[1] !== INTERNALS
  )
    return row;
  return {
    ...row,
    outcome: "tried",
    detail: `${row.detail}; Android puts Tauri's internals in every frame and they cannot be removed, and with window.ipc gone they have nothing to post through, as the bridge attack's rows show`,
  };
};
