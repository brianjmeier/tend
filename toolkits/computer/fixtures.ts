import type { Json } from "tend";
import type { Garden } from "tend/testing";
import { eachLine, saidIn } from "./driver";
import type { Keyboard } from "./mac";

type FakeProcesses = Garden["world"]["processes"];
type PipedProgram = Awaited<ReturnType<FakeProcesses["piped"]>>;

const bytes = (text: string) => new TextEncoder().encode(text);

export type Asked = {
  readonly id: number;
  readonly tool: string;
  readonly input: { readonly [key: string]: Json };
};
type Result = { readonly [key: string]: Json };
export type Answers = (asked: Asked) => Result | "never";

type Takes =
  "integer" | "number" | "string" | "boolean" | "array" | readonly string[];
type Tool = {
  readonly needs: readonly string[];
  readonly takes: { readonly [argument: string]: Takes };
};

const WINDOW = { pid: "integer", window_id: "integer" } as const;
const PLACE = { element_token: "string", x: "number", y: "number" } as const;
const MODE = { delivery_mode: ["background", "foreground"] } as const;
const WAIT = { post_action_wait: ["default", "none"] } as const;

/** What the driver Tend ships takes, of what Tend sends. driver-real.test.ts holds it to the real one. */
export const TOOLS: { readonly [tool: string]: Tool } = {
  list_windows: { needs: [], takes: { pid: "integer" } },
  list_apps: { needs: [], takes: {} },
  bring_to_front: { needs: ["pid"], takes: { ...WINDOW } },
  launch_app: { needs: [], takes: { name: "string" } },
  check_permissions: { needs: [], takes: {} },
  get_window_state: {
    needs: ["pid", "window_id"],
    takes: {
      ...WINDOW,
      query: "string",
      screenshot_format: ["png", "jpeg"],
      screenshot_quality: "integer",
      max_image_dimension: "integer",
      tree_format: ["markdown", "elements", "both"],
    },
  },
  click: {
    needs: [],
    takes: {
      ...WINDOW,
      ...PLACE,
      ...MODE,
      ...WAIT,
      button: ["left", "right", "middle"],
      count: "integer",
    },
  },
  type_text: {
    needs: ["text"],
    takes: {
      ...WINDOW,
      ...PLACE,
      ...MODE,
      ...WAIT,
      text: "string",
      literal: "boolean",
    },
  },
  press_key: {
    needs: ["key"],
    takes: { ...WINDOW, ...PLACE, ...MODE, ...WAIT, key: "string" },
  },
  hotkey: {
    needs: ["keys"],
    takes: { ...WINDOW, ...PLACE, ...MODE, ...WAIT, keys: "array" },
  },
  set_value: {
    needs: ["value"],
    takes: { ...WINDOW, ...WAIT, element_token: "string", value: "string" },
  },
  invoke_menu: {
    needs: ["pid", "window_id", "path"],
    takes: { ...WINDOW, ...MODE, path: "array" },
  },
  scroll: {
    needs: ["direction"],
    takes: {
      ...WINDOW,
      ...PLACE,
      ...MODE,
      ...WAIT,
      direction: ["up", "down", "left", "right"],
      amount: "integer",
    },
  },
  drag: {
    needs: ["from_x", "from_y", "to_x", "to_y"],
    takes: {
      ...WINDOW,
      ...MODE,
      ...WAIT,
      from_x: "number",
      from_y: "number",
      to_x: "number",
      to_y: "number",
    },
  },
};

const fits = (value: Json, takes: Takes): boolean => {
  if (typeof takes !== "string") return takes.includes(value as string);
  if (takes === "integer") return Number.isInteger(value);
  return takes === "array" ? Array.isArray(value) : typeof value === takes;
};

/** Why the driver would refuse a call before it does anything, or null. */
export const misfit = ({ tool, input }: Omit<Asked, "id">): string | null => {
  const known = TOOLS[tool];
  if (known === undefined)
    return `Permission denied: tool '${tool}' has no reviewed risk classification`;
  const missing = known.needs.find((name) => input[name] === undefined);
  if (missing !== undefined)
    return `Missing required ${known.takes[missing]} field: ${missing}`;
  const takes: Tool["takes"] = { ...known.takes, session: "string" };
  for (const [name, value] of Object.entries(input)) {
    if (takes[name] === undefined) return `${tool}: unknown argument ${name}`;
    if (!fits(value, takes[name])) return `${tool}: invalid argument ${name}`;
  }
  return null;
};

const LOOK: Result = {
  content: [
    { type: "text", text: "unread" },
    { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
  ],
  structuredContent: {
    pid: 70,
    window_id: 7,
    snapshot_id: "s00000001",
    screenshot_width: 1280,
    screenshot_height: 800,
    window_bounds: { x: 100, y: 50, width: 640, height: 400 },
    elements: [
      {
        element_token: "s00000001:1",
        frame: { x: 200, y: 100, w: 40, h: 20 },
      },
    ],
    tree_markdown: '- [1] AXButton "Add"\n(use invoke_menu)',
  },
};

export const text = (words: string, facts: Result = {}): Result => ({
  content: [{ type: "text", text: words }],
  structuredContent: facts,
});

const shown = (
  window_id: number,
  pid: number,
  app_name: string,
  title = "",
) => ({
  window_id,
  pid,
  app_name,
  title,
  bounds: { x: 100, y: 50, width: 640, height: 400 },
  is_on_screen: true,
  layer: 0,
  z_index: 100 - window_id,
});

const WINDOWS = [
  shown(7, 70, "Notes", "Shopping"),
  shown(9, 70, "Notes", "Recipes"),
  shown(8, 80, "Tend", "Tend"),
  shown(6, 81, "tend-computer"),
];

/** Home's Tendy, floating over the bottom right of the first window. */
const OVERLAY = {
  ...shown(5, 80, "Tend", "Home's Tendy"),
  layer: 3,
  bounds: { x: 640, y: 350, width: 112, height: 120 },
};

/** A Mac whose Notes has two windows and whose driver says yes to every action. */
export const calmMac: Answers = ({ tool, input }) => {
  if (tool === "list_windows")
    return text("windows", {
      windows:
        input.pid === undefined
          ? WINDOWS
          : [
              ...WINDOWS.filter((one) => one.pid === input.pid),
              ...(input.pid === 80 ? [OVERLAY] : []),
            ],
    });
  if (tool === "list_apps")
    return text("apps", { apps: [{ name: "Tend", pid: 80, running: true }] });
  if (tool === "launch_app")
    return text("opened", {
      windows: WINDOWS.filter((one) => one.app_name === input.name),
    });
  if (tool === "check_permissions")
    return text("fine", { secure_event_input_enabled: false });
  if (tool === "get_window_state") return LOOK;
  return text("Sent. If nothing changed use invoke_menu.");
};

type Allowed =
  { readonly screen: boolean; readonly accessibility: boolean } | "cannot say";

type LeftOut =
  { readonly pids: readonly number[]; readonly app: boolean } | "cannot say";

export type PlayedMac = {
  readonly asked: Asked[];
  /** What the driver would not take, in its words. */
  readonly misfits: string[];
  readonly rows: Json[];
  /** Where the bar was told the Tendy acts. */
  readonly acts: Json[];
  readonly cancelled: Json[];
  press(tendy: string): Promise<void>;
  allow(allowed: Allowed): void;
  /** What the helper says is in an app the person leaves out. */
  leavesOut(left: LeftOut): void;
  /** What the helper says has the keyboard. */
  keyboard(now: Partial<Keyboard>): void;
  /** What the next bar does when it is opened. */
  nextBar(how: "shows" | "ends" | "shows and ends" | "hangs"): void;
  /** Prints on the driver's output as it is, in the pieces given. */
  driverSays(...pieces: readonly (string | Uint8Array)[]): Promise<void>;
  ends(program: "bar" | "driver"): void;
  /** Which of the two run now. */
  running(): readonly ("bar" | "driver")[];
};

/** Plays the bar and the driver that computer use starts, each as often as it is started. */
export const playMac = (
  processes: FakeProcesses,
  folder: string,
  allowed: Allowed,
  answers: Answers,
): PlayedMac => {
  const helper = `${folder}/tend-computer`;
  let left: LeftOut = { pids: [], app: false };
  let keys: Keyboard = { focused: "other", at: "other", tend: false };
  let grants = allowed;
  const helperAnswers = (): void => {
    const isMute = grants === "cannot say" || left === "cannot say";
    processes.script(helper, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: isMute ? 1 : 0 },
        stdout: bytes(
          isMute
            ? ""
            : JSON.stringify({
                ...(grants as object),
                ...(left as object),
                ...keys,
              }),
        ),
        stderr: bytes(""),
      },
    });
  };
  const allow = (now: Allowed): void => {
    grants = now;
    helperAnswers();
  };
  // The helper is one program: its next start is the bar whenever none is up.
  let isBarNext = false;
  const barIsNext = (): void => {
    if (!isBarNext) processes.scriptOnce(helper, [], { kind: "runs" });
    isBarNext = true;
  };
  allow(allowed);
  barIsNext();
  processes.script(`${folder}/cua-driver`, { kind: "runs" });
  const asked: Asked[] = [];
  const misfits: string[] = [];
  const rows: Json[] = [];
  const acts: Json[] = [];
  const cancelled: Json[] = [];
  const up = new Map<"bar" | "driver", PipedProgram>();
  let next: "shows" | "ends" | "shows and ends" | "hangs" = "shows";

  let hung = false;
  const over = (name: "bar" | "driver", program: PipedProgram): void => {
    if (up.get(name) !== program) return;
    up.delete(name);
    // One that goes at once is gone while the grants are asked, which is a start of the helper too.
    if (name === "bar" && next !== "shows and ends") barIsNext();
    processes.end(program.group, { kind: "code", code: 0 });
  };

  const barHears = (program: PipedProgram, line: string): void => {
    const told = saidIn(line);
    if (told.action === "bar") {
      up.set("bar", program);
      isBarNext = false;
      if (next.startsWith("shows"))
        void program.says.write(bytes('{"kind":"ready"}\n'));
      if (next.endsWith("ends")) over("bar", program);
    } else if (told.rows !== undefined) rows.push(told.rows as Json);
    else acts.push(told.act as Json);
  };

  const driverHears = (program: PipedProgram, line: string): void => {
    const { id, method, params } = saidIn(line) as {
      readonly id?: number;
      readonly method: string;
      readonly params?: { readonly [key: string]: Json };
    };
    if (method === "initialize") up.set("driver", program);
    if (method === "notifications/cancelled")
      cancelled.push(params!.requestId!);
    if (id === undefined) return;
    const reply = (result: Result): void =>
      void program.says.write(
        bytes(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`),
      );
    if (method !== "tools/call") return reply({ capabilities: { tools: {} } });
    const call = {
      id,
      tool: params!.name as string,
      input: params!.arguments as Asked["input"],
    };
    asked.push(call);
    const wrong = misfit(call);
    if (wrong !== null) {
      misfits.push(wrong);
      return reply({ ...text(wrong, { status: "refused" }), isError: true });
    }
    const result = answers(call);
    if (result !== "never") reply(result);
    else hung = true;
  };

  const play = async (program: PipedProgram): Promise<void> => {
    let name: "bar" | "driver" | null = null;
    await eachLine(program.sent, (line) => {
      name ??= saidIn(line).action === "bar" ? "bar" : "driver";
      if (name === "bar") barHears(program, line);
      else driverHears(program, line);
    });
    if (name !== null && !(name === "driver" && hung)) over(name, program);
  };
  const playEach = async (): Promise<void> => {
    for (;;) void play(await processes.piped());
  };
  void playEach();

  return {
    asked,
    misfits,
    rows,
    acts,
    cancelled,
    allow,
    keyboard: (now) => {
      keys = { ...keys, ...now };
      helperAnswers();
    },
    leavesOut: (now) => {
      left = now;
      helperAnswers();
    },
    nextBar: (how) => {
      next = how;
      if (!up.has("bar")) barIsNext();
    },
    driverSays: async (...pieces) => {
      for (const piece of pieces)
        await up
          .get("driver")!
          .says.write(typeof piece === "string" ? bytes(piece) : piece);
    },
    ends: (name) => over(name, up.get(name)!),
    running: () => [...up.keys()],
    press: (tendy) =>
      up
        .get("bar")!
        .says.write(bytes(`${JSON.stringify({ kind: "stop", tendy })}\n`)),
  };
};
