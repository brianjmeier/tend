import type { Clock, Piped } from "../../../world/src/index";
import { answeredWith, book } from "../asking";
import type {
  Delivered,
  Delivery,
  Interrupt,
  Launched,
  ProgramEvent,
  Running,
  TakenBack,
} from "../index";
import { controlOf, spelled, type Spelling } from "./asks";
import type { Commands } from "./commands";
import { compactFrame, interruptFrame, promptFrame } from "./frames";
import type { Fields } from "../fields";
import { lineWriter } from "../lines";
import { MODELS_WITHIN_MS } from "../models";
import { eventQueue } from "../queue";
import type { SpentSigns } from "../spent";
import {
  beginsAnswer,
  commandsAnswer,
  commandsAsked,
  following,
  isInit,
  messagesReplayed,
  stopAnswer,
} from "./translate";

const STOP_PREFIX = "tend-stop-";

const READS_WITHIN_MS = 60_000;

const STEERED_IN: ProgramEvent = { kind: "steered-in" };

export const runningOver = (
  piped: Pick<Piped, "group" | "input">,
  said: AsyncIterable<string>,
  agents: Fields,
  launched: Launched,
  spent: SpentSigns,
  commandsNow: () => Promise<Commands>,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  signal: AbortSignal,
): Running => {
  const queue = eventQueue([{ kind: "launched", launched }]);
  const stops = new Map<string, (interrupt: Interrupt) => void>();
  const asks = book<Spelling>();
  let gone = false;
  let busy = false;
  let open = false;
  let unread = 0;
  let between = false;
  let stopping = false;
  let folding = false;
  let stopAnswered = false;
  let compacting = false;
  let requests = 0;
  let reading: unknown = null;

  // system.init can precede the initialize reply with the descriptions.
  // Hold only that list. A program that ignores initialize can still name
  // its commands on the first turn or at the same deadline as model discovery
  // (which asks Claude Code for the same initialize response).
  let commands: "waiting" | "fallback" | "known" = "waiting";
  type List = Extract<ProgramEvent, { kind: "commands" }>;
  let pending: { names: List; timer: unknown } | null = null;
  const settleCommands = (next: "fallback" | "known") => {
    commands = next;
    if (!pending) return;
    clock.clearTimeout(pending.timer);
    if (next === "fallback") queue.push(pending.names);
    pending = null;
  };
  const fallback = () => {
    if (commands === "waiting") settleCommands("fallback");
  };
  const listed = (event: List, source: "init" | "answer" | "changed") => {
    if (source !== "changed" && commands === "known") return;
    if (source !== "init") settleCommands("known");
    if (commands !== "waiting") return queue.push(event);
    if (pending) pending.names = event;
    else
      pending = {
        names: event,
        timer: clock.setTimeout(fallback, MODELS_WITHIN_MS),
      };
  };
  const push = (event: ProgramEvent): void => {
    if (
      event.kind === "turn-started" ||
      event.kind === "turn-ended" ||
      event.kind === "compacting"
    )
      fallback();
    queue.push(event);
  };

  const settle = (request: string, interrupt: Interrupt): void => {
    stops.get(request)?.(interrupt);
    stops.delete(request);
  };

  const send = lineWriter(piped.input);

  const follow = following(spent);

  const takenBack = (because: TakenBack): void => {
    for (const event of asks.backAll(because)) push(event);
  };

  const controlled = (line: string): void => {
    const control = controlOf(line);
    if (control.kind === "asked")
      push(asks.raise(control.asked, control.spelling));
    if (control.kind === "back")
      for (const event of asks.back(control.id, "program")) push(event);
    if (control.kind === "refuse") void send(control.frame);
  };

  const runEnded = (): readonly ProgramEvent[] => {
    open = false;
    busy = false;
    between = false;
    compacting = false;
    takenBack("turn-ended");
    return [{ kind: "turn-ended" }];
  };

  const readIn = (count: number): readonly ProgramEvent[] => {
    const read = Math.min(unread, count);
    unread -= read;
    return Array.from({ length: read }, () => STEERED_IN);
  };

  const started = (line: string): readonly ProgramEvent[] => {
    between = false;
    if (!open && stopping) folding = true;
    if (open || stopping) return readIn(messagesReplayed(line));
    open = true;
    busy = true;
    return [{ kind: "turn-started" }, ...readIn(messagesReplayed(line) - 1)];
  };

  const unasked = (line: string): void => {
    if (open || folding || !beginsAnswer(line)) return;
    open = true;
    busy = true;
    stopping = false;
    unread = 0;
    push({ kind: "turn-started" });
  };

  const ended = (): readonly ProgramEvent[] => {
    if (folding) {
      folding = false;
      stopping = false;
      return [];
    }
    if (stopping && stopAnswered) {
      stopping = false;
      unread = 0;
    }
    if (unread === 0) return runEnded();
    between = true;
    return [];
  };

  const steered = (
    event: ProgramEvent,
    line: string,
  ): readonly ProgramEvent[] => {
    if (event.kind === "turn-started") return started(line);
    if (event.kind === "turn-ended") return ended();
    if (
      event.kind === "compaction-failed" &&
      compacting &&
      !open &&
      !stopping
    ) {
      open = true;
      return [{ kind: "turn-started" }, event];
    }
    return [event];
  };

  const answered = (line: string): void => {
    const answer = stopAnswer(line);
    if (answer === null || !stops.has(answer.request)) return;
    settle(answer.request, answer.interrupt);
    stopAnswered = answer.interrupt.kind === "accepted";
    if (between && answer.interrupt.kind === "accepted")
      for (const event of runEnded()) push(event);
  };

  const backgroundOver = (): void => {
    for (const event of follow.background.unconfirmed())
      for (const one of event.kind === "turn-ended" ? ended() : [event])
        push(one);
  };

  const unawaited = (): void => {
    if (reading !== null) clock.clearTimeout(reading);
    reading = null;
  };

  const awaitTheTurn = (): void => {
    if (!follow.background.waitsForATurn()) return unawaited();
    reading ??= clock.setTimeout(() => {
      reading = null;
      backgroundOver();
    }, READS_WITHIN_MS);
  };

  const heard = (line: string): void => {
    answered(line);
    controlled(line);
    unasked(line);
    const answer = commandsAnswer(line);
    if (answer?.length === 0) fallback();
    for (const event of [...(answer ?? []), ...follow(line)]) {
      if (event.kind === "commands") {
        listed(event, answer ? "answer" : isInit(line) ? "init" : "changed");
        continue;
      }
      for (const one of steered(event, line)) push(one);
    }
    awaitTheTurn();
  };

  const readAll = async (): Promise<void> => {
    for await (const line of said) heard(line);
  };

  const finish = async (): Promise<void> => {
    await readAll().catch(() => null);
    fallback();
    gone = true;
    busy = false;
    unawaited();
    for (const request of [...stops.keys()])
      settle(request, { kind: "nothing-running" });
    takenBack("exited");
    const exit = await piped.group.wait();
    signal.removeEventListener("abort", end);
    push({ kind: "exited", code: exit.kind === "code" ? exit.code : null });
    queue.end();
  };

  const end = (): void => {
    settleCommands("known");
    void piped.input.close().catch(() => null);
    void piped.group.kill();
  };

  if (signal.aborted) end();
  else signal.addEventListener("abort", end, { once: true });
  void finish();
  void send(commandsAsked(agents)).then((sent) => {
    if (!sent) fallback();
  });

  const steer = async (delivery: Delivery): Promise<Delivered> => {
    if (!busy || stopping || compacting) return { kind: "busy" };
    const framed = promptFrame(delivery);
    if (framed.kind === "refused") return framed;
    unread += 1;
    if (await send(framed.frame)) return { kind: "taken" };
    unread -= 1;
    return { kind: "gone" };
  };

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone", beforeSend: true };
      if (delivery.mode === "steer") return steer(delivery);
      if (delivery.mode !== "prompt")
        return { kind: "unsupported", mode: delivery.mode };
      if (busy) return { kind: "busy" };
      const framed = promptFrame(delivery);
      if (framed.kind === "refused") return framed;
      busy = true;
      stopping = false;
      unread = 0;
      if (await send(framed.frame)) return { kind: "taken" };
      busy = false;
      return { kind: "gone" };
    },
    events: () => queue.events(),
    stop: (): Promise<Interrupt> => {
      if (gone || !busy) return Promise.resolve({ kind: "nothing-running" });
      takenBack("stopped");
      stopping = true;
      stopAnswered = false;
      requests += 1;
      const request = `${STOP_PREFIX}${requests}`;
      const answered = new Promise<Interrupt>((resolve) => {
        stops.set(request, resolve);
      });
      void send(interruptFrame(request)).then((sent) => {
        if (!sent)
          settle(request, {
            kind: "refused",
            why: "Claude Code's input is closed",
          });
      });
      return answered;
    },
    compact: async (keep): Promise<Delivered> => {
      if (gone) return { kind: "gone" };
      if (busy) return { kind: "busy" };
      busy = true;
      compacting = true;
      if (await send(compactFrame(keep))) return { kind: "taken" };
      busy = false;
      compacting = false;
      return { kind: "gone" };
    },
    recheckBackground: async () => {
      const { background } = follow;
      const before = background.starts();
      if (gone || background.heardSinceAsked()) return;
      if ((await commandsNow()) !== "gone") return;
      if (!gone && background.starts() === before) backgroundOver();
    },
    answer: (id, answer) =>
      answeredWith("Claude Code", asks, id, answer, spelled, async (frames) => {
        const sent = await Promise.all(frames.map(send));
        return !gone && sent.every((one) => one);
      }),
  };
};
