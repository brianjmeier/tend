import type { MachineId, Output } from "../../world/src/index";
import {
  handRefusal,
  type Channel,
  type FarEnd,
  type FarEnds,
  type Lane,
  type LinkFault,
  type Outgoing,
  type Pipe,
} from "./index";

export type Shell = (script: Uint8Array) => Output;

export type FakePipe = Pipe & {
  serve(machine: MachineId): FarEnds;
  echo(machine: MachineId): void;
  shell(machine: MachineId, sh: Shell): void;
  refuse(machine: MachineId, fault: LinkFault): void;
  admit(machine: MachineId): void;
  stall(machine: MachineId): void;
  flow(machine: MachineId): void;
  cut(machine: MachineId): void;
  opened(machine: MachineId): Lane[];
  landed(machine: MachineId): ReadonlyMap<string, Uint8Array>;
  breakHands(machine: MachineId): void;
};

type Inbox = {
  readonly stream: ReadableStream<Uint8Array>;
  deliver(sent: Uint8Array | null): boolean;
};

type End = 0 | 1;

type Duplex = {
  readonly inboxes: readonly [Inbox, Inbox];
  readonly held: { readonly to: End; readonly sent: Uint8Array | null }[];
  readonly echo: boolean;
  cut: boolean;
};

type Served = {
  readonly controller: ReadableStreamDefaultController<FarEnd>;
  closed: boolean;
};

type Far =
  | { readonly kind: "served"; readonly served: Served }
  | { readonly kind: "echo" };

type Machine = {
  far: Far | null;
  shell: Shell | null;
  refusing: LinkFault | null;
  stalled: boolean;
  breaksHands: boolean;
  readonly landed: Map<string, Uint8Array>;
  readonly channels: Duplex[];
  readonly opened: Lane[];
};

const UNREACHABLE: LinkFault = { kind: "unreachable" };

const inbox = (): Inbox => {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start: (started) => {
      controller = started;
    },
    cancel: () => {
      open = false;
    },
  });
  return {
    stream,
    deliver: (sent) => {
      if (!open) return sent === null;
      if (sent === null) {
        open = false;
        controller?.close();
        return true;
      }
      controller?.enqueue(sent.slice());
      return true;
    },
  };
};

export const fakePipe = (): FakePipe => {
  const machines = new Map<MachineId, Machine>();

  const machine = (id: MachineId): Machine => {
    const found = machines.get(id);
    if (found !== undefined) return found;
    const made: Machine = {
      far: null,
      shell: null,
      refusing: null,
      stalled: false,
      breaksHands: false,
      landed: new Map(),
      channels: [],
      opened: [],
    };
    machines.set(id, made);
    return made;
  };

  const send = (
    id: MachineId,
    duplex: Duplex,
    from: End,
    sent: Uint8Array | null,
  ): { readonly kind: "sent" } | LinkFault => {
    if (duplex.cut) return UNREACHABLE;
    const other: End = from === 0 ? 1 : 0;
    const to = duplex.echo ? from : other;
    if (machine(id).stalled) {
      duplex.held.push({ to, sent: sent === null ? null : sent.slice() });
      return { kind: "sent" };
    }
    return duplex.inboxes[to].deliver(sent) ? { kind: "sent" } : UNREACHABLE;
  };

  const end = (id: MachineId, duplex: Duplex, at: End): Channel => {
    let letGo = false;
    const outgoing: Outgoing = {
      send: async (bytes) => {
        if (letGo) return UNREACHABLE;
        return send(id, duplex, at, bytes);
      },
      close: async () => {
        if (letGo) return;
        letGo = true;
        send(id, duplex, at, null);
      },
    };
    return { incoming: duplex.inboxes[at].stream, outgoing };
  };

  const stopServing = (far: Far | null): void => {
    if (far === null || far.kind !== "served" || far.served.closed) return;
    far.served.closed = true;
    far.served.controller.close();
  };

  return {
    serve: (id) => {
      const at = machine(id);
      stopServing(at.far);
      let served: Served | null = null;
      const ends = new ReadableStream<FarEnd>({
        start: (controller) => {
          served = { controller, closed: false };
        },
        cancel: () => {
          if (served !== null) served.closed = true;
        },
      });
      if (served !== null) at.far = { kind: "served", served };
      return ends;
    },
    echo: (id) => {
      const at = machine(id);
      stopServing(at.far);
      at.far = { kind: "echo" };
    },
    shell: (id, sh) => {
      machine(id).shell = sh;
    },
    refuse: (id, fault) => {
      machine(id).refusing = fault;
    },
    admit: (id) => {
      machine(id).refusing = null;
    },
    stall: (id) => {
      machine(id).stalled = true;
    },
    flow: (id) => {
      const at = machine(id);
      at.stalled = false;
      for (const duplex of at.channels) {
        for (const { to, sent } of duplex.held.splice(0))
          duplex.inboxes[to].deliver(sent);
      }
    },
    cut: (id) => {
      for (const duplex of machine(id).channels) {
        duplex.cut = true;
        duplex.held.splice(0);
        for (const each of duplex.inboxes) each.deliver(null);
      }
    },
    opened: (id) => [...(machines.get(id)?.opened ?? [])],
    landed: (id) => new Map(machines.get(id)?.landed ?? []),
    breakHands: (id) => {
      machine(id).breaksHands = true;
    },

    open: async (id, lane, signal) => {
      signal?.throwIfAborted();
      const at = machines.get(id);
      if (at === undefined) return UNREACHABLE;
      if (at.refusing !== null) return at.refusing;
      const far = at.far;
      if (far === null || (far.kind === "served" && far.served.closed))
        return UNREACHABLE;
      const duplex: Duplex = {
        inboxes: [inbox(), inbox()],
        held: [],
        echo: far.kind === "echo",
        cut: false,
      };
      at.channels.push(duplex);
      at.opened.push(lane);
      if (far.kind === "served")
        far.served.controller.enqueue({ lane, channel: end(id, duplex, 1) });
      return { kind: "opened", channel: end(id, duplex, 0) };
    },
    run: async (id, script, signal) => {
      signal?.throwIfAborted();
      const at = machines.get(id);
      if (at === undefined) return UNREACHABLE;
      if (at.refusing !== null) return at.refusing;
      if (at.shell === null) return UNREACHABLE;
      return { kind: "ran", output: at.shell(script) };
    },
    hand: async (id, bytes, path, signal) => {
      signal?.throwIfAborted();
      const why = handRefusal(path);
      if (why !== null) return { kind: "refused", why };
      const at = machines.get(id);
      if (at === undefined) return UNREACHABLE;
      if (at.refusing !== null) return at.refusing;
      if (at.shell === null) return UNREACHABLE;
      if (at.breaksHands)
        return {
          kind: "refused",
          why: `the hand-over of ${path} to ${id} ended before the file was whole`,
        };
      at.landed.set(path, bytes.slice());
      return { kind: "handed" };
    },
  };
};
