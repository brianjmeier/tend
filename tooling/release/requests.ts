import {
  GATE_WORDS,
  LadderName,
  pairOfChain,
  ProgramName,
  RoleId,
  samePicked,
  type InputOf,
  type Json,
  type ProcedureName,
  type SayId,
  type SettingId,
  type TendyId,
} from "../../packages/protocol/src/index";

export type HomeRequest = {
  readonly procedure: string;
  readonly input: unknown;
};

type Nothing = Readonly<Record<string, never>>;

export type HomeRequests = {
  readonly tendies: (asked: Nothing) => HomeRequest;
  readonly startHome: (asked: { readonly machine: string }) => HomeRequest;
  readonly programs: (asked: {
    readonly tendy: string;
    readonly executable: string;
  }) => HomeRequest;
  readonly ladders: (asked: { readonly tendy: string }) => HomeRequest;
  readonly links: (asked: Nothing) => HomeRequest;
  readonly write: (asked: {
    readonly tendy: string;
    readonly id: string;
    readonly value: unknown;
  }) => HomeRequest;
  readonly writeHere: (asked: {
    readonly id: string;
    readonly value: unknown;
  }) => HomeRequest;
  readonly yours: (asked: { readonly machine: string }) => HomeRequest;
  readonly start: (asked: {
    readonly parent: string;
    readonly machine: string;
  }) => HomeRequest;
  readonly say: (asked: {
    readonly tendy: string;
    readonly words: string;
    readonly id: string;
  }) => HomeRequest;
  readonly transcript: (asked: { readonly tendy: string }) => HomeRequest;
  readonly keep: (asked: {
    readonly key: string;
    readonly value: string;
  }) => HomeRequest;
  readonly kept: (asked: { readonly key: string }) => HomeRequest;
};

const asked = <N extends ProcedureName>(
  procedure: N,
  input: InputOf<N>,
): HomeRequest => ({ procedure, input });

const PROGRAMS = ["claude-code", "claude-code-devbox"] as const;

const setting = (tendy: string, id: string, value: Json): HomeRequest =>
  asked("settings.write", {
    tendy: tendy as TendyId,
    id: id as SettingId,
    path: [],
    value,
  });

const ownRung = (program: string) => ({
  program: ProgramName.spelled(program),
  credential: { kind: "own" as const },
  model: null,
  effort: null,
});

export const HOME_REQUESTS: HomeRequests = {
  tendies: () => asked("tendies.list", {}),
  startHome: ({ machine }) => asked("tendies.startHome", { machine }),
  programs: ({ tendy, executable }) =>
    setting(
      tendy,
      "programs",
      PROGRAMS.map((name, at) => ({
        name,
        kind: "claude-code",
        machine: at === 0 ? "local" : "devbox",
        executable,
        on: true,
      })),
    ),
  ladders: ({ tendy }) =>
    setting(
      tendy,
      "models.ladders",
      pairOfChain(
        LadderName.spelled("tracer"),
        PROGRAMS.map(ownRung),
        [RoleId.spelled("rest")],
        samePicked,
      ),
    ),
  links: () => asked("machines.links", {}),
  write: ({ tendy, id, value }) =>
    asked("settings.write", {
      tendy: tendy as TendyId,
      id: id as SettingId,
      path: [],
      value: value as Json,
      typed: GATE_WORDS,
    }),
  writeHere: ({ id, value }) =>
    asked("settings.writeHere", {
      id: id as SettingId,
      path: [],
      value: value as Json,
    }),
  yours: ({ machine }) => asked("code.yours", { machine }),
  start: ({ parent, machine }) =>
    asked("tendies.start", {
      name: null,
      role: RoleId.spelled("builder"),
      parent: parent as TendyId,
      brief: "",
      machine,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  say: ({ tendy, words, id }) =>
    asked("tendies.say", {
      tendy: tendy as TendyId,
      words,
      id: id as SayId,
      goes: "now",
      files: [],
      pointed: [],
    }),
  transcript: ({ tendy }) =>
    asked("tendies.transcript", { tendy: tendy as TendyId, at: null }),
  keep: ({ key, value }) => asked("stored.write", { key, value }),
  kept: ({ key }) => asked("stored.read", { key }),
};
