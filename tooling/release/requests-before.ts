import type { HomeRequest, HomeRequests } from "./requests";

const setting = (tendy: string, id: string, value: unknown): HomeRequest => ({
  procedure: "settings.write",
  input: { tendy, id, path: [], value },
});

const account = (id: string, program: string, x: number) => ({
  id,
  program,
  credential: { kind: "own" },
  serves: [{ kind: "default" }],
  restore: true,
  at: { x, y: 0 },
});

const LADDERS = [
  {
    kind: "accounts",
    name: "tracer",
    applies: { kind: "everything" },
    start: "account-1",
    cards: [
      account("account-1", "claude-code", 0),
      account("account-2", "claude-code-devbox", 240),
    ],
    lines: [
      { from: "account-1", on: "any-refusal", to: "account-2" },
      { from: "account-2", on: "any-refusal", to: "account-1" },
    ],
  },
  {
    kind: "models",
    name: "tracer",
    applies: { kind: "everything" },
    start: "model-1",
    cards: [
      {
        id: "model-1",
        target: { kind: "default" },
        effort: null,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
];

export const HOME_REQUESTS: HomeRequests = {
  tendies: () => ({ procedure: "tendies.list", input: {} }),
  startHome: ({ machine }) => ({
    procedure: "tendies.startHome",
    input: { machine },
  }),
  programs: ({ tendy, executable }) =>
    setting(tendy, "programs", [
      {
        name: "claude-code",
        kind: "claude-code",
        machine: "local",
        executable,
        on: true,
      },
      {
        name: "claude-code-devbox",
        kind: "claude-code",
        machine: "devbox",
        executable,
        on: true,
      },
    ]),
  ladders: ({ tendy }) => setting(tendy, "models.ladders", LADDERS),
  links: () => ({ procedure: "machines.links", input: {} }),
  write: ({ tendy, id, value }) => setting(tendy, id, value),
  writeHere: ({ id, value }) => ({
    procedure: "settings.writeHere",
    input: { id, path: [], value },
  }),
  yours: ({ machine }) => ({ procedure: "code.yours", input: { machine } }),
  start: ({ parent, machine }) => ({
    procedure: "tendies.start",
    input: {
      name: null,
      role: "builder",
      parent,
      brief: "",
      machine,
      route: null,
      repository: null,
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
    },
  }),
  say: ({ tendy, words, id }) => ({
    procedure: "tendies.say",
    input: { tendy, words, id, goes: "now", files: [], pointed: [] },
  }),
  transcript: ({ tendy }) => ({
    procedure: "tendies.transcript",
    input: { tendy, at: null },
  }),
  keep: ({ key, value }) => ({
    procedure: "stored.write",
    input: { key, value },
  }),
  kept: ({ key }) => ({ procedure: "stored.read", input: { key } }),
};
