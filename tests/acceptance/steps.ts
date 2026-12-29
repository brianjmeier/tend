import {
  RoleId,
  SettingId,
  startedBy,
  type Answer,
  type Hand,
  type Json,
  type TendyId,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import type { Tendy } from "../../packages/view/src/index";
import type { ManualClock } from "../../packages/world/src/fake";
import type { Daemon, Daemons } from "./harness";

export const PERSON: Hand = { kind: "person" };

export const asTendy = (tendy: TendyId): Hand => ({ kind: "tendy", tendy });

export const role = (name: string): RoleId => RoleId.spelled(name);

const STEP_MS = 100;
const STEPS = 600;
const FLUSHES = 50;

const flushed = async (): Promise<void> => {
  for (let flush = 0; flush < FLUSHES; flush += 1) await Promise.resolve();
};

export const driven = async <T>(
  clock: ManualClock,
  read: () => Promise<T>,
  holds: (value: T) => boolean,
): Promise<T> => {
  let value = await read();
  for (let step = 0; step < STEPS && !holds(value); step += 1) {
    await flushed();
    clock.advance(STEP_MS);
    value = await read();
  }
  return value;
};

export const DRIVEN_MS = STEP_MS * STEPS;

export const eventually = <T>(
  daemons: Daemons,
  read: () => Promise<T>,
  holds: (value: T) => boolean,
): Promise<T> => driven(daemons.clock(), read, holds);

export const homeTendy = async (daemon: Daemon): Promise<TendyId> => {
  const home = (await daemon.call("tendies.list", {}, PERSON)).find(
    (tendy) => tendy.parent === null,
  );
  if (home === undefined)
    throw new Error(
      "tendies.list holds no Tendy without a parent: Home's Tendy was never planted",
    );
  return home.id;
};

export const start = async (
  daemon: Daemon,
  parent: TendyId,
  roleName: string,
  brief: string,
  machine: string,
  as: Hand,
): Promise<TendyId> => {
  const answer = await daemon.call(
    "tendies.start",
    {
      name: null,
      role: role(roleName),
      parent,
      brief,
      machine,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    },
    as,
  );
  const started = startedBy(answer);
  if (started === null)
    throw new Error(
      `tendies.start ${roleName}: ${answer.kind === "refused" ? answer.refusal.why : answer.kind}`,
    );
  return started;
};

export const transcript = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly TranscriptRow[]> =>
  (
    await daemon.call("tendies.transcript", { tendy, at: null }, PERSON)
  ).rows.map((one) => one.row);

export const agentSaid = (
  rows: readonly TranscriptRow[],
  words: string,
): boolean =>
  rows.some((row) => row.kind === "agent" && row.words.includes(words));

export const mailFrom = (
  rows: readonly TranscriptRow[],
  from: TendyId,
  words: string,
): boolean =>
  rows.some(
    (row) =>
      row.kind === "mail" &&
      row.from.kind === "tendy" &&
      row.from.tendy === from &&
      row.words.includes(words),
  );

export const yoloAt = async (daemon: Daemon, tendy: TendyId): Promise<void> => {
  await daemon.call(
    "settings.write",
    {
      tendy,
      id: SettingId.spelled("gate.safety"),
      path: [],
      value: "yolo",
      typed: "let every call through",
    },
    PERSON,
  );
};

export const yoloAtHome = async (daemon: Daemon): Promise<void> =>
  yoloAt(daemon, await homeTendy(daemon));

export const safetyAt = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<unknown> =>
  (await daemon.call("tendies.settings", { tendy }, PERSON)).find(
    (one) => one.setting.id === "gate.safety",
  )?.setting.value;

export const callAs = (
  daemon: Daemon,
  tendy: TendyId,
  tool: string,
  input: Json,
): Promise<Answer> =>
  daemon.call("tools.call", { call: tool, input }, asTendy(tendy));

export const doneWith = (answer: Answer, field: string): Json | undefined =>
  answer.kind === "done" ? answer.done[field] : undefined;

export const tendyOf = async (
  daemon: Daemon,
  id: TendyId,
): Promise<Tendy | null> =>
  (await daemon.data()).tendies.find((tendy) => tendy.id === id) ?? null;
