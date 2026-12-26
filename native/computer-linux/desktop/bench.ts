import { cpus, loadavg } from "node:os";

import type { Answer, Json } from "tend";

import {
  answerCard,
  arrives,
  g,
  logged,
  look,
  note,
  shell,
  windowOf,
  windowsOf,
  type Arrived,
  type Look,
} from "./tend";

/**
 * How long each tool takes on this desktop, with every effect read from the probe's own log.
 *
 *   bench.ts tools gtk|qt|electron behind|front [rounds]
 *   bench.ts task behind|front [rounds]    the first round starts the driver and the bar
 */

type Span = { readonly what: string; readonly ms: number };
const spans: Span[] = [];

// Every program the toolkit starts or asks goes through the world, so that is where its time is read.
const { processes } = g.world.world;
Object.assign(g.world.world, {
  processes: {
    ...processes,
    run: async (...asked: Parameters<typeof processes.run>) => {
      const since = performance.now();
      const { action } = JSON.parse(
        new TextDecoder().decode(asked[0].stdin),
      ) as { readonly action: string };
      const ran = await processes.run(...asked);
      spans.push({ what: `helper ${action}`, ms: performance.now() - since });
      return ran;
    },
    pipe: async (asked: Parameters<typeof processes.pipe>[0]) => {
      const started = await processes.pipe(asked);
      if (started.kind !== "started") return started;
      const { piped } = started;
      const sent = new Map<number, { what: string; since: number }>();
      let held = "";
      return {
        ...started,
        piped: {
          ...piped,
          input: {
            ...piped.input,
            write: (bytes: Uint8Array) => {
              const said = JSON.parse(new TextDecoder().decode(bytes)) as {
                readonly id?: number;
                readonly method?: string;
                readonly params?: { readonly name?: string };
                readonly ask?: number;
                readonly action?: string;
              };
              const number = said.id ?? said.ask;
              if (number !== undefined)
                sent.set(number, {
                  what:
                    said.ask === undefined
                      ? `driver ${said.params?.name ?? said.method}`
                      : `helper ${said.action}`,
                  since: performance.now(),
                });
              return piped.input.write(bytes);
            },
            close: () => piped.input.close(),
          },
          output: piped.output.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
              transform: (chunk, out) => {
                held += new TextDecoder().decode(chunk);
                const lines = held.split("\n");
                held = lines.pop()!;
                for (const line of lines) {
                  const told = JSON.parse(line) as {
                    readonly id?: number;
                    readonly ask?: number;
                  };
                  const id = told.id ?? told.ask;
                  const asked = id === undefined ? undefined : sent.get(id);
                  if (asked !== undefined)
                    spans.push({
                      what: asked.what,
                      ms: performance.now() - asked.since,
                    });
                }
                out.enqueue(chunk);
              },
            }),
          ),
        },
      };
    },
  },
});

const at = (sorted: readonly number[], share: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
const middle = (all: readonly number[]): string => {
  const sorted = [...all].sort((one, other) => one - other);
  return `lowest ${(sorted[0] ?? 0).toFixed(0).padStart(4)}  median ${at(sorted, 0.5).toFixed(0).padStart(4)}  p90 ${at(sorted, 0.9).toFixed(0).padStart(4)}  slowest ${(sorted.at(-1) ?? 0).toFixed(0).padStart(4)}  n ${String(sorted.length).padStart(3)}  [${all.map((ms) => ms.toFixed(0)).join(" ")}]`;
};
const where = (
  from: number,
  over: number,
  among: readonly Span[] = spans.slice(from),
): string => {
  const sums = new Map<string, { ms: number; n: number }>();
  for (const { what, ms } of among) {
    const was = sums.get(what) ?? { ms: 0, n: 0 };
    sums.set(what, { ms: was.ms + ms, n: was.n + 1 });
  }
  return [...sums]
    .sort(([, one], [, other]) => other.ms - one.ms)
    .slice(0, 7)
    .map(
      ([what, { ms, n }]) =>
        `${what} ${(ms / over).toFixed(0)} ms/${(n / over).toFixed(1)}x`,
    )
    .join(", ");
};

const tendy = g.wear("driver");
const call = async (
  tool: string,
  input: { readonly [key: string]: Json },
): Promise<{ readonly ms: number; readonly answer: Answer }> => {
  const since = performance.now();
  const answer = await tendy.call(`computer.${tool}` as never, input as never);
  return { ms: performance.now() - since, answer };
};

const [kind, ...words] = process.argv.slice(2);
const behindThem = (): Promise<string> =>
  shell(
    "xdotool",
    "search",
    "--name",
    "^Terminal$",
    "windowactivate",
    "--sync",
  );
/** The probe's window, once the person allowed it. */
const allowedWindow = async (probe: string): Promise<number> => {
  const window = await windowOf(tendy, probe);
  await answerCard(tendy, window, "Allow");
  return window;
};

type Is = (one: Arrived) => boolean;
type Action = {
  readonly tool: string;
  readonly input: (
    seen: Look,
    round: number,
  ) => { readonly [key: string]: Json };
  readonly is: ((round: number) => Is) | null;
};

const PLACES: { readonly [probe: string]: readonly [number, number] } = {
  gtk: [540, 370],
  qt: [530, 290],
  electron: [430, 300],
};
const actions = (probe: string): readonly Action[] => {
  const [canvas, rows] = PLACES[probe]!;
  return [
    {
      tool: "click",
      input: (seen) => ({ element: seen.row('"Add"') }),
      is: () => (e) => e.what === "clicked",
    },
    {
      tool: "type",
      input: (seen, round) => ({
        element: seen.row('"Name"'),
        text: `n${round}.`,
      }),
      is: (round) => (e) => String(e.value).includes(`n${round}.`),
    },
    {
      tool: "set",
      input: (seen, round) => ({
        element: seen.row(probe === "electron" ? '"Volume"' : '"Notes"'),
        value: probe === "electron" ? String(round) : `set ${round}`,
      }),
      is: (round) => (e) =>
        String(e.value) ===
        (probe === "electron" ? String(round) : `set ${round}`),
    },
    {
      tool: "menu",
      input: () => ({ path: ["File", "Save Note"] }),
      is: () => (e) => e.what === "menu",
    },
    {
      tool: "key",
      // Taken only in front, by the row of a field that has the cursor. From behind this measures the refusal.
      input: (seen) => ({ element: seen.row('"Name"'), keys: ["b"] }),
      is: () => (e) => e.what === "key",
    },
    {
      tool: "scroll",
      input: (_, round) => ({
        x: 200,
        y: rows,
        direction: round % 2 === 0 ? "up" : "down",
        notches: 3,
      }),
      is: () => (e) => e.what === "scrolled",
    },
    {
      tool: "drag",
      input: () => ({ x: 150, y: canvas, toX: 280, toY: canvas + 10 }),
      is: () => (e) => e.what === "release",
    },
  ];
};

const machine = (): string =>
  `${cpus().length} CPUs, load ${loadavg()[0]!.toFixed(2)}, in a container under virtualisation`;

if (kind === "tools") {
  const [probe = "gtk", how = "behind", rounds = "20"] = words;
  const isFront = how === "front";
  note(`\n${probe}, ${isFront ? "in front" : "behind"}. ${machine()}`);
  const window = await allowedWindow(probe);
  if (isFront) {
    const { answer } = await call("takeOver", { why: "measuring" });
    if (answer.kind === "refused") {
      note(`refused: ${answer.refusal.why}`);
      process.exit(0);
    }
  } else await behindThem();
  const lists: number[] = [];
  const looks: number[] = [];
  const from = spans.length;
  for (let round = 0; round < Number(rounds); round += 1) {
    lists.push((await call("windows", {})).ms);
    looks.push((await call("look", { window })).ms);
  }
  note(`windows  ${middle(lists)}  ok 100%`);
  note(
    `look     ${middle(looks)}  ok 100%  ${where(from, Number(rounds))} (with windows)`,
  );
  for (const { tool, input, is } of actions(probe)) {
    const times: number[] = [];
    let landed = 0;
    let why = "";
    const inside: Span[] = [];
    for (let round = 1; round <= Number(rounds); round += 1) {
      const seen = await look(tendy, window);
      const lines = logged(probe).length;
      const before = spans.length;
      const { ms, answer } = await call(tool, {
        window,
        ...input(seen, round),
      });
      inside.push(...spans.slice(before));
      times.push(ms);
      if (answer.kind === "refused") why = answer.refusal.why.slice(0, 70);
      if (
        answer.kind !== "refused" &&
        (await arrives(probe, lines, is!(round)))
      )
        landed += 1;
      // A tool that is refused every time needs no more tries.
      if (round === 5 && landed === 0) break;
    }
    note(
      `${tool.padEnd(8)} ${middle(times)}  ok ${((100 * landed) / times.length).toFixed(0)}%  ${landed === 0 && why !== "" ? `refused: ${why}` : `${where(0, times.length, inside)}, all of it ${(times.reduce((sum, ms) => sum + ms, 0) / times.length).toFixed(0)}`}`,
    );
  }
}

if (kind === "task") {
  const [how = "front", rounds = "8"] = words;
  const isFront = how === "front";
  note(`\nNine calls, ${isFront ? "in front" : "behind"}. ${machine()}`);
  if (isFront) {
    if (
      (await call("takeOver", { why: "measuring" })).answer.kind === "refused"
    ) {
      note("Taking over is refused here.");
      process.exit(0);
    }
  } else await behindThem();
  const wholes: number[] = [];
  let first = 0;
  let good = 0;
  let from = 0;
  for (let round = 0; round <= Number(rounds); round += 1) {
    if (round === 1) from = spans.length;
    const steps: number[] = [];
    let isGood = true;
    const step = async (
      tool: string,
      input: { readonly [key: string]: Json },
      is: Is | null,
    ): Promise<Answer> => {
      const lines = logged("gtk").length;
      const { ms, answer } = await call(tool, input);
      steps.push(ms);
      if (is !== null && !(await arrives("gtk", lines, is))) isGood = false;
      return answer;
    };
    const seen = async (): Promise<Look> => {
      const since = performance.now();
      const read = await look(tendy, window);
      steps.push(performance.now() - since);
      return read;
    };
    const since = performance.now();
    const listed = await windowsOf(tendy);
    steps.push(performance.now() - since);
    const { window } = listed.find(({ app }) => app === "Probe gtk")!;
    // The person's yes is no part of the task, and only the first round needs it.
    if (round === 0) await answerCard(tendy, window, "Allow");
    let now = await seen();
    await step(
      "click",
      { window, element: now.row('"Add"') },
      (e) => e.what === "clicked",
    );
    await step(
      "type",
      { window, element: now.row('"Name"'), text: `t${round}.` },
      (e) => String(e.value).includes(`t${round}.`),
    );
    await step(
      "set",
      { window, element: now.row('"Notes"'), value: `task ${round}` },
      (e) => e.value === `task ${round}`,
    );
    now = await seen();
    await step(
      "click",
      { window, element: now.row('"Add"') },
      (e) => e.what === "clicked",
    );
    await seen();
    const whole = steps.reduce((sum, ms) => sum + ms, 0);
    if (round === 0) {
      first = whole;
      note(
        `cold ${whole.toFixed(0)} ms: ${steps.map((ms) => ms.toFixed(0)).join(" ")}${isGood ? "" : "  FAILED"}  ${where(0, 1)}`,
      );
    } else {
      wholes.push(whole);
      if (isGood) good += 1;
    }
  }
  note(
    `warm ${middle(wholes)}  ok ${((100 * good) / wholes.length).toFixed(0)}%  ${where(from, wholes.length)}  (cold ${first.toFixed(0)})`,
  );
}
// List, look, fill a field, press, and know the result. A look is made wherever the answer does not already tell.
if (kind === "job") {
  const [probe = "gtk", rounds = "20"] = words;
  note(`\nThe same job, ${probe}, behind. ${machine()}`);
  await answerCard(tendy, await windowOf(tendy, probe), "Allow");
  await behindThem();
  const wholes: number[] = [];
  let calls = 0;
  let looks = 0;
  let known = 0;
  let from = 0;
  for (let round = 0; round <= Number(rounds); round += 1) {
    if (round === 1) from = spans.length;
    const wanted = `j${round}.`;
    const since = performance.now();
    const window = await windowOf(tendy, probe);
    let seen = await look(tendy, window);
    let made = 2;
    let lookedAgain = 0;
    // Whether the end is known: the button's own result, from an answer or a look.
    let isKnown = false;
    for (const [tool, input, shows] of [
      ["type", { element: '"Name"', text: wanted }, wanted],
      ["click", { element: '"Add"' }, new RegExp(`Added \\S*${wanted}`)],
    ] as const) {
      const { answer } = await call(tool, {
        window,
        ...input,
        element: seen.row(input.element),
      });
      made += 1;
      const tells = (words: string): boolean =>
        typeof shows === "string" ? words.includes(shows) : shows.test(words);
      isKnown = tells(JSON.stringify(answer));
      if (isKnown) continue;
      seen = await look(tendy, window);
      made += 1;
      lookedAgain += 1;
      isKnown = tells(seen.text);
    }
    if (round === 0) continue;
    wholes.push(performance.now() - since);
    calls += made;
    looks += lookedAgain;
    if (isKnown) known += 1;
  }
  const over = wholes.length;
  note(
    `job ${probe} ${middle(wholes)}  known ${known} of ${over}  calls ${(calls / over).toFixed(1)}, of them looks after an action ${(looks / over).toFixed(1)}  ${where(from, over)}`,
  );
}
process.exit(0);
